import type { AiRequest, AiResponse, AiResults } from "./messages.ts";

const PAGE = "offscreen.html";
/** Uses one thread, for computers where the faster way does not work. */
const SAFE_PAGE = `${PAGE}?threads=1`;

/** How long a page may take to start listening. */
const READY_ATTEMPTS = 40;
const READY_INTERVAL_MS = 250;

let page = PAGE;
let opening: Promise<void> | undefined;

/** Service workers cannot load the model, so a hidden page does. */
async function openPage(): Promise<void> {
  opening ??= (async () => {
    if (await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
      url: page,
      reasons: ["WORKERS"],
      justification: "Runs the on-device language model that works out which tabs belong together.",
    });
  })().finally(() => (opening = undefined));
  await opening;
}

const isNotListening = (error: unknown) => String(error).includes("Receiving end does not exist");

async function send<T extends AiRequest["type"]>(request: AiRequest): Promise<AiResults[T]> {
  for (let attempt = 1; ; attempt++) {
    await openPage();
    try {
      // The page exists before it has loaded, and it closes itself when idle,
      // so there may be nobody there to answer yet.
      const response = await chrome.runtime.sendMessage<AiRequest, AiResponse<AiResults[T]> | undefined>(request);
      if (!response) throw new Error("The AI page closed before it answered");
      if ("error" in response) throw new Error(response.error);
      return response.result;
    } catch (error) {
      if (!isNotListening(error) || attempt >= READY_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, READY_INTERVAL_MS));
    }
  }
}

export async function askAi<T extends AiRequest["type"]>(
  request: Extract<AiRequest, { type: T }>,
): Promise<AiResults[T]> {
  try {
    return await send<T>(request);
  } catch (error) {
    if (request.type !== "embed") throw error;
    // The runtime cannot restart within a page, so try again in a fresh one.
    console.info("Restarting the language model in its safe mode", error);
    page = SAFE_PAGE;
    if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
    return send<T>(request);
  }
}

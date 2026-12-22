import type { AiRequest, AiResponse, AiResults } from "./messages.ts";

const PAGE = "offscreen.html";

let opening: Promise<void> | undefined;

/** Service workers cannot load the model, so a hidden page does. */
async function openPage(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  opening ??= chrome.offscreen
    .createDocument({
      url: PAGE,
      reasons: ["WORKERS"],
      justification: "Runs the on-device language model that works out which tabs belong together.",
    })
    .finally(() => (opening = undefined));
  await opening;
}

export async function askAi<T extends AiRequest["type"]>(
  request: Extract<AiRequest, { type: T }>,
): Promise<AiResults[T]> {
  await openPage();
  const response = await chrome.runtime.sendMessage<AiRequest, AiResponse<AiResults[T]>>(request);
  if ("error" in response) throw new Error(response.error);
  return response.result;
}

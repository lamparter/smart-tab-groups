import type { SortRequest, SortResponse } from "./messages.ts";
import { downloadNano, isPluggedIn, nanoStatus } from "./nano.ts";
import { loadSettings, saveSettings } from "./settings.ts";

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const sortButton = element("sort", HTMLButtonElement);
const status = element("status", HTMLParagraphElement);
const automatic = element("automatic", HTMLInputElement);
const nano = element("nano", HTMLInputElement);
const nanoNote = element("nano-status", HTMLSpanElement);
const batteryRow = element("battery-row", HTMLLabelElement);
const nanoOnBattery = element("nano-battery", HTMLInputElement);
const projects = element("projects", HTMLTextAreaElement);

/** The buttons for a setting with a few choices. */
function choices(name: string): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
}

function onChoice(name: string, save: (value: string) => void): void {
  for (const input of choices(name)) input.addEventListener("change", () => save(input.value));
}

function choose(name: string, value: string): void {
  for (const input of choices(name)) input.checked = input.value === value;
}

function describe(response: SortResponse): string {
  if ("error" in response) return `Could not sort: ${response.error}`;
  const count = (tabs: number) => `${tabs} ${tabs === 1 ? "tab" : "tabs"}`;
  const { sorted, removed } = response;
  const result =
    [sorted > 0 && `Grouped ${count(sorted)}.`, removed > 0 && `Ungrouped ${count(removed)}.`]
      .filter(Boolean)
      .join(" ") || "Nothing new to group.";
  return response.problem
    ? `${result} Only exact matches were used, because the language model failed: ${response.problem}`
    : result;
}

async function sort(recheck: boolean): Promise<void> {
  sortButton.disabled = true;
  status.textContent = "Sorting…";
  try {
    const window = await chrome.windows.getCurrent();
    const request: SortRequest = { type: "sort", windowId: window.id!, recheck };
    status.textContent = describe(await chrome.runtime.sendMessage<SortRequest, SortResponse>(request));
  } catch (error) {
    status.textContent = describe({ error: String(error) });
  } finally {
    sortButton.disabled = false;
  }
}

sortButton.addEventListener("click", () => sort(true));

automatic.addEventListener("change", () => saveSettings({ automatic: automatic.checked }));
onChoice("detail", (value) => saveSettings({ detail: value === "topics" ? "topics" : "projects" }));
onChoice("min-tabs", (value) => saveSettings({ minTabs: Number(value) }));

// Popups close without warning, so save while typing.
let typing: ReturnType<typeof setTimeout> | undefined;
projects.addEventListener("input", () => {
  clearTimeout(typing);
  typing = setTimeout(() => saveSettings({ projects: projects.value }), 400);
});

async function showNano(): Promise<void> {
  const [available, pluggedIn] = await Promise.all([nanoStatus(), isPluggedIn()]);
  batteryRow.hidden = !nano.checked || available === "unavailable";
  nano.disabled = available === "unavailable";
  nanoNote.textContent = {
    unavailable: "Not available in this browser or on this computer.",
    downloadable: "Places unclear tabs and names groups. Turning it on downloads a large model once.",
    downloading: "Chrome is downloading the model. Turn this on to follow its progress.",
    available: "Places unclear tabs and names groups, on your device.",
  }[available];
  if (available === "available" && nano.checked && !nanoOnBattery.checked) {
    nanoNote.textContent = pluggedIn ? "On, and pauses on battery." : "Paused until you plug in.";
  }
}

nanoOnBattery.addEventListener("change", async () => {
  await saveSettings({ nanoOnBattery: nanoOnBattery.checked });
  await showNano();
});

nano.addEventListener("change", async () => {
  if (!nano.checked) {
    await saveSettings({ nano: false });
    await showNano();
    return;
  }
  nano.disabled = true;
  try {
    // Creating a session is what starts the download, and it needs this click.
    await downloadNano((fraction) => {
      nanoNote.textContent = `Downloading… ${Math.round(fraction * 100)}%`;
    });
    await saveSettings({ nano: true });
    await showNano();
  } catch (error) {
    nano.checked = false;
    nano.disabled = false;
    nanoNote.textContent = `Could not start Gemini Nano: ${error instanceof Error ? error.message : String(error)}`;
  }
});

// Pressing the extension's button is a request to sort.
void sort(false);

const settings = await loadSettings();
automatic.checked = settings.automatic;
choose("detail", settings.detail);
choose("min-tabs", String(settings.minTabs));
nano.checked = settings.nano;
nanoOnBattery.checked = settings.nanoOnBattery;
projects.value = settings.projects;
await showNano();

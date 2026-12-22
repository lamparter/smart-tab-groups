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
const detail = element("detail", HTMLSelectElement);
const minTabs = element("min-tabs", HTMLSelectElement);
const nano = element("nano", HTMLInputElement);
const nanoNote = element("nano-status", HTMLParagraphElement);
const batteryRow = element("battery-row", HTMLLabelElement);
const nanoOnBattery = element("nano-battery", HTMLInputElement);
const projects = element("projects", HTMLTextAreaElement);

function describe(response: SortResponse): string {
  if ("error" in response) return `Could not sort: ${response.error}`;
  const result =
    response.sorted === 0
      ? "Nothing new to group."
      : `Grouped ${response.sorted} ${response.sorted === 1 ? "tab" : "tabs"}.`;
  return response.problem
    ? `${result} Only exact matches were used, because the language model failed: ${response.problem}`
    : result;
}

sortButton.addEventListener("click", async () => {
  sortButton.disabled = true;
  status.textContent = "Sorting…";
  try {
    const window = await chrome.windows.getCurrent();
    const request: SortRequest = { type: "sort", windowId: window.id! };
    status.textContent = describe(await chrome.runtime.sendMessage<SortRequest, SortResponse>(request));
  } catch (error) {
    status.textContent = describe({ error: String(error) });
  } finally {
    sortButton.disabled = false;
  }
});

automatic.addEventListener("change", () => saveSettings({ automatic: automatic.checked }));
detail.addEventListener("change", () => saveSettings({ detail: detail.value === "topics" ? "topics" : "projects" }));
minTabs.addEventListener("change", () => saveSettings({ minTabs: Number(minTabs.value) }));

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

const settings = await loadSettings();
automatic.checked = settings.automatic;
detail.value = settings.detail;
minTabs.value = String(settings.minTabs);
nano.checked = settings.nano;
nanoOnBattery.checked = settings.nanoOnBattery;
projects.value = settings.projects;
await showNano();

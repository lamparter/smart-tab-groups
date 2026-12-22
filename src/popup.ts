import type { SortRequest, SortResponse } from "./messages.ts";
import { loadSettings, saveSettings } from "./settings.ts";

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const sortButton = element("sort", HTMLButtonElement);
const status = element("status", HTMLParagraphElement);
const automatic = element("automatic", HTMLInputElement);
const minTabs = element("min-tabs", HTMLSelectElement);

function describe(response: SortResponse): string {
  if ("error" in response) return `Could not sort: ${response.error}`;
  if (response.sorted === 0) return "Nothing new to group.";
  return `Grouped ${response.sorted} ${response.sorted === 1 ? "tab" : "tabs"}.`;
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
minTabs.addEventListener("change", () => saveSettings({ minTabs: Number(minTabs.value) }));

const settings = await loadSettings();
automatic.checked = settings.automatic;
minTabs.value = String(settings.minTabs);

export interface Settings {
  /** Sort tabs as they are opened, rather than only on request. */
  automatic: boolean;
  /** How many related tabs it takes to start a new group. */
  minTabs: number;
}

const DEFAULTS: Settings = { automatic: true, minTabs: 2 };

export async function loadSettings(): Promise<Settings> {
  return chrome.storage.local.get<Settings>(DEFAULTS);
}

export async function saveSettings(settings: Partial<Settings>): Promise<void> {
  await chrome.storage.local.set(settings);
}

import type { Detail } from "./assign.ts";
import type { Project } from "./pages.ts";
import type { Colour } from "./topics.ts";

export interface Settings {
  /** Sort tabs as they are opened, rather than only on request. */
  automatic: boolean;
  /** Group by individual project, or only by broad topic. */
  detail: Detail;
  /** How many related tabs it takes to start a new group. */
  minTabs: number;
  /** The user's own project list, as typed: "Name: clue, clue" on each line. */
  projects: string;
  /** Let Chrome's built-in Gemini Nano place unclear tabs and name groups. */
  nano: boolean;
  /** Let Gemini Nano run on battery power too. */
  nanoOnBattery: boolean;
}

const DEFAULTS: Settings = {
  automatic: true,
  detail: "projects",
  minTabs: 2,
  projects: "",
  nano: false,
  nanoOnBattery: false,
};
const MAX_KNOWN_PROJECTS = 100;

/** A group we made. Group IDs change when Chrome restarts, so its looks identify it. */
export interface MadeGroup {
  key: string;
  title: string;
  colour: Colour;
}
const MAX_MADE_GROUPS = 50;

export async function loadSettings(): Promise<Settings> {
  return chrome.storage.local.get<Settings>(DEFAULTS);
}

export async function saveSettings(settings: Partial<Settings>): Promise<void> {
  await chrome.storage.local.set(settings);
}

export function onSettingsChanged(listener: () => void): void {
  chrome.storage.local.onChanged.addListener((changes) => {
    if (Object.keys(changes).some((key) => key in DEFAULTS)) listener();
  });
}

/** Projects seen on this computer, most recent last. */
export async function loadKnownProjects(): Promise<Project[]> {
  const { known } = await chrome.storage.local.get<{ known: Project[] }>({ known: [] });
  return known;
}

export async function rememberProjects(known: Project[], found: Project[]): Promise<void> {
  const latest = new Map(known.map((project) => [project.key, project]));
  for (const project of found) {
    const previous = latest.get(project.key);
    latest.delete(project.key);
    latest.set(project.key, { ...previous, ...project });
  }
  const updated = [...latest.values()].slice(-MAX_KNOWN_PROJECTS);
  if (JSON.stringify(updated) !== JSON.stringify(known)) await chrome.storage.local.set({ known: updated });
}

export async function loadMadeGroups(): Promise<MadeGroup[]> {
  const { made } = await chrome.storage.local.get<{ made: MadeGroup[] }>({ made: [] });
  return made;
}

export async function rememberMadeGroup(group: MadeGroup): Promise<void> {
  const others = (await loadMadeGroups()).filter(({ key }) => key !== group.key);
  await chrome.storage.local.set({ made: [...others, group].slice(-MAX_MADE_GROUPS) });
}

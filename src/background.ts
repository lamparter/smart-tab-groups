import { askAi } from "./ai.ts";
import { assign, type Group, type OpenTab } from "./assign.ts";
import type { Vector } from "./embedder.ts";
import type { SortRequest, SortResponse, SortResult } from "./messages.ts";
import { normalise, parseCustomProjects, parseUrl, subjectOf, type Page } from "./pages.ts";
import { planWindow } from "./plan.ts";
import { loadKnownProjects, loadSettings, onSettingsChanged, rememberProjects } from "./settings.ts";

const UNGROUPED = chrome.tabGroups.TAB_GROUP_ID_NONE;

/** Wait for a page's title to settle, but not forever if it keeps changing. */
const SETTLE_MS = 1_500;
const MAX_WAIT_MS = 5_000;

/** Chrome refuses to change tabs while one is being dragged. */
const RETRY_MS = 500;
const MAX_ATTEMPTS = 6;

/** Kept for the browser session, because Chrome often restarts this worker. */
interface Memory {
  /** Group ID -> key of the bucket we made it for. */
  madeFor: Record<string, string>;
  /** Tab ID -> the site it showed when the user took it out of a group. */
  removedFrom: Record<string, string>;
}

async function loadMemory(): Promise<Memory> {
  return chrome.storage.session.get<Memory>({ madeFor: {}, removedFrom: {} });
}

// Run one job at a time, so that two sorts never act on the same tabs.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job);
  queue = result.catch(() => undefined);
  return result;
}

async function whenTabsAreFree<T>(change: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await change();
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !String(error).includes("cannot be edited right now")) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

async function describe(texts: string[]): Promise<{ vectors: Map<string, Vector>; problem?: string }> {
  const unique = [...new Set(texts.filter(Boolean))];
  if (unique.length === 0) return { vectors: new Map() };
  try {
    const vectors = await askAi({ type: "embed", texts: unique });
    return { vectors: new Map(unique.map((text, index) => [text, vectors[index]!])) };
  } catch (error) {
    // Addresses, project names and keywords still work without the model.
    console.warn("The language model is unavailable", error);
    return { vectors: new Map(), problem: error instanceof Error ? error.message : String(error) };
  }
}

const siteOf = (page: Page) => parseUrl(page)?.hostname ?? "";

interface WindowState {
  /** Every ordinary tab in the window, grouped or not. */
  tabs: OpenTab[];
  /** Those that may be moved. */
  movable: OpenTab[];
  groups: Group[];
}

async function readWindow(windowId: number, requested: boolean): Promise<WindowState> {
  const [memory, chromeTabs, chromeGroups] = await Promise.all([
    loadMemory(),
    chrome.tabs.query({ windowId }),
    chrome.tabGroups.query({ windowId }),
  ]);
  const tabs: OpenTab[] = [];
  const movable: OpenTab[] = [];
  for (const { id, url, title, groupId, pinned, status } of chromeTabs) {
    if (id === undefined || pinned || !parseUrl({ url })) continue;
    const tab: OpenTab = { id, url, title, groupId: groupId === UNGROUPED ? undefined : groupId };
    tabs.push(tab);

    if (requested) {
      // Broad groups we made can be split into projects. Others stay as they are.
      if (tab.groupId === undefined || memory.madeFor[groupId]?.startsWith("topic:")) movable.push(tab);
    } else if (tab.groupId === undefined && status !== "loading" && memory.removedFrom[id] !== siteOf(tab)) {
      movable.push(tab);
    }
  }
  const groups = chromeGroups.map((group): Group => ({
    id: group.id,
    title: group.title ?? "",
    colour: group.color,
    madeFor: memory.madeFor[group.id],
  }));
  return { tabs, movable, groups };
}

async function groupTabs(tabIds: number[], target: { groupId: number } | { windowId: number }): Promise<number> {
  const options = "groupId" in target ? target : { createProperties: target };
  return whenTabsAreFree(() => chrome.tabs.group({ ...options, tabIds: tabIds as [number, ...number[]] }));
}

async function sortWindow(windowId: number, requested: boolean): Promise<SortResult> {
  const nothing: SortResult = { sorted: 0 };
  const window = await chrome.windows.get(windowId);
  if (window.type !== "normal") return nothing;
  const settings = await loadSettings();
  if (!requested && !settings.automatic) return nothing;

  const [{ tabs, movable, groups }, known] = await Promise.all([
    readWindow(windowId, requested),
    loadKnownProjects(),
  ]);
  const wantsVectors = settings.detail === "projects" && movable.length > 0;
  const { vectors, problem } = wantsVectors
    ? await describe([...tabs.map(subjectOf), ...groups.map(({ title }) => title)])
    : { vectors: new Map<string, Vector>() };

  const { places, found } = assign(movable, tabs, groups, {
    detail: settings.detail,
    minTabs: settings.minTabs,
    custom: parseCustomProjects(settings.projects),
    known,
    vectors,
  });
  await rememberProjects(known, found);

  const plan = planWindow(movable, places, groups, { minTabs: settings.minTabs, resetColours: requested });
  let sorted = 0;
  for (const { groupId, colour } of plan.recolour) {
    await whenTabsAreFree(() => chrome.tabGroups.update(groupId, { color: colour }));
  }
  for (const { groupId, tabIds } of plan.join) {
    await groupTabs(tabIds, { groupId });
    sorted += tabIds.length;
  }
  const { madeFor } = await loadMemory();
  for (const { bucket, colour, tabIds } of plan.create) {
    const groupId = await groupTabs(tabIds, { windowId });
    madeFor[groupId] = bucket.key;
    await chrome.storage.session.set({ madeFor });
    await whenTabsAreFree(() => chrome.tabGroups.update(groupId, { title: bucket.name, color: colour }));
    sorted += tabIds.length;
  }

  if (settings.nano && settings.detail === "projects") {
    void refine(windowId).catch((error: unknown) => console.debug("Could not refine window", windowId, error));
  }
  return { sorted, problem };
}

const MAX_NANO_TABS = 20;
const MAX_NANO_TITLES = 6;
/** What Gemini Nano has already been asked, so it is not asked again. */
const asked = new Set<string>();

/**
 * Has Gemini Nano name new groups and place unclear tabs. It takes seconds, so
 * it runs after the fast sort, outside the queue, and rechecks before acting.
 */
async function refine(windowId: number): Promise<void> {
  const { madeFor } = await loadMemory();
  const before = await readWindow(windowId, false);
  const titlesIn = (groupId: number) =>
    before.tabs.filter((tab) => tab.groupId === groupId).map(subjectOf).slice(0, MAX_NANO_TITLES);

  for (const group of before.groups) {
    const question = `name ${group.id}`;
    // Only replace the name we gave it, never one the user chose.
    if (madeFor[group.id] !== `cluster:${normalise(group.title)}` || asked.has(question)) continue;
    asked.add(question);
    const name = await askAi({ type: "name", titles: titlesIn(group.id) });
    if (!name) continue;
    await enqueue(async () => {
      const { title } = await chrome.tabGroups.get(group.id);
      if (title === group.title) await whenTabsAreFree(() => chrome.tabGroups.update(group.id, { title: name }));
    });
  }

  const groups = before.groups.filter(({ title }) => title);
  const names = groups.map(({ title }) => title).join("\n");
  const questionFor = (tab: OpenTab) => `place ${tab.id}\n${subjectOf(tab)}\n${names}`;
  const unclear = before.movable.filter((tab) => !asked.has(questionFor(tab))).slice(0, MAX_NANO_TABS);
  if (groups.length === 0 || unclear.length === 0) return;
  for (const tab of unclear) asked.add(questionFor(tab));

  const answers = await askAi({
    type: "place",
    groups: groups.map(({ id, title }) => ({ name: title, titles: titlesIn(id) })),
    tabs: unclear.map(subjectOf),
  });
  await enqueue(async () => {
    const now = await readWindow(windowId, false);
    for (const [index, tab] of unclear.entries()) {
      const group = groups[answers[index] ?? -1];
      const isUnchanged = now.movable.some(({ id, url }) => id === tab.id && url === tab.url);
      if (group && isUnchanged && now.groups.some(({ id }) => id === group.id)) {
        await groupTabs([tab.id], { groupId: group.id });
      }
    }
  });
}

const waiting = new Map<number, { timer: ReturnType<typeof setTimeout>; since: number }>();

function sortSoon(windowId: number): void {
  const now = Date.now();
  const previous = waiting.get(windowId);
  clearTimeout(previous?.timer);
  const since = previous?.since ?? now;
  const delay = Math.max(0, Math.min(SETTLE_MS, since + MAX_WAIT_MS - now));
  const timer = setTimeout(() => {
    waiting.delete(windowId);
    enqueue(() => sortWindow(windowId, false)).catch((error: unknown) => {
      // Tabs and windows can close at any moment; the next event tries again.
      console.debug("Could not sort window", windowId, error);
    });
  }, delay);
  waiting.set(windowId, { timer, since });
}

async function sortEveryWindow(): Promise<void> {
  for (const window of await chrome.windows.getAll({ windowTypes: ["normal"] })) {
    if (window.id !== undefined) sortSoon(window.id);
  }
}

/** We never ungroup tabs, so a tab that leaves its group was moved by the user. */
async function rememberRemoval(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  const { removedFrom } = await loadMemory();
  removedFrom[tab.id] = siteOf(tab);
  await chrome.storage.session.set({ removedFrom });
}

/** Keeps the name the user gives a project's group for the next time it is made. */
async function rememberTitle({ id, title }: chrome.tabGroups.TabGroup): Promise<void> {
  const [{ madeFor }, known] = await Promise.all([loadMemory(), loadKnownProjects()]);
  const project = known.find(({ key }) => key === madeFor[id]);
  if (project && title && title !== (project.title ?? project.name)) {
    await rememberProjects(known, [{ ...project, title }]);
  }
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.groupId === UNGROUPED) void enqueue(() => rememberRemoval({ ...tab, id: tabId }));
  if (tab.groupId !== UNGROUPED || tab.pinned) return;
  if (change.status === "complete" || change.title !== undefined || change.pinned === false) {
    sortSoon(tab.windowId);
  }
});

chrome.tabs.onAttached.addListener((_tabId, { newWindowId }) => sortSoon(newWindowId));

chrome.tabs.onRemoved.addListener((tabId) => {
  void enqueue(async () => {
    const { removedFrom } = await loadMemory();
    if (!(tabId in removedFrom)) return;
    delete removedFrom[tabId];
    await chrome.storage.session.set({ removedFrom });
  });
});

// The user may add, rename or recolour a group so that it clashes with another.
chrome.tabGroups.onCreated.addListener((group) => sortSoon(group.windowId));
chrome.tabGroups.onUpdated.addListener((group) => {
  sortSoon(group.windowId);
  void enqueue(() => rememberTitle(group));
});

chrome.tabGroups.onRemoved.addListener((group) => {
  void enqueue(async () => {
    const { madeFor } = await loadMemory();
    if (!(group.id in madeFor)) return;
    delete madeFor[group.id];
    await chrome.storage.session.set({ madeFor });
  });
});

chrome.runtime.onInstalled.addListener(() => void sortEveryWindow());

onSettingsChanged(() => void sortEveryWindow());

chrome.runtime.onMessage.addListener(
  (request: SortRequest, _sender, respond: (response: SortResponse) => void) => {
    if (request.type !== "sort") return;
    enqueue(() => sortWindow(request.windowId, true)).then(
      (result) => respond(result),
      (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) }),
    );
    return true; // Keep the channel open for the asynchronous response.
  },
);

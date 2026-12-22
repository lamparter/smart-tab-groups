import { classify } from "./classify.ts";
import type { SortRequest, SortResponse } from "./messages.ts";
import { planWindow, type Group, type SortableTab } from "./plan.ts";
import { loadSettings } from "./settings.ts";

const UNGROUPED = chrome.tabGroups.TAB_GROUP_ID_NONE;

/** Wait for a page's title to settle, but not forever if it keeps changing. */
const SETTLE_MS = 1_500;
const MAX_WAIT_MS = 5_000;

/** Chrome refuses to change tabs while one is being dragged. */
const RETRY_MS = 500;
const MAX_ATTEMPTS = 6;

/** Kept for the browser session, because Chrome often restarts this worker. */
interface Memory {
  /** Group ID -> the topic we made it for. */
  madeFor: Record<string, string>;
  /** Tab ID -> the topic whose group the user took it out of. */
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

/** Sorts one window and returns how many tabs were put into groups. */
async function sortWindow(windowId: number, requested: boolean): Promise<number> {
  const window = await chrome.windows.get(windowId);
  if (window.type !== "normal") return 0;

  const [settings, memory, tabs, chromeGroups] = await Promise.all([
    loadSettings(),
    loadMemory(),
    chrome.tabs.query({ windowId }),
    chrome.tabGroups.query({ windowId }),
  ]);
  if (!requested && !settings.automatic) return 0;

  // Tabs that are pinned or already in a group are where the user wants them.
  const sortable: SortableTab[] = [];
  for (const tab of tabs) {
    if (tab.id === undefined || tab.pinned || tab.groupId !== UNGROUPED) continue;
    if (!requested && tab.status === "loading") continue;
    const topic = classify(tab);
    if (!topic) continue;
    if (!requested && memory.removedFrom[tab.id] === topic.name) continue;
    sortable.push({ id: tab.id, topic });
  }

  const groups = chromeGroups.map((group): Group => ({
    id: group.id,
    title: group.title ?? "",
    colour: group.color,
    madeFor: memory.madeFor[group.id],
  }));

  const plan = planWindow(sortable, groups, { minTabs: settings.minTabs, resetColours: requested });

  let sorted = 0;
  for (const { groupId, colour } of plan.recolour) {
    await whenTabsAreFree(() => chrome.tabGroups.update(groupId, { color: colour }));
  }
  for (const { groupId, tabIds } of plan.join) {
    await whenTabsAreFree(() => chrome.tabs.group({ groupId, tabIds: tabIds as [number, ...number[]] }));
    sorted += tabIds.length;
  }
  for (const { topic, colour, tabIds } of plan.create) {
    const groupId = await whenTabsAreFree(() =>
      chrome.tabs.group({ createProperties: { windowId }, tabIds: tabIds as [number, ...number[]] }),
    );
    memory.madeFor[groupId] = topic.name;
    await chrome.storage.session.set({ madeFor: memory.madeFor });
    await whenTabsAreFree(() => chrome.tabGroups.update(groupId, { title: topic.name, color: colour }));
    sorted += tabIds.length;
  }
  return sorted;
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
  const topic = classify(tab);
  if (tab.id === undefined || !topic) return;
  const { removedFrom } = await loadMemory();
  removedFrom[tab.id] = topic.name;
  await chrome.storage.session.set({ removedFrom });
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
chrome.tabGroups.onUpdated.addListener((group) => sortSoon(group.windowId));

chrome.tabGroups.onRemoved.addListener((group) => {
  void enqueue(async () => {
    const { madeFor } = await loadMemory();
    if (!(group.id in madeFor)) return;
    delete madeFor[group.id];
    await chrome.storage.session.set({ madeFor });
  });
});

chrome.runtime.onInstalled.addListener(() => void sortEveryWindow());

chrome.storage.local.onChanged.addListener(() => void sortEveryWindow());

chrome.runtime.onMessage.addListener(
  (request: SortRequest, _sender, respond: (response: SortResponse) => void) => {
    if (request.type !== "sort") return;
    enqueue(() => sortWindow(request.windowId, true)).then(
      (sorted) => respond({ sorted }),
      (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) }),
    );
    return true; // Keep the channel open for the asynchronous response.
  },
);

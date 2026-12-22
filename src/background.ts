import { askAi } from "./ai.ts";
import { assign, couldBelong, dwindled, hasOutgrown, isMisplaced, mayJoin, type Group, type OpenTab } from "./assign.ts";
import type { Vector } from "./embedder.ts";
import type { SortRequest, SortResponse, SortResult } from "./messages.ts";
import { identifyProject, normalise, parseCustomProjects, parseUrl, subjectOf, type Page } from "./pages.ts";
import { planWindow } from "./plan.ts";
import {
  loadKnownProjects, loadMadeGroups, loadSettings, onSettingsChanged, rememberMadeGroup, rememberProjects,
} from "./settings.ts";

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
  /** Tab ID -> the group we put it in, as opposed to the user, and the page it showed then. */
  placed: Record<string, { groupId: number; page: string }>;
  /** What Gemini Nano has already been asked, so it is not asked again. */
  asked: string[];
}

async function loadMemory(): Promise<Memory> {
  return chrome.storage.session.get<Memory>({ madeFor: {}, removedFrom: {}, placed: {}, asked: [] });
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
/** The address without its fragment, which only says where on the page you are. */
const pageOf = (page: Page) => (page.url ?? "").replace(/#.*/, "");

interface WindowState {
  /** Every ordinary tab in the window, grouped or not. */
  tabs: OpenTab[];
  /** Those that may be moved. */
  movable: OpenTab[];
  groups: Group[];
  /** Tabs in a group because we put them there. */
  placedByUs: OpenTab[];
  /** Those of them that have since gone to another page. */
  movedOn: OpenTab[];
  /** Tabs in groups we made, whoever put them there. */
  inOurGroups: OpenTab[];
}

/** Recognises groups we made before Chrome or the extension restarted. */
async function reclaimGroups(madeFor: Memory["madeFor"], groups: chrome.tabGroups.TabGroup[]): Promise<void> {
  const unclaimed = groups.filter(({ id }) => !(id in madeFor));
  if (unclaimed.length === 0) return;
  const made = await loadMadeGroups();
  let changed = false;
  for (const { id, title, color } of unclaimed) {
    const match = made.find((group) => group.title === title && group.colour === color);
    if (!match) continue;
    madeFor[id] = match.key;
    changed = true;
  }
  if (changed) await chrome.storage.session.set({ madeFor });
}

async function readWindow(windowId: number, requested: boolean): Promise<WindowState> {
  const [memory, chromeTabs, chromeGroups] = await Promise.all([
    loadMemory(),
    chrome.tabs.query({ windowId }),
    chrome.tabGroups.query({ windowId }),
  ]);
  await reclaimGroups(memory.madeFor, chromeGroups);
  const tabs: OpenTab[] = [];
  const movable: OpenTab[] = [];
  const placedByUs: OpenTab[] = [];
  const movedOn: OpenTab[] = [];
  const inOurGroups: OpenTab[] = [];
  for (const { id, url, title, groupId, pinned, status } of chromeTabs) {
    if (id === undefined || pinned || !parseUrl({ url })) continue;
    const tab: OpenTab = { id, url, title, groupId: groupId === UNGROUPED ? undefined : groupId };
    tabs.push(tab);

    if (tab.groupId !== undefined) {
      if (status !== "loading" && memory.madeFor[groupId]) inOurGroups.push(tab);
      const placed = memory.placed[id];
      if (placed?.groupId !== groupId) continue;
      placedByUs.push(tab);
      const hasMovedOn = status !== "loading" && placed.page !== pageOf(tab);
      if (hasMovedOn) movedOn.push(tab);
      // Tabs we put in a broad group can move on to something more specific.
      if (hasMovedOn || memory.madeFor[groupId]?.startsWith("topic:")) movable.push(tab);
    } else if (requested || (status !== "loading" && memory.removedFrom[id] !== siteOf(tab))) {
      movable.push(tab);
    }
  }
  const groups = chromeGroups.map((group): Group => ({
    id: group.id,
    title: group.title ?? "",
    colour: group.color,
    madeFor: memory.madeFor[group.id],
  }));
  return { tabs, movable, groups, placedByUs, movedOn, inOurGroups };
}

async function groupTabs(tabs: OpenTab[], target: { groupId: number } | { windowId: number }): Promise<number> {
  const options = "groupId" in target ? target : { createProperties: target };
  const groupId = await whenTabsAreFree(() =>
    chrome.tabs.group({ ...options, tabIds: tabs.map(({ id }) => id) as [number, ...number[]] }),
  );
  const { placed } = await loadMemory();
  for (const tab of tabs) placed[tab.id] = { groupId, page: pageOf(tab) };
  await chrome.storage.session.set({ placed });
  return groupId;
}

/** Tabs we are ungrouping, so that we do not mistake it for the user's doing. */
const releasing = new Set<number>();

async function release(tabId: number): Promise<void> {
  releasing.add(tabId);
  try {
    await whenTabsAreFree(() => chrome.tabs.ungroup(tabId));
  } catch (error) {
    releasing.delete(tabId);
    throw error;
  }
}

async function dissolveDwindled(windowId: number): Promise<void> {
  // Look again, because sorting has just moved tabs around.
  const { groups } = await readWindow(windowId, false);
  const tabs = await chrome.tabs.query({ windowId });
  for (const group of dwindled(groups, tabs)) {
    const last = tabs.find(({ groupId }) => groupId === group.id);
    if (last?.id !== undefined) await release(last.id);
  }
}

async function sortWindow(windowId: number, requested: boolean, recheck = false): Promise<SortResult> {
  const nothing: SortResult = { sorted: 0, removed: 0 };
  const window = await chrome.windows.get(windowId);
  if (window.type !== "normal") return nothing;
  const settings = await loadSettings();
  if (!requested && !settings.automatic) return nothing;

  const [{ tabs, movable, groups: allGroups, placedByUs, movedOn, inOurGroups }, known] = await Promise.all([
    readWindow(windowId, requested),
    loadKnownProjects(),
  ]);
  const custom = parseCustomProjects(settings.projects);
  const open = tabs.map(identifyProject).filter((project) => project !== null);
  const groups = allGroups.filter((group) => mayJoin(group, [...custom, ...known, ...open]));

  const wantsVectors = settings.detail === "projects" && (movable.length > 0 || (requested && placedByUs.length > 0) || (recheck && inOurGroups.length > 0));
  const { vectors, problem } = wantsVectors
    ? await describe([...tabs.map(subjectOf), ...groups.map(({ title }) => title)])
    : { vectors: new Map<string, Vector>() };

  if (requested) {
    // Take the chance to correct our own mistakes, but never the user's choices.
    const mistakes = placedByUs.filter((tab) => !movable.includes(tab) && isMisplaced(tab, groups, tabs, vectors));
    movable.push(...mistakes);
  }

  // Asked to look again, so tabs need not have moved on, or been put there by us.
  const groupOf = (tab: OpenTab) => groups.find(({ id }) => id === tab.groupId);
  const outgrown = (recheck ? [...new Set([...movedOn, ...inOurGroups])] : movedOn).filter((tab) => {
    const group = groupOf(tab);
    return group !== undefined && hasOutgrown(tab, group, tabs, vectors);
  });
  movable.push(...outgrown.filter((tab) => !movable.includes(tab)));

  const { places, found } = assign(movable, tabs, groups, {
    detail: settings.detail,
    minTabs: settings.minTabs,
    custom,
    known,
    vectors,
  });
  await rememberProjects(known, found);

  const plan = planWindow(movable, places, allGroups, { minTabs: settings.minTabs, resetColours: requested });
  const tabsById = new Map(tabs.map((tab) => [tab.id, tab]));
  const pick = (tabIds: number[]) => tabIds.map((id) => tabsById.get(id)!);
  let sorted = 0;
  for (const { groupId, colour } of plan.recolour) {
    await whenTabsAreFree(() => chrome.tabGroups.update(groupId, { color: colour }));
  }
  for (const { groupId, tabIds } of plan.join) {
    await groupTabs(pick(tabIds), { groupId });
    sorted += tabIds.length;
  }
  const { madeFor } = await loadMemory();
  for (const { bucket, colour, tabIds } of plan.create) {
    const groupId = await groupTabs(pick(tabIds), { windowId });
    madeFor[groupId] = bucket.key;
    await chrome.storage.session.set({ madeFor });
    await whenTabsAreFree(() => chrome.tabGroups.update(groupId, { title: bucket.name, color: colour }));
    await rememberMadeGroup({ key: bucket.key, title: bucket.name, colour });
    sorted += tabIds.length;
  }

  // Tabs that have gone to something else, but have no better group to go to.
  const moved = new Set([...plan.join, ...plan.create].flatMap(({ tabIds }) => tabIds));
  let removed = 0;
  for (const tab of outgrown) {
    if (moved.has(tab.id) || places.get(tab.id) === tab.groupId) continue;
    await release(tab.id);
    removed++;
  }

  // If the user wants groups of one, leave them be.
  if (settings.minTabs > 1) await dissolveDwindled(windowId);

  if (settings.nano && settings.detail === "projects") {
    refineSoon(windowId, recheck);
  }
  return { sorted, removed, problem };
}

const MAX_NANO_TABS = 20;
const MAX_NANO_TITLES = 6;
/** Each use wakes the graphics card, so wait for a few tabs and a quiet moment. */
const MIN_NANO_TABS = 3;
const NANO_QUIET_MS = 20_000;
const MAX_REMEMBERED_QUESTIONS = 500;

const refining = new Map<number, ReturnType<typeof setTimeout>>();

function refineSoon(windowId: number, recheck: boolean): void {
  clearTimeout(refining.get(windowId));
  const start = () => {
    refining.delete(windowId);
    refine(windowId, recheck).catch((error: unknown) => console.debug("Could not refine window", windowId, error));
  };
  refining.set(windowId, setTimeout(start, recheck ? 0 : NANO_QUIET_MS));
}

/**
 * Has Gemini Nano name new groups and place unclear tabs. It takes seconds, so
 * it runs after the fast sort, outside the queue, and rechecks before acting.
 */
async function refine(windowId: number, recheck: boolean): Promise<void> {
  const { madeFor, asked: remembered } = await loadMemory();
  const asked = new Set(remembered);
  const isNew = (question: string) => recheck || !asked.has(question);
  const before = await readWindow(windowId, false);
  const titlesIn = (groupId: number) =>
    before.tabs.filter((tab) => tab.groupId === groupId).map(subjectOf).slice(0, MAX_NANO_TITLES);

  // Only replace names we gave, never one the user chose.
  const nameQuestion = (group: Group) => `name ${group.id}`;
  const unnamed = before.groups.filter(
    (group) => madeFor[group.id] === `cluster:${normalise(group.title)}` && isNew(nameQuestion(group)),
  );
  const placeQuestion = (tab: OpenTab) => `place ${tab.id} ${subjectOf(tab)}`;
  const groups = before.groups.filter(({ title, madeFor }) => title && madeFor);
  const { vectors } = await describe([...before.tabs.map(subjectOf), ...groups.map(({ title }) => title)]);
  const isPossible = (tab: OpenTab, group: Group) => couldBelong(tab, group, before.tabs, vectors);
  let unclear = before.movable
    .filter((tab) => tab.groupId === undefined && isNew(placeQuestion(tab)))
    .filter((tab) => groups.some((group) => isPossible(tab, group)))
    .slice(0, MAX_NANO_TABS);
  if (!recheck && unclear.length < MIN_NANO_TABS) unclear = [];
  if (unnamed.length === 0 && unclear.length === 0) return;

  // Nothing is marked as asked while on battery, so it is all done later.
  const { nanoOnBattery } = await loadSettings();
  if (!nanoOnBattery && !(await askAi({ type: "power" }))) return;

  // Chrome often restarts this worker, so remember across restarts.
  for (const question of [...unnamed.map(nameQuestion), ...unclear.map(placeQuestion)]) asked.add(question);
  await chrome.storage.session.set({ asked: [...asked].slice(-MAX_REMEMBERED_QUESTIONS) });

  for (const group of unnamed) {
    const name = await askAi({ type: "name", titles: titlesIn(group.id) });
    if (!name) continue;
    await enqueue(async () => {
      const { title } = await chrome.tabGroups.get(group.id);
      if (title === group.title) await whenTabsAreFree(() => chrome.tabGroups.update(group.id, { title: name }));
    });
  }

  if (unclear.length === 0) return;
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
      if (group && isPossible(tab, group) && isUnchanged && now.groups.some(({ id }) => id === group.id)) {
        await groupTabs([tab], { groupId: group.id });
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

/** Notes a tab that the user took out of its group, so that it is not put back. */
async function rememberRemoval(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  // Moving between groups can briefly look like leaving one.
  const current = await chrome.tabs.get(tab.id).catch(() => null);
  if (current?.groupId !== UNGROUPED) return;
  const { removedFrom, placed } = await loadMemory();
  if (!releasing.delete(tab.id)) removedFrom[tab.id] = siteOf(tab);
  delete placed[tab.id];
  await chrome.storage.session.set({ removedFrom, placed });
}

/** Keeps up with changes to our groups, and the names the user gives projects. */
async function rememberTitle({ id, title, color }: chrome.tabGroups.TabGroup): Promise<void> {
  const [{ madeFor }, known] = await Promise.all([loadMemory(), loadKnownProjects()]);
  const key = madeFor[id];
  if (!key) return;
  if (title) await rememberMadeGroup({ key, title, colour: color });
  const project = known.find((candidate) => candidate.key === key);
  if (project && title && title !== (project.title ?? project.name)) {
    await rememberProjects(known, [{ ...project, title }]);
  }
}

/** Sorts again if a tab we grouped now shows something else. */
async function checkMovedOn(tabId: number, tab: chrome.tabs.Tab): Promise<void> {
  const placed = (await loadMemory()).placed[tabId];
  if (placed?.groupId === tab.groupId && placed.page !== pageOf(tab)) sortSoon(tab.windowId);
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.groupId === UNGROUPED) void enqueue(() => rememberRemoval({ ...tab, id: tabId }));
  // Its old group may have just one tab left.
  if (change.groupId !== undefined) sortSoon(tab.windowId);
  if (tab.pinned) return;
  if (change.status === "complete" || change.title !== undefined || change.pinned === false) {
    if (tab.groupId === UNGROUPED) sortSoon(tab.windowId);
    else void checkMovedOn(tabId, tab);
  }
});

chrome.tabs.onAttached.addListener((_tabId, { newWindowId }) => sortSoon(newWindowId));

chrome.tabs.onDetached.addListener((_tabId, { oldWindowId }) => sortSoon(oldWindowId));

chrome.tabs.onRemoved.addListener((tabId, { windowId, isWindowClosing }) => {
  if (!isWindowClosing) sortSoon(windowId);
  void enqueue(async () => {
    const { removedFrom, placed } = await loadMemory();
    if (!(tabId in removedFrom) && !(tabId in placed)) return;
    delete removedFrom[tabId];
    delete placed[tabId];
    await chrome.storage.session.set({ removedFrom, placed });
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
    enqueue(() => sortWindow(request.windowId, true, request.recheck)).then(
      (result) => respond(result),
      (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) }),
    );
    return true; // Keep the channel open for the asynchronous response.
  },
);

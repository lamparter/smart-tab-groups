import { classify, matchesSite } from "./classify.ts";
import type { Vector } from "./embedder.ts";
import {
  identifyLocalServer, identifyProject, matchesCustomProject, mentions, normalise, parseUrl, subjectOf,
  type CustomProject, type Page, type Project,
} from "./pages.ts";
import { closest, cluster, fit, nameCluster } from "./similarity.ts";
import { ALL_COLOURS, TOPICS, type Colour, type Topic } from "./topics.ts";

export type Detail = "projects" | "topics";

export interface Group {
  id: number;
  title: string;
  colour: Colour;
  /** Key of the bucket this group was made for. Only groups we made have one. */
  madeFor?: string;
}

export interface OpenTab extends Page {
  id: number;
  /** The group it is in, or undefined if it has none. */
  groupId?: number;
}

/** Somewhere tabs can go, whether or not a group for it exists yet. */
export interface Bucket {
  /** Starts with "project:", "cluster:" or "topic:". */
  key: string;
  name: string;
  colours: Colour[];
}

export interface AssignOptions {
  detail: Detail;
  minTabs: number;
  custom: CustomProject[];
  /** Projects seen before, whose pages may not be open now. */
  known: Project[];
  /** Vectors by subject. Empty if the model is unavailable. */
  vectors: Map<string, Vector>;
}

/** Fewer than this is too little evidence that a cluster means anything. */
const MIN_CLUSTER = 3;
/** Pages about these are often research for a project, so they join one easily. */
const PROJECT_TOPICS = ["Coding", "Work"];
const OTHER_TOPIC_JOIN_SCORE = 0.5;
/** Pages that joined by resemblance can vouch for others, but only for close ones. */
const SECOND_PASS_JOIN_SCORE = 0.5;
/** Below this, a page has nothing to do with a group. */
const UNRELATED_SCORE = 0.15;

/** The same project gets the same colour every time. */
function coloursFor(key: string): Colour[] {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  const start = hash % ALL_COLOURS.length;
  return [...ALL_COLOURS.slice(start), ...ALL_COLOURS.slice(0, start)];
}

export function projectBucket({ key, name, title }: Project): Bucket {
  return { key, name: title ?? name, colours: coloursFor(key) };
}

function topicBucket(topic: Topic): Bucket {
  return { key: `topic:${topic.name}`, name: topic.name, colours: topic.colours };
}

function clusterBucket(tabs: OpenTab[]): Bucket {
  const name = nameCluster(tabs.map(subjectOf));
  const key = `cluster:${normalise(name)}`;
  const topics = tabs.map((tab) => classify(tab)).filter((topic) => topic !== null);
  const common = topics.find((topic) => topics.filter((other) => other === topic).length * 2 > tabs.length);
  return { key, name, colours: common?.colours ?? coloursFor(key) };
}

export function topicOfGroup(group: Group): Topic | undefined {
  const title = group.title.trim().toLowerCase();
  return TOPICS.find(
    (topic) =>
      group.madeFor === `topic:${topic.name}` ||
      topic.name.toLowerCase() === title ||
      topic.aliases.includes(title),
  );
}

export function groupFor(bucket: Bucket, groups: Group[]): Group | undefined {
  return (
    groups.find((group) => group.madeFor === bucket.key) ??
    groups.find((group) => normalise(group.title) === normalise(bucket.name)) ??
    groups.find((group) => topicOfGroup(group) && `topic:${topicOfGroup(group)!.name}` === bucket.key)
  );
}

/** Whether a tab names the project or subject of the group it is in. */
function isProven(tab: OpenTab, group: Group): boolean {
  return (
    (group.madeFor !== undefined && identifyProject(tab)?.key === group.madeFor) ||
    mentions(tab, { key: "", name: group.title })
  );
}

/**
 * Vectors for what a group is about: its title, and the tabs that prove they
 * belong if there are any. Otherwise wrong tabs would vouch for each other.
 */
function essenceOf(group: Group, tabs: OpenTab[], vectors: Map<string, Vector>, except?: OpenTab): Vector[] {
  const members = tabs.filter((tab) => tab.groupId === group.id && tab.id !== except?.id);
  const proven = members.filter((tab) => isProven(tab, group));
  return [group.title, ...(proven.length > 0 ? proven : members).map(subjectOf)]
    .map((text) => vectors.get(text))
    .filter((vector) => vector !== undefined);
}

/**
 * Whether it is believable that a tab belongs in a group. Used to check Gemini
 * Nano, which tends to pick the only group on offer however wrong it is.
 */
export function couldBelong(tab: OpenTab, group: Group, tabs: OpenTab[], vectors: Map<string, Vector>): boolean {
  const topic = classify(tab);
  if (topic && !PROJECT_TOPICS.includes(topic.name) && topicOfGroup(group) !== topic) return false;
  const vector = vectors.get(subjectOf(tab));
  return vector !== undefined && fit(vector, essenceOf(group, tabs, vectors, tab)) >= UNRELATED_SCORE;
}

/** Whether a tab has nothing in common with the group it is in. */
export function isMisplaced(tab: OpenTab, groups: Group[], tabs: OpenTab[], vectors: Map<string, Vector>): boolean {
  const group = groups.find(({ id }) => id === tab.groupId);
  const vector = vectors.get(subjectOf(tab));
  if (!group || !vector || topicOfGroup(group) || isProven(tab, group)) return false;
  const others = essenceOf(group, tabs, vectors, tab);
  return others.length > 0 && fit(vector, others) < UNRELATED_SCORE;
}

/** Sites whose documents can be about anything, so only the title counts. */
const DOCUMENT_SITES = ["docs.google.com", "notion.so", "notion.com", "onedrive.live.com", "sharepoint.com", "onenote.com"];

function clearTopic(tab: OpenTab): Topic | null {
  const url = parseUrl(tab);
  const isDocument = url !== null && DOCUMENT_SITES.some((site) => matchesSite(url, site));
  return classify(isDocument ? { url: "https://document.invalid/", title: subjectOf(tab) } : tab);
}

/**
 * Whether the page a tab now shows clearly has no place in its group. Unclear
 * pages get the benefit of the doubt, so that tabs do not hop about.
 */
export function hasOutgrown(tab: OpenTab, group: Group, tabs: OpenTab[], vectors: Map<string, Vector>): boolean {
  if (isProven(tab, group)) return false;
  const topic = clearTopic(tab);
  const own = topicOfGroup(group);
  if (own) return topic !== null && topic !== own && classify(tab) !== own;

  const isProject = group.madeFor?.startsWith("project:") ?? false;
  if (isProject && identifyProject(tab)) return true;
  // Without the model, there is no telling what the group's other pages are about.
  const vector = vectors.get(subjectOf(tab));
  if (!vector) return false;
  if (isMisplaced(tab, [group], tabs, vectors)) return true;
  if (topic === null || PROJECT_TOPICS.includes(topic.name)) return false;
  // Flights belong in a group about Japan if travel is what most of its pages are about.
  const counts = new Map<Topic | null, number>();
  for (const other of tabs) {
    if (other.groupId === group.id) counts.set(classify(other), (counts.get(classify(other)) ?? 0) + 1);
  }
  counts.delete(null);
  const count = counts.get(topic) ?? 0;
  if (count > 1 && count === Math.max(...counts.values())) return false;
  return fit(vector, essenceOf(group, tabs, vectors, tab)) < OTHER_TOPIC_JOIN_SCORE;
}

/** Titles other extensions give their groups, whatever our projects are called. */
const RESERVED_TITLES = ["claude"];

/**
 * Whether we may add tabs to a group. Chrome does not say who made a group, so
 * apart from our own, only those named exactly after a topic or project count.
 */
export function mayJoin(group: Group, projects: Project[]): boolean {
  if (group.madeFor) return true;
  const title = group.title.trim().toLowerCase();
  if (RESERVED_TITLES.includes(title)) return false;
  return (
    topicOfGroup(group) !== undefined ||
    projects.some(({ name, title: renamed }) => [name, renamed].some((text) => text?.toLowerCase() === title))
  );
}

/** Our groups that are down to their last tab, which no longer needs one. */
export function dwindled(groups: Group[], tabs: { groupId?: number }[]): Group[] {
  return groups.filter((group) => group.madeFor && tabs.filter(({ groupId }) => groupId === group.id).length === 1);
}

export interface Assignment {
  /** Tab ID -> an existing group's ID, or a bucket that may need a new group. */
  places: Map<number, number | Bucket>;
  /** Every project recognised from an address, to remember for next time. */
  found: Project[];
}

/**
 * Decides where each of `movable` belongs, from the surest evidence to the
 * least. Tabs without a clear place are left out.
 */
export function assign(movable: OpenTab[], all: OpenTab[], groups: Group[], options: AssignOptions): Assignment {
  const { custom, vectors, minTabs } = options;
  const places = new Map<number, number | Bucket>();
  const unplaced = () => movable.filter((tab) => !places.has(tab.id));

  const found = new Map<string, Project>();
  if (options.detail === "projects") {
    for (const tab of all) {
      const project = identifyProject(tab);
      if (project && !found.has(project.key)) found.set(project.key, project);
    }

    const buckets = new Map<string, Bucket>();
    const place = (tab: OpenTab, project: Project) => {
      const bucket = buckets.get(project.key) ?? projectBucket(project);
      buckets.set(project.key, bucket);
      places.set(tab.id, groupFor(bucket, groups)?.id ?? bucket);
    };

    const remembered = new Map(options.known.map((project) => [project.key, project]));
    // Longest first, so "tab-groups-website" is not mistaken for "tab-groups".
    const nameable = [...new Map([...found, ...remembered]).values()].sort((a, b) => b.name.length - a.name.length);
    for (const tab of movable) {
      const identified = identifyProject(tab);
      const project =
        custom.find((candidate) => matchesCustomProject(tab, candidate)) ??
        (identified && (remembered.get(identified.key) ?? identified)) ??
        nameable.find((candidate) => mentions(tab, candidate));
      if (project) place(tab, project);
    }

    // Join whichever project or custom group the page is clearly closest to.
    const vectorsOf = (tabs: OpenTab[]) =>
      tabs.map((tab) => vectors.get(subjectOf(tab))).filter((vector) => vector !== undefined);
    const joinClosest = (provenOnly: boolean, lowest?: number) => {
      const candidates = new Map<number | Bucket, OpenTab[]>();
      for (const group of groups) {
        if (!topicOfGroup(group)) {
          candidates.set(group.id, all.filter((tab) => tab.groupId === group.id && !movable.includes(tab)));
        }
      }
      for (const [tabId, value] of places) {
        const tab = movable.find(({ id }) => id === tabId)!;
        candidates.set(value, [...(candidates.get(value) ?? []), tab]);
      }
      const choices = [...candidates].map(([value, tabs]) => {
        const group = groups.find(({ id }) => id === value);
        const titleVector = vectors.get(group?.title ?? "");
        // Judge by the project's own pages if there are any, so that a group
        // does not drift away from its subject one loose match at a time.
        const proven = tabs.filter((tab) => group && isProven(tab, group));
        const judges =
          provenOnly && proven.length > 0 ? proven : tabs.filter((tab) => !isMisplaced(tab, groups, all, vectors));
        return { value, vectors: [...vectorsOf(judges), ...(titleVector ? [titleVector] : [])] };
      });
      for (const tab of unplaced()) {
        const vector = vectors.get(subjectOf(tab));
        if (!vector) continue;
        const topic = classify(tab);
        const minimum = topic && !PROJECT_TOPICS.includes(topic.name) ? OTHER_TOPIC_JOIN_SCORE : lowest;
        const choice = closest(vector, choices, minimum);
        if (choice !== null) places.set(tab.id, choice);
      }
    };
    joinClosest(true);
    joinClosest(false, SECOND_PASS_JOIN_SCORE);

    for (const tab of unplaced()) {
      const server = identifyLocalServer(tab);
      if (server) place(tab, server);
    }

    // Free the tabs of any project too small for a group, to be placed otherwise.
    const sizes = new Map<number | Bucket, number>();
    for (const value of places.values()) sizes.set(value, (sizes.get(value) ?? 0) + 1);
    for (const [tabId, value] of places) {
      if (typeof value !== "number" && sizes.get(value)! < minTabs) places.delete(tabId);
    }

    const loose = unplaced().filter((tab) => vectors.has(subjectOf(tab)));
    for (const indexes of cluster(loose.map((tab) => vectors.get(subjectOf(tab))!))) {
      if (indexes.length < Math.max(minTabs, MIN_CLUSTER)) continue;
      const tabs = indexes.map((index) => loose[index]!);
      const bucket = clusterBucket(tabs);
      for (const tab of tabs) places.set(tab.id, groupFor(bucket, groups)?.id ?? bucket);
    }
  }

  const topicBuckets = new Map(TOPICS.map((topic) => [topic, topicBucket(topic)]));
  for (const tab of unplaced()) {
    const topic = classify(tab);
    if (!topic) continue;
    const bucket = topicBuckets.get(topic)!;
    const group = groupFor(bucket, groups);
    // "Coding" says nothing useful once projects have groups of their own.
    if (group) places.set(tab.id, group.id);
    else if (options.detail === "topics" || topic.name !== "Coding") places.set(tab.id, bucket);
  }

  // A page with no topic of its own can still closely match a broad group.
  if (options.detail === "projects") {
    const broad = groups
      .filter(topicOfGroup)
      .map((group) => ({ value: group.id, vectors: essenceOf(group, all, vectors) }));
    for (const tab of unplaced()) {
      const vector = vectors.get(subjectOf(tab));
      const choice = vector && tab.groupId === undefined ? closest(vector, broad, SECOND_PASS_JOIN_SCORE) : null;
      if (choice !== null) places.set(tab.id, choice);
    }
  }

  return { places, found: [...found.values()] };
}

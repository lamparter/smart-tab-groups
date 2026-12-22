import { classify } from "./classify.ts";
import type { Vector } from "./embedder.ts";
import {
  identifyLocalServer, identifyProject, matchesCustomProject, mentions, normalise, subjectOf,
  type CustomProject, type Page, type Project,
} from "./pages.ts";
import { closest, cluster, nameCluster } from "./similarity.ts";
import { ALL_COLOURS, TOPICS, type Colour, type Topic } from "./topics.ts";

export type Detail = "projects" | "topics";

export interface Group {
  id: number;
  title: string;
  colour: Colour;
  /** Key of the bucket this group was made for, if the extension made it. */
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
        if (!topicOfGroup(group)) candidates.set(group.id, all.filter((tab) => tab.groupId === group.id));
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
        const proven = tabs.filter((tab) => group?.madeFor && identifyProject(tab)?.key === group.madeFor);
        const judges = provenOnly && proven.length > 0 ? proven : tabs;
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

  return { places, found: [...found.values()] };
}

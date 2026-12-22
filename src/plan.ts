import { ALL_COLOURS, TOPICS, type Colour, type Topic } from "./topics.ts";

export interface Group {
  id: number;
  title: string;
  colour: Colour;
  /** The topic this group was made for, if it was made by the extension. */
  madeFor?: string;
}

/** An ungrouped tab whose topic is known. */
export interface SortableTab {
  id: number;
  topic: Topic;
}

export interface Plan {
  join: { groupId: number; tabIds: number[] }[];
  create: { topic: Topic; colour: Colour; tabIds: number[] }[];
  recolour: { groupId: number; colour: Colour }[];
}

export interface PlanOptions {
  /** How many related tabs it takes before a new group is worthwhile. */
  minTabs: number;
  /** Return topic groups to their own colours, even if there is no clash. */
  resetColours: boolean;
}

export function topicOf(group: Group): Topic | undefined {
  const title = group.title.trim().toLowerCase();
  return (
    TOPICS.find((topic) => topic.name.toLowerCase() === title || topic.aliases.includes(title)) ??
    // Still recognise our own groups after the user renames them.
    TOPICS.find((topic) => topic.name === group.madeFor)
  );
}

/** Decides what to change in one window. */
export function planWindow(tabs: SortableTab[], groups: Group[], options: PlanOptions): Plan {
  const plan: Plan = { join: [], create: [], recolour: [] };

  const wanted: Topic[] = [];
  const tabIdsFor = (topic: Topic) => tabs.filter((tab) => tab.topic === topic).map((tab) => tab.id);

  for (const topic of TOPICS) {
    const tabIds = tabIdsFor(topic);
    if (tabIds.length === 0) continue;
    const existing = groups.find((group) => topicOf(group) === topic);
    if (existing) plan.join.push({ groupId: existing.id, tabIds });
    else if (tabIds.length >= options.minTabs) wanted.push(topic);
  }

  // The user's own groups get first claim on the colours they already have.
  const claimed = new Set<Colour>();
  const unsettled: Group[] = [];
  const ownGroupsFirst = [
    ...groups.filter((group) => !topicOf(group)),
    ...groups.filter((group) => topicOf(group)),
  ];
  for (const group of ownGroupsFirst) {
    const reset = options.resetColours && topicOf(group) !== undefined;
    if (reset || claimed.has(group.colour)) unsettled.push(group);
    else claimed.add(group.colour);
  }

  const isFree = (colour: Colour) => !claimed.has(colour);
  const chosen = new Map<Group | Topic, Colour>();
  const claim = (key: Group | Topic, colour: Colour | undefined) => {
    if (!colour) return;
    claimed.add(colour);
    chosen.set(key, colour);
  };

  // Hand out favourite colours before anyone settles for second best.
  const needColour: [Group | Topic, Topic | undefined][] = [
    ...unsettled.map((group): [Group, Topic | undefined] => [group, topicOf(group)]),
    ...wanted.map((topic): [Topic, Topic] => [topic, topic]),
  ];
  for (const [key, topic] of needColour) {
    if (topic && isFree(topic.colours[0])) claim(key, topic.colours[0]);
  }
  for (const [key, topic] of needColour) {
    if (!chosen.has(key)) claim(key, [...(topic?.colours ?? []), ...ALL_COLOURS].find(isFree));
  }

  for (const group of unsettled) {
    const colour = chosen.get(group);
    if (colour && colour !== group.colour) plan.recolour.push({ groupId: group.id, colour });
  }
  for (const topic of wanted) {
    // With all nine colours taken, a new group could not have its own colour.
    const colour = chosen.get(topic);
    if (colour) plan.create.push({ topic, colour, tabIds: tabIdsFor(topic) });
  }
  return plan;
}

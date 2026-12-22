import { groupFor, projectBucket, topicOfGroup, type Bucket, type Group, type OpenTab } from "./assign.ts";
import { ALL_COLOURS, type Colour } from "./topics.ts";

export interface Plan {
  join: { groupId: number; tabIds: number[] }[];
  create: { bucket: Bucket; colour: Colour; tabIds: number[] }[];
  recolour: { groupId: number; colour: Colour }[];
}

export interface PlanOptions {
  /** How many related tabs it takes before a new group is worthwhile. */
  minTabs: number;
  /** Return the extension's groups to their usual colours, even if there is no clash. */
  resetColours: boolean;
}

const KINDS = ["project", "cluster", "topic"];

function usualColours(group: Group): Colour[] | undefined {
  const topic = topicOfGroup(group);
  if (topic) return topic.colours;
  // A cluster keeps the colour it was made with, as its tabs may have changed.
  if (group.madeFor?.startsWith("project:")) return projectBucket({ key: group.madeFor, name: "" }).colours;
  return undefined;
}

/** Turns decisions about tabs into changes to one window's groups. */
export function planWindow(
  tabs: OpenTab[],
  places: Map<number, number | Bucket>,
  groups: Group[],
  options: PlanOptions,
): Plan {
  const plan: Plan = { join: [], create: [], recolour: [] };

  const joining = new Map<number, number[]>();
  const wanted = new Map<string, { bucket: Bucket; tabIds: number[] }>();
  for (const tab of tabs) {
    const place = places.get(tab.id);
    if (place === undefined) continue;
    const groupId = typeof place === "number" ? place : groupFor(place, groups)?.id;
    if (groupId !== undefined) {
      if (groupId !== tab.groupId) joining.set(groupId, [...(joining.get(groupId) ?? []), tab.id]);
    } else if (typeof place !== "number") {
      const entry = wanted.get(place.key) ?? { bucket: place, tabIds: [] };
      entry.tabIds.push(tab.id);
      wanted.set(place.key, entry);
    }
  }
  plan.join = [...joining].map(([groupId, tabIds]) => ({ groupId, tabIds }));

  // Chrome has nine colours, and every group needs its own, so the most
  // specific and then the largest new groups come first.
  const kind = ({ bucket }: { bucket: Bucket }) => KINDS.indexOf(bucket.key.split(":")[0]!);
  const creating = [...wanted.values()]
    .filter(({ tabIds }) => tabIds.length >= options.minTabs)
    .sort((a, b) => kind(a) - kind(b) || b.tabIds.length - a.tabIds.length)
    .slice(0, Math.max(0, ALL_COLOURS.length - groups.length));

  // The user's own groups get first claim on the colours they already have.
  const claimed = new Set<Colour>();
  const unsettled: Group[] = [];
  const isOurs = (group: Group) => usualColours(group) !== undefined;
  for (const group of [...groups.filter((group) => !isOurs(group)), ...groups.filter(isOurs)]) {
    if ((options.resetColours && isOurs(group)) || claimed.has(group.colour)) unsettled.push(group);
    else claimed.add(group.colour);
  }

  const chosen = new Map<Group | Bucket, Colour>();
  const claim = (item: Group | Bucket, colour: Colour | undefined) => {
    if (!colour || claimed.has(colour)) return;
    claimed.add(colour);
    chosen.set(item, colour);
  };

  // Hand out favourite colours before anyone settles for second best. Topics
  // go first, because their colours mean something.
  const needColour = [
    ...unsettled.map((item) => ({ item, colours: usualColours(item) ?? [], isTopic: !!topicOfGroup(item) })),
    ...creating.map(({ bucket }) => ({
      item: bucket,
      colours: bucket.colours,
      isTopic: !bucket.key.startsWith("project:"),
    })),
  ].sort((a, b) => Number(b.isTopic) - Number(a.isTopic));
  for (const { item, colours } of needColour) claim(item, colours[0]);
  for (const { item, colours } of needColour) {
    if (!chosen.has(item)) claim(item, [...colours, ...ALL_COLOURS].find((colour) => !claimed.has(colour)));
  }

  for (const group of unsettled) {
    const colour = chosen.get(group);
    if (colour && colour !== group.colour) plan.recolour.push({ groupId: group.id, colour });
  }
  for (const { bucket, tabIds } of creating) {
    const colour = chosen.get(bucket);
    if (colour) plan.create.push({ bucket, colour, tabIds });
  }
  return plan;
}

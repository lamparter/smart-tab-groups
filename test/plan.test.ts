import assert from "node:assert/strict";
import { test } from "node:test";
import { assign, dwindled, hasOutgrown, mayJoin, type AssignOptions, type Group, type OpenTab } from "../src/assign.ts";
import { planWindow } from "../src/plan.ts";
import { ALL_COLOURS } from "../src/topics.ts";

const HOMEWORK = "https://quizlet.com/";
const NEWS = "https://www.reuters.com/";
const GITHUB = "https://github.com/me/";

const tabs = (...urls: string[]): OpenTab[] => urls.map((url, index) => ({ id: index + 1, url, title: "" }));

function sort(movable: OpenTab[], groups: Group[] = [], options: Partial<AssignOptions> & { resetColours?: boolean } = {}) {
  const all: AssignOptions = { detail: "projects", minTabs: 2, custom: [], known: [], vectors: new Map(), ...options };
  const { places } = assign(movable, movable, groups, all);
  const plan = planWindow(movable, places, groups, { minTabs: all.minTabs, resetColours: options.resetColours ?? false });
  return { ...plan, create: plan.create.map(({ bucket, colour, tabIds }) => [bucket.name, colour, tabIds] as const) };
}
const NOTHING = { join: [], create: [], recolour: [] };

test("each project gets its own group", () => {
  const { create } = sort(tabs(GITHUB + "alpha-app", GITHUB + "beta-app", GITHUB + "alpha-app/issues", "https://beta-app.vercel.app/"));
  assert.deepEqual(create.map(([name, , ids]) => [name, ids]), [["alpha-app", [1, 3]], ["beta-app", [2, 4]]]);
  assert.notEqual(create[0]![1], create[1]![1]);
});

test("a project keeps its colour between sorts", () => {
  const colour = () => sort(tabs(GITHUB + "alpha-app", GITHUB + "alpha-app/issues")).create[0]![1];
  assert.equal(colour(), colour());
});

test("unrelated coding tabs are not lumped into a Coding group", () => {
  const coding = tabs("https://stackoverflow.com/q/1", "https://nodejs.org/");
  assert.deepEqual(sort(coding), NOTHING);
  assert.deepEqual(sort(coding, [], { detail: "topics" }).create, [["Coding", "green", [1, 2]]]);
  const own: Group[] = [{ id: 5, title: "Coding", colour: "green" }];
  assert.deepEqual(sort(coding, own).join, [{ groupId: 5, tabIds: [1, 2] }]);
});

test("a page naming a project joins it, even one seen in the past", () => {
  const movable: OpenTab[] = [
    { id: 1, url: "https://a.example/", title: "Alpha App launch plan" },
    { id: 2, url: "https://b.example/", title: "Logo ideas for alpha-app" },
  ];
  const known = [{ key: "project:alpha-app", name: "Alpha" }];
  assert.deepEqual(sort(movable), NOTHING);
  assert.equal(sort(movable, [], { known: [{ ...known[0]!, name: "alpha-app" }] }).create[0]![0], "alpha-app");
});

test("a renamed project group is still used", () => {
  const groups: Group[] = [{ id: 7, title: "Client work", colour: "blue", madeFor: "project:alpha-app" }];
  assert.deepEqual(sort(tabs(GITHUB + "alpha-app"), groups).join, [{ groupId: 7, tabIds: [1] }]);
  // Next time the browser starts, the new name is remembered.
  const known = [{ key: "project:alpha-app", name: "alpha-app", title: "Client work" }];
  assert.equal(sort(tabs(GITHUB + "alpha-app", GITHUB + "alpha-app"), [], { known }).create[0]![0], "Client work");
});

test("tabs join the custom group they are closest to", () => {
  const all: OpenTab[] = [
    { id: 1, url: "https://a.example/", title: "Banana bread", groupId: 7 },
    { id: 2, url: "https://b.example/", title: "Sourdough starter" },
    { id: 3, url: "https://c.example/", title: "Something else" },
  ];
  const vectors = new Map([["Banana bread", [1, 0]], ["Sourdough starter", [0.8, 0.6]], ["Something else", [-0.6, 0.8]]]);
  const options = { detail: "projects" as const, minTabs: 2, custom: [], known: [], vectors };
  const { places } = assign(all.slice(1), all, [{ id: 7, title: "Baking", colour: "red" }], options);
  assert.deepEqual([...places], [[2, 7]]);
});

test("broad topics still catch what is left", () => {
  assert.deepEqual(sort(tabs(HOMEWORK, HOMEWORK)).create, [["Homework", "blue", [1, 2]]]);
  assert.deepEqual(sort(tabs(HOMEWORK, NEWS)), NOTHING);
});

test("a lone tab joins an existing topic group, whatever its case or alias", () => {
  for (const title of ["Homework", " homework ", "School"]) {
    const plan = sort(tabs(HOMEWORK), [{ id: 7, title, colour: "red" }]);
    assert.deepEqual(plan, { ...NOTHING, join: [{ groupId: 7, tabIds: [1] }] });
  }
});

test("picks another colour when the favourite is taken", () => {
  const plan = sort(tabs(HOMEWORK, HOMEWORK), [{ id: 7, title: "Recipes", colour: "blue" }]);
  assert.deepEqual([plan.create, plan.recolour], [[["Homework", "cyan", [1, 2]]], []]);
});

test("clashing groups are separated, keeping the user's own group as it was", () => {
  const groups: Group[] = [
    { id: 1, title: "Homework", colour: "red", madeFor: "topic:Homework" },
    { id: 2, title: "Recipes", colour: "red" },
  ];
  assert.deepEqual(sort([], groups).recolour, [{ groupId: 1, colour: "blue" }]);
  // Groups we did not make are not ours to recolour, even if they clash.
  const others = groups.map(({ madeFor: _, ...group }) => group);
  assert.deepEqual(sort([], others, { resetColours: true }).recolour, []);
});

test("only an explicit sort resets colours that do not clash", () => {
  const groups: Group[] = [{ id: 1, title: "Homework", colour: "red", madeFor: "topic:Homework" }];
  assert.deepEqual(sort([], groups).recolour, []);
  assert.deepEqual(sort([], groups, { resetColours: true }).recolour, [{ groupId: 1, colour: "blue" }]);
});

test("with too many projects, the biggest get the nine colours", () => {
  const urls = Array.from({ length: 11 }, (_, i) => Array(i === 10 ? 3 : 2).fill(`${GITHUB}project-${i}x`)).flat();
  const { create } = sort(tabs(...urls));
  assert.equal(new Set(create.map(([, colour]) => colour)).size, 9);
  assert.equal(create.length, 9);
  assert.ok(create.some(([name]) => name === "project-10x"));
});

test("no group is created once every colour is taken", () => {
  const groups = ALL_COLOURS.map((colour, id): Group => ({ id, title: `Custom ${id}`, colour }));
  assert.deepEqual(sort(tabs(HOMEWORK, HOMEWORK), groups), NOTHING);
});

test("only our own groups, and those named after a topic or project, may be joined", () => {
  const projects = [{ key: "project:alpha-app", name: "alpha-app", title: "Client work" }, { key: "project:claude", name: "claude" }];
  const may = (title: string, madeFor?: string) => mayJoin({ id: 1, title, colour: "blue", madeFor }, projects);
  assert.deepEqual(["Homework", "alpha-app", "client work"].map((title) => may(title)), [true, true, true]);
  assert.deepEqual(["Claude", "✅ Claude", "⌛ alpha-app", "Recipes", ""].map((title) => may(title)), Array(5).fill(false));
  assert.ok(may("Anything", "cluster:japan"));
});

test("only our own groups are dissolved when one tab is left", () => {
  const groups: Group[] = [
    { id: 1, title: "Japan", colour: "red", madeFor: "cluster:japan" },
    { id: 2, title: "Travel", colour: "cyan", madeFor: "topic:Travel" },
    { id: 3, title: "Claude", colour: "orange" },
  ];
  const open = [{ groupId: 1 }, { groupId: 2 }, { groupId: 2 }, { groupId: 3 }, {}];
  assert.deepEqual(dwindled(groups, open).map(({ id }) => id), [1]);
});

test("a tab leaves its group only when its new page clearly belongs elsewhere", () => {
  const homework: Group = { id: 1, title: "Homework", colour: "blue", madeFor: "topic:Homework" };
  const project: Group = { id: 2, title: "alpha-app", colour: "red", madeFor: "project:alpha-app" };
  const leaves = (group: Group, title: string, url: string) =>
    hasOutgrown({ id: 9, title, url, groupId: group.id }, group, [], new Map());
  assert.ok(leaves(homework, "Google Calendar - Schedule", "https://calendar.google.com/calendar/u/0/r"));
  assert.ok(leaves(homework, "bro said theoretically - YouTube", "https://www.youtube.com/shorts/abc"));
  assert.ok(!leaves(homework, "Biology flashcards", "https://quizlet.com/1"));
  assert.ok(!leaves(homework, "Sign in", "https://accounts.example.com/"));
  assert.ok(leaves(project, "me/beta-app", "https://github.com/me/beta-app"));
  assert.ok(!leaves(project, "Issues", "https://github.com/me/alpha-app/issues"));
  // Nothing to judge an unrelated page by when the model is unavailable.
  assert.ok(!leaves(project, "Some video - YouTube", "https://www.youtube.com/watch?v=1"));
});

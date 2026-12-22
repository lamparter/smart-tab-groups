import assert from "node:assert/strict";
import { test } from "node:test";
import { planWindow, type Group, type SortableTab } from "../src/plan.ts";
import { ALL_COLOURS, TOPICS } from "../src/topics.ts";

const automatic = { minTabs: 2, resetColours: false };

function tab(id: number, topicName: string): SortableTab {
  const topic = TOPICS.find(({ name }) => name === topicName);
  assert.ok(topic);
  return { id, topic };
}

const created = (plan: ReturnType<typeof planWindow>) =>
  plan.create.map(({ topic, colour, tabIds }) => [topic.name, colour, tabIds]);

test("creates a group in the topic's colour", () => {
  const plan = planWindow([tab(1, "Homework"), tab(2, "Homework")], [], automatic);
  assert.deepEqual(created(plan), [["Homework", "blue", [1, 2]]]);
});

test("does not create a group for a lone tab", () => {
  const plan = planWindow([tab(1, "Homework"), tab(2, "News")], [], automatic);
  assert.deepEqual(plan, { join: [], create: [], recolour: [] });
});

test("a lone tab joins an existing group, whatever its case or alias", () => {
  for (const title of ["Homework", " homework ", "School"]) {
    const plan = planWindow([tab(1, "Homework")], [{ id: 7, title, colour: "red" }], automatic);
    assert.deepEqual(plan, { join: [{ groupId: 7, tabIds: [1] }], create: [], recolour: [] });
  }
});

test("a group the user renamed is still used", () => {
  const groups: Group[] = [{ id: 7, title: "Due Friday", colour: "blue", madeFor: "Homework" }];
  const plan = planWindow([tab(1, "Homework"), tab(2, "Homework")], groups, automatic);
  assert.deepEqual(plan.join, [{ groupId: 7, tabIds: [1, 2] }]);
  assert.deepEqual(plan.create, []);
});

test("picks another colour when the favourite is taken", () => {
  const groups: Group[] = [{ id: 7, title: "Recipes", colour: "blue" }];
  const plan = planWindow([tab(1, "Homework"), tab(2, "Homework")], groups, automatic);
  assert.deepEqual(created(plan), [["Homework", "cyan", [1, 2]]]);
  assert.deepEqual(plan.recolour, []);
});

test("fallback colours do not steal another new group's favourite", () => {
  const groups: Group[] = [{ id: 7, title: "Recipes", colour: "blue" }];
  const tabs = ["Homework", "Homework", "Travel", "Travel"].map((name, id) => tab(id, name));
  assert.deepEqual(
    created(planWindow(tabs, groups, automatic)).map(([name, colour]) => [name, colour]),
    [["Homework", "purple"], ["Travel", "cyan"]],
  );
});

test("clashing groups are separated, keeping the user's own group as it was", () => {
  const groups: Group[] = [
    { id: 1, title: "Homework", colour: "red" },
    { id: 2, title: "Recipes", colour: "red" },
  ];
  assert.deepEqual(planWindow([], groups, automatic).recolour, [{ groupId: 1, colour: "blue" }]);
});

test("only an explicit sort resets colours that do not clash", () => {
  const groups: Group[] = [{ id: 1, title: "Homework", colour: "red" }];
  assert.deepEqual(planWindow([], groups, automatic).recolour, []);
  assert.deepEqual(planWindow([], groups, { minTabs: 2, resetColours: true }).recolour, [
    { groupId: 1, colour: "blue" },
  ]);
});

test("all nine topics get nine different colours", () => {
  const tabs = TOPICS.map((topic, id) => ({ id, topic }));
  const plan = planWindow(tabs, [], { minTabs: 1, resetColours: false });
  assert.equal(new Set(plan.create.map(({ colour }) => colour)).size, 9);
});

test("no group is created once every colour is taken", () => {
  const groups = ALL_COLOURS.map((colour, id): Group => ({ id, title: `Custom ${id}`, colour }));
  const plan = planWindow([tab(1, "Homework"), tab(2, "Homework")], groups, automatic);
  assert.deepEqual(plan, { join: [], create: [], recolour: [] });
});

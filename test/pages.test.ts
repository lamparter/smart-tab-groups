import assert from "node:assert/strict";
import { test } from "node:test";
import {
  identifyLocalServer, identifyProject, matchesCustomProject, mentions, parseCustomProjects, subjectOf,
} from "../src/pages.ts";

const projects: [url: string, name: string | null][] = [
  ["https://github.com/lamparter/smart-tab-groups/issues/4", "smart-tab-groups"],
  ["https://gitlab.com/me/Weather-Station", "Weather-Station"],
  ["https://github.com/settings/profile", null],
  ["https://github.com/lamparter", null],
  ["https://vercel.com/my-team/recipe-box/deployments", "recipe-box"],
  ["https://vercel.com/docs/functions", null],
  ["https://recipe-box.vercel.app/", "recipe-box"],
  ["https://recipe-box-git-main-my-team.vercel.app/", "recipe-box"],
  ["https://recipe-box-a1b2c3d4e-my-team.vercel.app/", "recipe-box"],
  ["https://deploy-preview-12--recipe-box.netlify.app/", "recipe-box"],
  ["https://f00ba7.recipe-box.pages.dev/", "recipe-box"],
  ["https://me.github.io/recipe-box/", "recipe-box"],
  ["https://www.figma.com/design/AbC123/Recipe-Box?node-id=1", "Recipe-Box"],
  ["https://trello.com/b/x1/recipe-box", "recipe-box"],
  ["https://acme.atlassian.net/browse/SHOP-123", "SHOP"],
  ["https://www.bbc.co.uk/news", null],
  ["chrome://settings/", null],
];
for (const [url, name] of projects) {
  test(`${url} -> ${name}`, () => assert.equal(identifyProject({ url })?.name ?? null, name));
}

test("the same project has one key across sites", () => {
  const key = (url: string) => identifyProject({ url })?.key;
  assert.equal(key("https://github.com/me/RecipeBox"), key("https://recipe-box.vercel.app/"));
});

test("local servers are told apart by port", () => {
  assert.equal(identifyLocalServer({ url: "http://localhost:3000/a" })?.name, "localhost:3000");
  assert.equal(identifyLocalServer({ url: "https://example.com/" }), null);
});

const subjects: [title: string, url: string, subject: string][] = [
  ["Macbeth essay - Google Docs", "https://docs.google.com/document/d/1", "Macbeth essay"],
  ["Photosynthesis - Wikipedia", "https://en.wikipedia.org/wiki/Photosynthesis", "Photosynthesis"],
  ["(3) How to lube switches - YouTube", "https://www.youtube.com/watch?v=1", "How to lube switches"],
  ["x - Google Search", "https://www.google.com/search?q=chrome+tab+groups", "chrome tab groups"],
  ["css - Centre a div - Stack Overflow", "https://stackoverflow.com/q/1", "css - Centre a div"],
  ["YouTube", "https://www.youtube.com/", "YouTube"],
  ["Deployments - Vercel", "https://vercel.com/me/recipe-box/deployments", "recipe-box - Deployments"],
  ["Issues · me/recipe-box", "https://github.com/me/recipe-box/issues", "Issues - me/recipe-box"],
];
for (const [title, url, subject] of subjects) {
  test(`subject of "${title}"`, () => assert.equal(subjectOf({ title, url }), subject));
}

test("mentions need a distinctive name", () => {
  const named = (name: string, title: string) => mentions({ title, url: "https://a.example/" }, { key: "", name });
  assert.ok(named("smart-tab-groups", "Fix Smart Tab Groups build"));
  assert.ok(named("smart-tab-groups", "SmartTabGroups crash"));
  assert.ok(!named("api", "The API reference"));
  assert.ok(!named("portfolio", "Investment portfolio advice"));
  assert.ok(!named("zephyr", "Zephyrus laptops"));
});

test("custom projects are read from plain lines", () => {
  const [garden, site] = parseCustomProjects("Garden plan: raised beds, rhs.org.uk\n\n  Site: localhost:4000, https://www.example.com/blog/");
  assert.deepEqual(garden, {
    key: "project:garden-plan", name: "Garden plan", sites: ["rhs.org.uk"], phrases: ["garden plan", "raised beds"],
  });
  assert.deepEqual(site?.sites, ["localhost:4000", "example.com/blog"]);
  assert.ok(matchesCustomProject({ url: "https://a.example/", title: "Building Raised Beds" }, garden!));
  assert.ok(matchesCustomProject({ url: "http://localhost:4000/x" }, site!));
  assert.ok(!matchesCustomProject({ url: "http://localhost:3000/x" }, site!));
});

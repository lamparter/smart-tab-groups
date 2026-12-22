import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, matchesSite } from "../src/classify.ts";
import { ALL_COLOURS, TOPICS } from "../src/topics.ts";

const cases: [title: string, url: string, topic: string | null][] = [
  ["Classwork for Year 11 Maths", "https://classroom.google.com/c/abc", "Homework"],
  ["homework help - Google Search", "https://www.google.com/search?q=homework+help", "Homework"],
  ["Macbeth essay - Google Docs", "https://docs.google.com/document/d/1/edit", "Homework"],
  ["Photosynthesis - Wikipedia", "https://en.wikipedia.org/wiki/Photosynthesis", "Homework"],
  ["Quadratic equations explained - YouTube", "https://www.youtube.com/watch?v=1", "Homework"],
  ["KS3 Biology - BBC Bitesize", "https://www.bbc.co.uk/bitesize/subjects/z4882hv", "Homework"],
  ["Funny cats compilation - YouTube", "https://www.youtube.com/watch?v=2", "Entertainment"],
  ["Minecraft survival gameplay - YouTube", "https://www.youtube.com/watch?v=3", "Gaming"],
  ["python list comprehension - Google Search", "https://www.google.com/search?q=python", "Coding"],
  ["My app", "http://localhost:3000/", "Coding"],
  ["Your order history", "https://www.amazon.co.uk/orders", "Shopping"],
  ["UK | BBC News", "https://www.bbc.co.uk/news/uk", "News"],
  ["Home / X", "https://x.com/home", "Social"],
  ["Cheap flights to Rome", "https://www.example.com/rome", "Travel"],
  ["Inbox (3) - Gmail", "https://mail.google.com/mail/u/0/", "Work"],
  // Unclear pages are left alone.
  ["Google", "https://www.google.com/", null],
  ["A history of bread", "https://www.example.com/bread", null],
  ["Banana bread recipe", "https://www.example.com/recipe", null],
  ["Homework", "chrome://settings/", null],
  ["Homework", "chrome-extension://abc/page.html", null],
];

for (const [title, url, topic] of cases) {
  test(`${title} (${new URL(url).hostname}) -> ${topic ?? "ungrouped"}`, () => {
    assert.equal(classify({ title, url })?.name ?? null, topic);
  });
}

test("copes with a missing title or address", () => {
  assert.equal(classify({}), null);
  assert.equal(classify({ url: "not a url" }), null);
  assert.equal(classify({ url: "https://github.com/" })?.name, "Coding");
});

test("site rules do not match lookalike hosts or paths", () => {
  const matches = (url: string, rule: string) => matchesSite(new URL(url), rule);
  assert.ok(matches("https://smile.amazon.com.au/", "amazon.*"));
  assert.ok(!matches("https://amazon.evil.example/", "amazon.*"));
  assert.ok(!matches("https://netflix.com/", "x.com"));
  assert.ok(!matches("https://bbc.co.uk/newsround", "bbc.co.uk/news"));
});

test("each topic has its own favourite colour", () => {
  assert.equal(new Set(TOPICS.map((topic) => topic.colours[0])).size, TOPICS.length);
  assert.equal(new Set(ALL_COLOURS).size, 9);
});

// Sorts realistic tabs with the real model. Skipped until `npm run fetch-model`.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as ort from "onnxruntime-web/wasm";
import { assign, couldBelong, hasOutgrown, isMisplaced, type Group, type OpenTab } from "../src/assign.ts";
import { Embedder } from "../src/embedder.ts";
import { subjectOf } from "../src/pages.ts";

const MODEL = "models/all-MiniLM-L6-v2";

/** Expected group -> its tabs. "" means the tab should be left alone. */
const WINDOW: Record<string, [title: string, url: string][]> = {
  "smart-tab-groups": [
    ["lamparter/smart-tab-groups: A Chrome extension that sorts open tabs into groups", "https://github.com/lamparter/smart-tab-groups"],
    ["Issues · lamparter/smart-tab-groups", "https://github.com/lamparter/smart-tab-groups/issues"],
    ["chrome.tabGroups | API | Chrome for Developers", "https://developer.chrome.com/docs/extensions/reference/api/tabGroups"],
    ["chrome.offscreen | API | Chrome for Developers", "https://developer.chrome.com/docs/extensions/reference/api/offscreen"],
    ["javascript - How to group tabs in a Chrome extension - Stack Overflow", "https://stackoverflow.com/questions/1"],
  ],
  "weather-station": [
    ["lamparter/weather-station: Raspberry Pi weather station", "https://github.com/lamparter/weather-station"],
    ["Pull requests · lamparter/weather-station", "https://github.com/lamparter/weather-station/pulls"],
    ["Issues", "https://gitlab.com/lamparter/weather-station/issues"],
    ["Grafana dashboard for temperature and humidity data", "https://grafana.com/dashboards/1"],
    ["Raspberry Pi temperature sensor wiring guide", "https://pimylifeup.com/sensor"],
  ],
  Macbeth: [
    ["Macbeth essay - Google Docs", "https://docs.google.com/document/d/1"],
    ["Lady Macbeth character analysis - LitCharts", "https://www.litcharts.com/lit/macbeth/characters"],
    ["Ambition in Macbeth: key quotes", "https://www.sparknotes.com/macbeth"],
    ["Macbeth Act 1 Scene 7 summary - YouTube", "https://www.youtube.com/watch?v=1"],
  ],
  Tokyo: [
    ["Flights London to Tokyo", "https://www.skyscanner.net/tokyo"],
    ["Cheap hotels in Tokyo", "https://www.booking.com/tokyo"],
    ["Tokyo 7 day itinerary", "https://www.lonelyplanet.com/tokyo"],
    ["Things to do in Tokyo", "https://www.tripadvisor.co.uk/tokyo"],
  ],
  "": [
    ["Another oddity", "https://www.example.com/oddity"],
    ["Banana bread recipe", "https://www.example.com/bread"],
    ["How to centre a div - Stack Overflow", "https://stackoverflow.com/questions/2"],
    ["Inbox (3) - Gmail", "https://mail.google.com/mail/u/0/"],
    ["Funny cats compilation - YouTube", "https://www.youtube.com/watch?v=2"],
    ["UK heatwave breaks records - BBC News", "https://www.bbc.co.uk/news/uk-1"],
  ],
};

let loading: Promise<Embedder> | undefined;
const getEmbedder = () => (loading ??= loadEmbedder());

async function loadEmbedder() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await readFile(fileURLToPath(import.meta.resolve("onnxruntime-web/ort-wasm-simd-threaded.wasm")));
  const json = async (name: string) => JSON.parse(await readFile(`${MODEL}/${name}`, "utf8")) as object;
  return Embedder.load({
    model: await readFile(`${MODEL}/onnx/model_quantized.onnx`),
    tokenizer: await json("tokenizer.json"),
    tokenizerConfig: await json("tokenizer_config.json"),
  });
}

test("sorts a realistic window", { skip: !existsSync(MODEL) && "model not downloaded" }, async (context) => {
  const embedder = await getEmbedder();
  const tabs = Object.entries(WINDOW).flatMap(([group, pages]) => pages.map(([title, url]) => ({ group, title, url })));
  const open: OpenTab[] = tabs.map(({ title, url }, id) => ({ id, title, url }));
  const subjects = open.map(subjectOf);
  const started = performance.now();
  const vectors = await embedder.embed(subjects);
  context.diagnostic(`${((performance.now() - started) / subjects.length).toFixed(1)} ms per tab`);

  const { places } = assign(open, open, [], {
    detail: "projects", minTabs: 2, custom: [], known: [],
    vectors: new Map(subjects.map((subject, index) => [subject, vectors[index]!])),
  });
  const sizes = new Map<unknown, number>();
  for (const place of places.values()) sizes.set(place, (sizes.get(place) ?? 0) + 1);

  const actual = tabs.map(({ title }, id) => {
    const place = places.get(id);
    return `${title} -> ${typeof place === "object" && sizes.get(place)! >= 2 ? place.name : ""}`;
  });
  const expected = tabs.map(({ title, group }) => `${title} -> ${group}`);
  assert.deepEqual(actual, expected);
});

test("keeps a trip apart from the only project open", { skip: !existsSync(MODEL) && "model not downloaded" }, async () => {
  const group: Group = { id: 9, title: "smart-tab-groups", colour: "red", madeFor: "project:smart-tab-groups" };
  const page = (id: number, title: string, url: string, groupId?: number): OpenTab => ({ id, title, url, groupId });
  const project = [
    page(1, "lamparter/smart-tab-groups", "https://github.com/lamparter/smart-tab-groups", 9),
    page(2, "smart-tab-groups · Projects | Hackatime", "https://hackatime.hackclub.com/projects/smart-tab-groups", 9),
  ];
  const trip = [
    page(3, "Direct flights to Japan | Book now | Virgin Atlantic", "https://www.virginatlantic.com/japan"),
    page(4, "Japan Airlines (JAL) - Flight tickets, Reservations", "https://www.jal.co.jp/uk/en/"),
    page(5, "What to do in japan january 2027 - Google Search", "https://www.google.com/search?q=What+to+do+in+japan+january+2027"),
  ];
  const subjects = [group.title, ...[...project, ...trip].map(subjectOf)];
  const embedded = await (await getEmbedder()).embed(subjects);
  const vectors = new Map(subjects.map((subject, index) => [subject, embedded[index]!]));
  const options = { detail: "projects" as const, minTabs: 2, custom: [], known: [], vectors };
  const names = (movable: OpenTab[], groups: Group[], all = [...project, ...movable]) =>
    [...assign(movable, all, groups, options).places.values()].map((place) => (typeof place === "number" ? place : place.name));

  // Gemini Nano's suggestion to put them in the project is refused.
  for (const tab of trip) assert.equal(couldBelong(tab, group, [...project, ...trip], vectors), false, tab.title);
  assert.deepEqual(names(trip, [group]), ["Japan", "Japan", "Japan"]);

  // A broad group becomes specific when a third related page opens.
  const travel: Group = { id: 8, title: "Travel", colour: "cyan", madeFor: "topic:Travel" };
  const opened = trip.map((tab, index) => (index < 2 ? { ...tab, groupId: 8 } : tab));
  assert.deepEqual(names(opened, [group, travel]), ["Japan", "Japan", "Japan"]);
  // If the first two were put there by the user, the third joins them instead.
  assert.deepEqual(names([trip[2]!], [group, travel], [...project, ...opened]), [8]);

  // Tabs already in the wrong group are recognised, and the right ones are not.
  const wrong = trip.slice(0, 2).map((tab) => ({ ...tab, groupId: 9 }));
  const all = [...project, ...wrong, trip[2]!];
  assert.deepEqual(all.filter((tab) => isMisplaced(tab, [group], all, vectors)), wrong);
  // They do not drag a third page in after them.
  assert.deepEqual(names([trip[2]!], [group], all), []);
});

test("looking again takes out only tabs that clearly do not belong", { skip: !existsSync(MODEL) && "model not downloaded" }, async () => {
  /** Pages marked with a cross should be taken out. */
  const windows: [Group, [title: string, url: string][]][] = [
    [{ id: 1, title: "Homework", colour: "blue", madeFor: "topic:Homework" }, [
      ["Sparx Maths", "https://maths.sparx-learning.com/student"],
      ["Satchel One", "https://www.satchelone.com/todos"],
      ["what is the pythagoras theorem - Google Search", "https://www.google.com/search?q=what+is+the+pythagoras+theorem"],
      ["gcse aqa combined science past papers - Google Search", "https://www.google.com/search?q=gcse+aqa+combined+science+past+papers"],
      ["History notes - Google Docs", "https://docs.google.com/document/d/1"],
      ["English essay plan - Google Docs", "https://docs.google.com/document/d/2"],
      ["WW2 causes - Google Docs", "https://docs.google.com/document/d/3"],
      ["Cells and organelles - Google Slides", "https://docs.google.com/presentation/d/4"],
      ["Physics equations - Notion", "https://www.notion.so/5"],
      ["Sign in", "https://accounts.example.com/"],
      ["✗ My Drive - Google Drive", "https://drive.google.com/drive/my-drive"],
      ["✗ Inbox (3) - Gmail", "https://mail.google.com/mail/u/0/"],
      ["✗ general - Slack", "https://app.slack.com/client/1"],
      ["✗ Google Calendar - Schedule starting Tuesday 22 December 2026", "https://calendar.google.com/calendar/u/0/r"],
      ['✗ bro said "theoretically" (pt 1) - YouTube', "https://www.youtube.com/shorts/abc"],
      ["✗ me/alpha-app", "https://github.com/me/alpha-app"],
    ]],
    [{ id: 2, title: "Japan 2027", colour: "cyan", madeFor: "cluster:japan" }, [
      ["Direct flights to Japan | Book now | Virgin Atlantic", "https://www.virginatlantic.com/japan"],
      ["Japan Airlines (JAL) - Flight tickets, Reservations", "https://www.jal.co.jp/uk/en/"],
      ["Cheap hotels in Tokyo", "https://www.booking.com/tokyo"],
      ["What to do in japan january 2027 - Google Search", "https://www.google.com/search?q=What+to+do+in+japan+january+2027"],
      ["✗ Netflix", "https://www.netflix.com/browse"],
      ["✗ Fortnite gameplay highlights - YouTube", "https://www.youtube.com/watch?v=1"],
    ]],
    [{ id: 3, title: "weather-station", colour: "red", madeFor: "project:weather-station" }, [
      ["lamparter/weather-station: Raspberry Pi weather station", "https://github.com/lamparter/weather-station"],
      ["Raspberry Pi temperature sensor wiring guide", "https://pimylifeup.com/sensor"],
      ["Grafana dashboard for temperature and humidity data", "https://grafana.com/dashboards/1"],
      ["✗ lamparter/smart-tab-groups", "https://github.com/lamparter/smart-tab-groups"],
      ["✗ Netflix", "https://www.netflix.com/browse"],
    ]],
  ];
  for (const [group, pages] of windows) {
    const tabs = pages.map(([title, url], id): OpenTab => ({ id, title: title.replace("✗ ", ""), url, groupId: group.id }));
    const texts = [group.title, ...tabs.map(subjectOf)];
    const embedded = await (await getEmbedder()).embed(texts);
    const vectors = new Map(texts.map((text, index) => [text, embedded[index]!]));
    assert.deepEqual(
      tabs.filter((tab) => hasOutgrown(tab, group, tabs, vectors)).map(({ title }) => title),
      pages.filter(([title]) => title.startsWith("✗ ")).map(([title]) => title.slice(2)),
    );
  }
});

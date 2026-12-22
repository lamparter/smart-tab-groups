// Sorts realistic tabs with the real model. Skipped until `npm run fetch-model`.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as ort from "onnxruntime-web/wasm";
import { assign, type OpenTab } from "../src/assign.ts";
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
  const embedder = await loadEmbedder();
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

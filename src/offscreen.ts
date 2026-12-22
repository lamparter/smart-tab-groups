import * as ort from "onnxruntime-web/wasm";
import { Embedder } from "./embedder.ts";
import type { AiRequest, AiResponse } from "./messages.ts";
import { isPluggedIn, nameGroup, placeTabs } from "./nano.ts";

const MODEL = "models/all-MiniLM-L6-v2";
const MAX_THREADS = 4;
/** Give the model's memory back when it has not been needed for a while. */
const IDLE_MS = 5 * 60_000;

// Threads need the isolation that the manifest's cross-origin policies turn on.
const isSafeMode = new URLSearchParams(location.search).get("threads") === "1";
ort.env.wasm.numThreads =
  crossOriginIsolated && !isSafeMode ? Math.min(MAX_THREADS, Math.ceil(navigator.hardwareConcurrency / 2)) : 1;
ort.env.wasm.wasmPaths = {
  wasm: chrome.runtime.getURL("ort-wasm-simd-threaded.wasm"),
  mjs: chrome.runtime.getURL("ort-wasm-simd-threaded.mjs"),
};

async function read(file: string): Promise<Response> {
  return fetch(chrome.runtime.getURL(`${MODEL}/${file}`));
}

let embedder: Promise<Embedder> | undefined;
function loadEmbedder(): Promise<Embedder> {
  embedder ??= Promise.all([
    read("onnx/model_quantized.onnx").then((response) => response.arrayBuffer()),
    read("tokenizer.json").then((response) => response.json() as Promise<object>),
    read("tokenizer_config.json").then((response) => response.json() as Promise<object>),
  ]).then(([model, tokenizer, tokenizerConfig]) =>
    Embedder.load({ model: new Uint8Array(model), tokenizer, tokenizerConfig }),
  );
  return embedder;
}

async function run(request: AiRequest): Promise<unknown> {
  switch (request.type) {
    case "embed":
      return (await loadEmbedder()).embed(request.texts);
    case "place":
      return placeTabs(request.groups, request.tabs);
    case "name":
      return nameGroup(request.titles);
    case "power":
      return isPluggedIn();
  }
}

let active = 0;
let idle: ReturnType<typeof setTimeout> | undefined;

chrome.runtime.onMessage.addListener(
  (request: AiRequest, _sender, respond: (response: AiResponse<unknown>) => void) => {
    if (!["embed", "place", "name", "power"].includes(request.type)) return;
    clearTimeout(idle);
    active++;
    run(request)
      .then(
        (result) => respond({ result }),
        (error: unknown) => respond({ error: String(error) }),
      )
      .finally(() => {
        if (--active === 0) idle = setTimeout(() => window.close(), IDLE_MS);
      });
    return true; // Keep the channel open for the asynchronous response.
  },
);

// Downloads the bundled language model (about 24 MB, Apache-2.0) into models/.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const SOURCE =
  "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9";
const FOLDER = "models/all-MiniLM-L6-v2";

const FILES = {
  "tokenizer.json": "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
  "tokenizer_config.json": "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3",
  "onnx/model_quantized.onnx": "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
};

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

await Promise.all(
  Object.entries(FILES).map(async ([name, expected]) => {
    const path = join(FOLDER, name);
    const existing = await readFile(path).catch(() => null);
    if (existing && sha256(existing) === expected) return;

    console.log(`Downloading ${name}`);
    const response = await fetch(`${SOURCE}/${name}`);
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (sha256(data) !== expected) throw new Error(`${name} does not match its checksum`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }),
);
console.log("The model is ready.");

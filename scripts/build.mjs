import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const options = {
  entryPoints: ["src/background.ts", "src/offscreen.ts", "src/popup.ts"],
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "chrome123",
  minifySyntax: true,
  logLevel: "info",
};

await rm("dist", { recursive: true, force: true });
await mkdir("dist");
await Promise.all([
  cp("public", "dist", { recursive: true }),
  cp("models", "dist/models", { recursive: true }),
  ...["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"].map((file) =>
    cp(fileURLToPath(new URL(file, import.meta.resolve("onnxruntime-web/wasm"))), `dist/${file}`),
  ),
]);

if (process.argv.includes("--watch")) {
  // Only TypeScript is watched; restart after changing anything in public/.
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}

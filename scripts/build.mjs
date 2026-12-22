import { cp, rm } from "node:fs/promises";
import * as esbuild from "esbuild";

const options = {
  entryPoints: ["src/background.ts", "src/popup.ts"],
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "chrome123",
  logLevel: "info",
};

await rm("dist", { recursive: true, force: true });
await cp("public", "dist", { recursive: true });

if (process.argv.includes("--watch")) {
  // Only TypeScript is watched; restart after changing anything in public/.
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}

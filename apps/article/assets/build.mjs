import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import * as esbuild from "esbuild";

const outDir = resolve(import.meta.dirname, "../priv/static/assets");
mkdirSync(outDir, { recursive: true });

// 1. Standalone ESM bundle of @beam-js/runtime so browser native Blob import()
//    resolves `import { ... } from "http://.../assets/beam-js-runtime.js"` with zero importmap.
await esbuild.build({
  entryPoints: [resolve(import.meta.dirname, "../../../packages/runtime/dist/index.js")],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  outfile: resolve(outDir, "beam-js-runtime.js")
});

// 2. Main browser bootstrap connecting Phoenix Socket + BeamJS Hook
await esbuild.build({
  entryPoints: [resolve(import.meta.dirname, "src/main.ts")],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  outfile: resolve(outDir, "main.js")
});

console.log("Built apps/article/priv/static/assets/{main.js,beam-js-runtime.js}");

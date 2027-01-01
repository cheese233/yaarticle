import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as esbuild from "esbuild";

const assetsDir = import.meta.dirname;
const outDir = resolve(assetsDir, "../priv/static/assets");
mkdirSync(outDir, { recursive: true });

// 1. Standalone ESM bundle of @beam-js/runtime for browser native Blob import()
await esbuild.build({
  entryPoints: [resolve(assetsDir, "../../../packages/runtime/dist/index.js")],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  outfile: resolve(outDir, "beam-js-runtime.js")
});

// 2. Minimal LiveView + BeamJSIsland + UnoCSS Runtime bootstrap
await esbuild.build({
  entryPoints: [resolve(assetsDir, "src/main.ts")],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  outfile: resolve(outDir, "main.js")
});

// 3. Build-time UnoCSS scanning all Elixir .ex/.heex files + Tokamak/M3 tokens.css
const unoOutPath = resolve(outDir, "uno.generated.css");
execFileSync(
  "pnpm",
  [
    "exec",
    "unocss",
    "../lib/**/*.{ex,heex}",
    "-c",
    "uno.config.ts",
    "-o",
    unoOutPath
  ],
  { cwd: assetsDir, shell: true, stdio: "inherit" }
);

const tokensCss = readFileSync(resolve(assetsDir, "src/tokens.css"), "utf8");
const unoCss = readFileSync(unoOutPath, "utf8");
writeFileSync(resolve(outDir, "app.css"), `${tokensCss}\n\n${unoCss}`, "utf8");

console.log("Built apps/article/priv/static/assets/{main.js,beam-js-runtime.js,app.css}");

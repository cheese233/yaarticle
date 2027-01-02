import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  watch,
  writeFileSync
} from "node:fs";
import { extname, join, resolve } from "node:path";
import * as esbuild from "esbuild";
import { createGenerator } from "unocss";

const args = new Set(process.argv.slice(2));
const isWatch = args.has("--watch");
const isMinify = args.has("--minify") || !isWatch;

const assetsDir = import.meta.dirname;
const repoRoot = resolve(assetsDir, "../../..");
const packagesDir = resolve(repoRoot, "packages");
const elixirLibDir = resolve(assetsDir, "../lib");
const outDir = resolve(assetsDir, "../priv/static/assets");
const tokensPath = resolve(assetsDir, "src/tokens.css");

mkdirSync(outDir, { recursive: true });

async function loadUnoConfig() {
  try {
    const mod = await import(`./uno.shared.ts?t=${Date.now()}`);
    return mod.sharedUnoConfig;
  } catch {
    const result = await esbuild.build({
      entryPoints: [resolve(assetsDir, "uno.shared.ts")],
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
      packages: "external"
    });
    const code = result.outputFiles[0].text;
    const mod = await import(
      `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
    );
    return mod.sharedUnoConfig;
  }
}

function collectSourceFiles(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectSourceFiles(full, exts, out);
    } else if (exts.has(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

let unoGeneratorPromise = null;

async function getUnoGenerator(reload = false) {
  if (!unoGeneratorPromise || reload) {
    unoGeneratorPromise = loadUnoConfig().then((cfg) => createGenerator(cfg));
  }
  return unoGeneratorPromise;
}

async function buildCss(reloadConfig = false) {
  const start = performance.now();
  const uno = await getUnoGenerator(reloadConfig);
  const files = collectSourceFiles(elixirLibDir, new Set([".ex", ".heex"]));
  const source = files.map((f) => readFileSync(f, "utf8")).join("\n");
  const { css: unoCss } = await uno.generate(source);
  const tokensCss = readFileSync(tokensPath, "utf8");
  let combined = `${tokensCss}\n\n${unoCss}`;

  if (isMinify) {
    const transformed = await esbuild.transform(combined, {
      loader: "css",
      minify: true
    });
    combined = transformed.code;
  }

  writeFileSync(resolve(outDir, "app.css"), combined, "utf8");
  const ms = Math.round(performance.now() - start);
  console.log(`[assets] built app.css (${ms}ms)`);
}

const commonEsbuildOptions = {
  bundle: true,
  minify: isMinify,
  sourcemap: isWatch ? "inline" : false,
  format: "esm",
  platform: "browser",
  logLevel: "info",
  alias: {
    "@beam-js/runtime": resolve(packagesDir, "runtime/src/index.ts"),
    "@beam-js/phoenix": resolve(packagesDir, "phoenix/src/index.ts")
  }
};

const runtimeOptions = {
  ...commonEsbuildOptions,
  entryPoints: [resolve(packagesDir, "runtime/src/index.ts")],
  outfile: resolve(outDir, "beam-js-runtime.js")
};

const mainOptions = {
  ...commonEsbuildOptions,
  entryPoints: [resolve(assetsDir, "src/main.ts")],
  outfile: resolve(outDir, "main.js")
};

if (isWatch) {
  const [runtimeCtx, mainCtx] = await Promise.all([
    esbuild.context(runtimeOptions),
    esbuild.context(mainOptions)
  ]);

  await Promise.all([runtimeCtx.watch(), mainCtx.watch(), buildCss()]);
  console.log("[assets] watching JS/TS, Elixir templates, and CSS...");

  let cssTimer = null;
  let reloadUnoConfig = false;

  const scheduleCssRebuild = (reload = false) => {
    if (reload) reloadUnoConfig = true;
    clearTimeout(cssTimer);
    cssTimer = setTimeout(async () => {
      const shouldReload = reloadUnoConfig;
      reloadUnoConfig = false;
      try {
        await buildCss(shouldReload);
      } catch (err) {
        console.error("[assets] CSS build failed:", err);
      }
    }, 80);
  };

  const watchers = [
    watch(elixirLibDir, { recursive: true }, (_event, filename) => {
      if (filename && (filename.endsWith(".ex") || filename.endsWith(".heex"))) {
        scheduleCssRebuild(false);
      }
    }),
    watch(tokensPath, () => scheduleCssRebuild(false)),
    watch(resolve(assetsDir, "uno.shared.ts"), () => scheduleCssRebuild(true))
  ];

  const shutdown = async () => {
    clearTimeout(cssTimer);
    for (const w of watchers) w.close();
    await Promise.allSettled([runtimeCtx.dispose(), mainCtx.dispose()]);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  if (!process.stdin.isTTY) {
    process.stdin.resume();
    process.stdin.on("end", shutdown);
  }
} else {
  await Promise.all([
    esbuild.build(runtimeOptions),
    esbuild.build(mainOptions),
    buildCss()
  ]);
  console.log(
    "[assets] built apps/article/priv/static/assets/{main.js,beam-js-runtime.js,app.css}"
  );
}

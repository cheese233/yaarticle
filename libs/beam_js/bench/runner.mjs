import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { buildAstWithEsbuild } from "../../../packages/bundler/dist/index.js";

const [, , manifestPath] = process.argv;
if (!manifestPath) {
  console.error("Usage: node --expose-gc runner.mjs <manifest.json>");
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const repoRoot = manifest.repoRoot;
const assetsDir = resolve(repoRoot, "assets");
const runtimeDistUrl = manifest.runtimeDistUrl;
const Runtime = await import(runtimeDistUrl);

function decodeBeamResult(term) {
  if (term && typeof term === "object" && term.tag === "binary") {
    return new TextDecoder("utf-8").decode(term.bytes);
  }
  return Runtime.formatTerm(term);
}

async function bundleStats(astJson, { external = [] } = {}) {
  const t0 = performance.now();
  const unmin = await buildAstWithEsbuild(astJson, {
    bundle: true,
    minify: false,
    format: "esm",
    platform: "node",
    resolveDir: assetsDir,
    external
  });
  const unminMs = performance.now() - t0;

  const t1 = performance.now();
  const min = await buildAstWithEsbuild(astJson, {
    bundle: true,
    minify: true,
    format: "esm",
    platform: "node",
    resolveDir: assetsDir,
    external
  });
  const minMs = performance.now() - t1;

  const unminBytes = Buffer.byteLength(unmin, "utf8");
  const minBytes = Buffer.byteLength(min, "utf8");
  const gzipBytes = gzipSync(Buffer.from(min, "utf8")).length;

  return { unmin, min, unminMs, minMs, unminBytes, minBytes, gzipBytes };
}

async function importCode(code) {
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`;
  return import(dataUrl);
}

// ---- 1. Core Real-World Hex & BEAM Workloads ----

const workloadResults = [];

for (const w of manifest.workloads) {
  const astJson = readFileSync(w.astPath, "utf8");
  const bundle = await bundleStats(astJson);

  // Import bundled standalone module (which bundles tree-shaken @beam-vm/runtime)
  const mod = await importCode(bundle.min);

  // Verify 100% exact parity against native OTP 29 BEAM
  let resultStr = null;
  let parity = false;
  let error = null;

  try {
    // Reuse a single VM instance with modules registered once (matches BEAM loaded modules)
    const vm = Runtime.createVM();
    mod.registerAll(vm);

    const firstRes = await vm.run(w.entryMod, w.entryFun, []);
    resultStr = decodeBeamResult(firstRes);
    parity = resultStr === w.expectedOutput;

    if (w.runBench !== false) {
      // Warmup for V8 TurboFan JIT
      for (let i = 0; i < w.warmup; i++) {
        await vm.run(w.entryMod, w.entryFun, []);
      }

      if (typeof global.gc === "function") global.gc();
      const heapBefore = process.memoryUsage().heapUsed;
      let peakHeap = heapBefore;

      const tStart = performance.now();
      for (let i = 0; i < w.iterations; i++) {
        await vm.run(w.entryMod, w.entryFun, []);
        if ((i & 15) === 15) {
          const cur = process.memoryUsage().heapUsed;
          if (cur > peakHeap) peakHeap = cur;
        }
      }
      const elapsedMs = performance.now() - tStart;
      const heapAfter = process.memoryUsage().heapUsed;
      if (heapAfter > peakHeap) peakHeap = heapAfter;
      const grossHeapDeltaBytes = heapAfter - heapBefore;

      if (typeof global.gc === "function") global.gc();
      const heapAfterGc = process.memoryUsage().heapUsed;
      const retainedHeapDeltaBytes = heapAfterGc - heapBefore;

      const opsPerSec = (w.iterations / elapsedMs) * 1000;
      const meanUs = (elapsedMs * 1000) / w.iterations;

      workloadResults.push({
        id: w.id,
        name: w.name,
        ok: true,
        parity,
        sampleMismatch: parity
          ? null
          : {
              expected: w.expectedOutput.slice(0, 120),
              actual: resultStr.slice(0, 120)
            },
        esbuildUnminMs: +bundle.unminMs.toFixed(2),
        esbuildMinMs: +bundle.minMs.toFixed(2),
        unminBytes: bundle.unminBytes,
        minBytes: bundle.minBytes,
        gzipBytes: bundle.gzipBytes,
        warmup: w.warmup,
        iterations: w.iterations,
        elapsedMs: +elapsedMs.toFixed(2),
        opsPerSec: +opsPerSec.toFixed(2),
        meanUs: +meanUs.toFixed(2),
        grossHeapDeltaKB: +(grossHeapDeltaBytes / 1024).toFixed(1),
        retainedHeapDeltaKB: +(retainedHeapDeltaBytes / 1024).toFixed(1),
        peakHeapDeltaKB: +((peakHeap - heapBefore) / 1024).toFixed(1)
      });
    } else {
      workloadResults.push({
        id: w.id,
        name: w.name,
        ok: true,
        parity,
        esbuildUnminMs: +bundle.unminMs.toFixed(2),
        esbuildMinMs: +bundle.minMs.toFixed(2),
        unminBytes: bundle.unminBytes,
        minBytes: bundle.minBytes,
        gzipBytes: bundle.gzipBytes,
        benchSkipped: true
      });
    }
  } catch (err) {
    error = String(err?.message || err).slice(0, 300);
    workloadResults.push({
      id: w.id,
      name: w.name,
      ok: false,
      parity: false,
      error,
      esbuildUnminMs: +bundle.unminMs.toFixed(2),
      esbuildMinMs: +bundle.minMs.toFixed(2),
      unminBytes: bundle.unminBytes,
      minBytes: bundle.minBytes,
      gzipBytes: bundle.gzipBytes
    });
  }
}

// ---- 2. YaArticle Production Islands (Bundle Sizes + Mock DOM Hydration & Event Bench) ----

class MockElement {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this._attrs = new Map(Object.entries(attrs));
    this.children = [];
    this.parent = null;
    this.textContent = "";
    this.innerHTML = "";
    this.value = "";
    this.className = attrs.class ?? "";
    this.style = {};
    this.dataset = {};
    this._listeners = new Map();
  }
  get attributes() {
    return Array.from(this._attrs.entries()).map(([name, value]) => ({ name, value }));
  }
  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }
  setAttribute(name, value) {
    this._attrs.set(name, String(value));
    if (name === "class") this.className = String(value);
  }
  appendChild(child) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  contains(node) {
    if (node === this) return true;
    for (const c of this.children) {
      if (c.contains(node)) return true;
    }
    return false;
  }
  closest(selector) {
    const m = /^\[([^\]]+)\]$/.exec(selector);
    if (!m) return null;
    const attr = m[1];
    let cur = this;
    while (cur) {
      if (cur._attrs.has(attr)) return cur;
      cur = cur.parent;
    }
    return null;
  }
  querySelector(selector) {
    const all = this.querySelectorAll(selector);
    return all[0] ?? null;
  }
  querySelectorAll(selector) {
    const out = [];
    const matchSlot = selector.includes("beam-text");
    const tagMatch = /^[a-z]+$/i.test(selector) ? selector.toUpperCase() : null;
    const walk = (el) => {
      for (const c of el.children) {
        if (matchSlot) {
          if (
            c._attrs.has("beam-text") ||
            c._attrs.has("beam-html") ||
            c._attrs.has("beam-value") ||
            c._attrs.has("beam-show") ||
            c._attrs.has("beam-class")
          ) {
            out.push(c);
          }
        } else if (tagMatch) {
          if (c.tagName === tagMatch) out.push(c);
        }
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  addEventListener(type, fn) {
    let set = this._listeners.get(type);
    if (!set) {
      set = new Set();
      this._listeners.set(type, set);
    }
    set.add(fn);
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  dispatch(type, target = this) {
    const ev = { type, target, preventDefault() {} };
    let cur = target;
    while (cur) {
      const listeners = cur._listeners.get(type);
      if (listeners) {
        for (const fn of listeners) fn(ev);
      }
      cur = cur.parent;
    }
  }
}

function installMockBrowserEnv(preBlocks = []) {
  const storage = new Map();
  const docEl = new MockElement("html");
  let lastCopied = "";

  const mockDocument = {
    documentElement: docEl,
    createElement(tag) {
      return new MockElement(tag);
    },
    querySelectorAll(selector) {
      if (selector.includes("pre")) return preBlocks;
      return [];
    }
  };

  const mockWindow = {
    document: mockDocument,
    localStorage: {
      getItem(k) {
        return storage.has(k) ? storage.get(k) : null;
      },
      setItem(k, v) {
        storage.set(k, String(v));
      }
    },
    navigator: {
      clipboard: {
        writeText(text) {
          lastCopied = String(text);
          return Promise.resolve();
        }
      }
    }
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  return {
    storage,
    docEl,
    getLastCopied: () => lastCopied
  };
}

async function waitUntil(pred, maxTicks = 500) {
  for (let i = 0; i < maxTicks; i++) {
    if (pred()) return true;
    await new Promise((r) => setImmediate(r));
  }
  return false;
}

const islandResults = [];

// Measure production shared runtime file size (priv/static/assets/beam-js-runtime.js)
let sharedRuntimeStats = null;
try {
  const sharedPath = resolve(repoRoot, "priv/static/assets/beam-js-runtime.js");
  const rawBuf = readFileSync(sharedPath);
  const gzBuf = gzipSync(rawBuf);
  sharedRuntimeStats = {
    path: "priv/static/assets/beam-js-runtime.js",
    minBytes: rawBuf.length,
    gzipBytes: gzBuf.length
  };
} catch {
  sharedRuntimeStats = null;
}

for (const isl of manifest.islands ?? []) {
  const astJson = readFileSync(isl.astPath, "utf8");
  const runtimeAstJson = astJson.replace(
    /"\/assets\/beam-js-runtime\.js"/g,
    '"@beam-vm/runtime"'
  );
  // Standalone (tree-shaken runtime bundled directly into island)
  const standalone = await bundleStats(runtimeAstJson, { external: [] });
  // Shared-runtime (production mode: imports from external /assets/beam-js-runtime.js)
  const shared = await bundleStats(astJson, {
    external: ["@beam-vm/runtime", "/assets/beam-js-runtime.js"]
  });

  const mod = await importCode(standalone.min);

  let bench = null;

  if (isl.id === "like_button") {
    installMockBrowserEnv();
    const vm = Runtime.createVM();
    mod.registerAll(vm);
    let likes = 41;
    vm.registerModule("beam_js_server", {
      "call/3": (_vm, _proc, [_mod, _fun, _args]) => {
        likes += 1;
        return Runtime.tuple(Runtime.atom("ok"), likes);
      }
    });

    // Build mock island DOM
    const root = new MockElement("div", { id: "like-bench" });
    const btn = new MockElement("button", { "beam-click": "like" });
    const countSpan = new MockElement("span", { "beam-text": "count" });
    const statusSpan = new MockElement("span", { "beam-text": "status" });
    btn.appendChild(countSpan);
    root.appendChild(btn);
    root.appendChild(statusSpan);

    const initState = Runtime.beamMap([
      [Runtime.atom("slug"), Runtime.binaryFromString("bench-post")],
      [Runtime.atom("count"), 41],
      [Runtime.atom("status"), Runtime.binaryFromString("喜欢这篇文章")]
    ]);

    // Measure hydration latency (50 mount/unmount cycles)
    const hydrateWarmup = 10;
    const hydrateN = 100;
    for (let i = 0; i < hydrateWarmup; i++) {
      const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), initState]);
      await waitUntil(() => countSpan.textContent === "41");
      vm.scheduler.send(pid, Runtime.atom("unmount"));
      await new Promise((r) => setImmediate(r));
    }
    const th0 = performance.now();
    for (let i = 0; i < hydrateN; i++) {
      countSpan.textContent = "";
      const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), initState]);
      await waitUntil(() => countSpan.textContent === "41");
      vm.scheduler.send(pid, Runtime.atom("unmount"));
      await new Promise((r) => setImmediate(r));
    }
    const hydrateUs = ((performance.now() - th0) * 1000) / hydrateN;

    // Mount once & measure event handling throughput
    likes = 0;
    const pid = await vm.run(isl.clientMod, "mount", [
      Runtime.jsRef(root),
      Runtime.beamMap([
        [Runtime.atom("slug"), Runtime.binaryFromString("bench-post")],
        [Runtime.atom("count"), 0],
        [Runtime.atom("status"), Runtime.binaryFromString("init")]
      ])
    ]);
    await waitUntil(() => countSpan.textContent === "0");

    const evWarmup = 50;
    const evN = 500;
    for (let i = 0; i < evWarmup; i++) {
      const target = String(likes + 1);
      root.dispatch("click", btn);
      await waitUntil(() => countSpan.textContent === target);
    }
    const te0 = performance.now();
    for (let i = 0; i < evN; i++) {
      const target = String(likes + 1);
      root.dispatch("click", btn);
      await waitUntil(() => countSpan.textContent === target);
    }
    const evElapsedMs = performance.now() - te0;
    const okParity = countSpan.textContent === String(evWarmup + evN) && statusSpan.textContent === "感谢赞同";
    vm.scheduler.send(pid, Runtime.atom("unmount"));
    await new Promise((r) => setImmediate(r));

    bench = {
      ok: okParity,
      hydrateUs: +hydrateUs.toFixed(2),
      eventOpsPerSec: +((evN / evElapsedMs) * 1000).toFixed(2),
      eventMeanUs: +((evElapsedMs * 1000) / evN).toFixed(2),
      eventsTested: evN
    };
  } else if (isl.id === "theme_toggle") {
    const env = installMockBrowserEnv();
    const vm = Runtime.createVM();
    mod.registerAll(vm);

    const root = new MockElement("div", { id: "theme-bench" });
    const accentBtn = new MockElement("button", { "beam-click": "cycle_accent" });
    const accentSpan = new MockElement("span", { "beam-text": "accent_label" });
    const themeBtn = new MockElement("button", { "beam-click": "toggle_theme", "beam-text": "theme_label" });
    accentBtn.appendChild(accentSpan);
    root.appendChild(accentBtn);
    root.appendChild(themeBtn);

    const initState = Runtime.beamMap([
      [Runtime.atom("theme"), Runtime.binaryFromString("light")],
      [Runtime.atom("theme_label"), Runtime.binaryFromString("暗色")],
      [Runtime.atom("accent"), Runtime.binaryFromString("violet")],
      [Runtime.atom("accent_label"), Runtime.binaryFromString("violet")]
    ]);

    const hydrateN = 100;
    const th0 = performance.now();
    for (let i = 0; i < hydrateN; i++) {
      const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), initState]);
      await waitUntil(() => env.docEl.dataset.theme === "light");
      vm.scheduler.send(pid, Runtime.atom("unmount"));
      await new Promise((r) => setImmediate(r));
    }
    const hydrateUs = ((performance.now() - th0) * 1000) / hydrateN;

    const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), initState]);
    await waitUntil(() => accentSpan.textContent === "violet");

    const evWarmup = 50;
    const evN = 500;
    for (let i = 0; i < evWarmup; i++) {
      const expected = env.docEl.dataset.theme === "dark" ? "light" : "dark";
      root.dispatch("click", themeBtn);
      await waitUntil(() => env.docEl.dataset.theme === expected);
    }
    const te0 = performance.now();
    for (let i = 0; i < evN; i++) {
      const expected = env.docEl.dataset.theme === "dark" ? "light" : "dark";
      root.dispatch("click", themeBtn);
      await waitUntil(() => env.docEl.dataset.theme === expected);
    }
    const evElapsedMs = performance.now() - te0;

    // Also verify cycle_accent
    root.dispatch("click", accentBtn);
    await waitUntil(() => accentSpan.textContent === "teal");
    const okParity = accentSpan.textContent === "teal" && env.storage.get("yaarticle_accent") === "teal";
    vm.scheduler.send(pid, Runtime.atom("unmount"));
    await new Promise((r) => setImmediate(r));

    bench = {
      ok: okParity,
      hydrateUs: +hydrateUs.toFixed(2),
      eventOpsPerSec: +((evN / evElapsedMs) * 1000).toFixed(2),
      eventMeanUs: +((evElapsedMs * 1000) / evN).toFixed(2),
      eventsTested: evN
    };
  } else if (isl.id === "article_enhancer") {
    const makePres = () =>
      Array.from({ length: 5 }, (_, idx) => {
        const pre = new MockElement("pre");
        const code = new MockElement("code");
        code.textContent = `Enum.map(1..${idx + 1}, &(&1 * 2))`;
        pre.appendChild(code);
        return pre;
      });

    const vm = Runtime.createVM();
    mod.registerAll(vm);
    const root = new MockElement("div", { id: "enhancer-bench" });

    const hydrateN = 100;
    const th0 = performance.now();
    for (let i = 0; i < hydrateN; i++) {
      const pres = makePres();
      installMockBrowserEnv(pres);
      const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), Runtime.beamMap([])]);
      await waitUntil(() => pres[4].children.length === 2);
      vm.scheduler.send(pid, Runtime.atom("unmount"));
      await new Promise((r) => setImmediate(r));
    }
    const hydrateUs = ((performance.now() - th0) * 1000) / hydrateN;

    // Mount once & click copy buttons
    const pres = makePres();
    const env = installMockBrowserEnv(pres);
    const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), Runtime.beamMap([])]);
    await waitUntil(() => pres[4].children.length === 2);
    const copyBtns = pres.map((p) => p.children[1]);

    const evWarmup = 25;
    const evN = 250;
    for (let i = 0; i < evWarmup; i++) {
      const btn = copyBtns[i % 5];
      btn.textContent = "Copy";
      btn.dispatch("click");
      await waitUntil(() => btn.textContent === "Copied!");
    }
    const te0 = performance.now();
    for (let i = 0; i < evN; i++) {
      const btn = copyBtns[i % 5];
      btn.textContent = "Copy";
      btn.dispatch("click");
      await waitUntil(() => btn.textContent === "Copied!");
    }
    const evElapsedMs = performance.now() - te0;
    const okParity = env.getLastCopied().startsWith("Enum.map(1..");
    vm.scheduler.send(pid, Runtime.atom("unmount"));
    await new Promise((r) => setImmediate(r));

    bench = {
      ok: okParity,
      hydrateUs: +hydrateUs.toFixed(2),
      eventOpsPerSec: +((evN / evElapsedMs) * 1000).toFixed(2),
      eventMeanUs: +((evElapsedMs * 1000) / evN).toFixed(2),
      eventsTested: evN
    };
  } else if (isl.id === "elixir_repl") {
    installMockBrowserEnv();
    const vm = Runtime.createVM();
    mod.registerAll(vm);

    // Pre-load compiled eval module from BeamJS.Eval.compile_string for real eval execution!
    let evalModName = null;
    if (isl.evalAstPath) {
      const evalAstJson = readFileSync(isl.evalAstPath, "utf8");
      const evalBundle = await bundleStats(evalAstJson, { external: [] });
      const evalCompiled = await importCode(evalBundle.min);
      evalCompiled.registerAll(vm);
      evalModName = isl.evalModName;
    }

    // Wire Elixir.Code.eval_string/2 to execute the real BeamJS.Eval compiled module
    vm.registerModule("Elixir.Code", {
      "eval_string/2": async (vmInst, _proc, [_codeBin, bindingsList]) => {
        const pairs = Runtime.listToArray(bindingsList).map((t) => [t.elements[0], t.elements[1]]);
        const bindingMap = Runtime.beamMap(pairs);
        const resTuple = await vmInst.run(evalModName, "__eval__", [bindingMap]);
        const outVal = resTuple.elements[0];
        const outMap = resTuple.elements[1];
        const outList = Runtime.list(...outMap.entries.map(([k, v]) => Runtime.tuple(k, v)));
        return Runtime.tuple(outVal, outList);
      }
    });

    const root = new MockElement("div", { id: "repl-bench" });
    const textarea = new MockElement("textarea", { "beam-input": "update_code", "beam-value": "code" });
    const runBtn = new MockElement("button", { "beam-click": "run" });
    const resetBtn = new MockElement("button", { "beam-click": "reset" });
    const bindingsCode = new MockElement("code", { "beam-text": "bindings_text" });
    const outputPre = new MockElement("pre", { "beam-text": "output" });
    root.appendChild(textarea);
    root.appendChild(runBtn);
    root.appendChild(resetBtn);
    root.appendChild(bindingsCode);
    root.appendChild(outputPre);

    const initState = Runtime.beamMap([
      [Runtime.atom("code"), Runtime.binaryFromString("x = 20 + 22")],
      [Runtime.atom("step"), 1],
      [Runtime.atom("bindings"), Runtime.NIL],
      [Runtime.atom("bindings_text"), Runtime.binaryFromString("[]")],
      [Runtime.atom("output"), Runtime.binaryFromString("")]
    ]);

    const hydrateN = 100;
    const th0 = performance.now();
    for (let i = 0; i < hydrateN; i++) {
      const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), initState]);
      await waitUntil(() => textarea.value === "x = 20 + 22");
      vm.scheduler.send(pid, Runtime.atom("unmount"));
      await new Promise((r) => setImmediate(r));
    }
    const hydrateUs = ((performance.now() - th0) * 1000) / hydrateN;

    const pid = await vm.run(isl.clientMod, "mount", [Runtime.jsRef(root), initState]);
    await waitUntil(() => textarea.value === "x = 20 + 22");

    // Benchmark update_code + run + reset full REPL interaction cycle
    const evWarmup = 20;
    const evN = 200;
    for (let i = 0; i < evWarmup; i++) {
      textarea.value = "x = 20 + 22";
      root.dispatch("input", textarea);
      root.dispatch("click", runBtn);
      await waitUntil(() => outputPre.textContent.includes("=> 42"));
      root.dispatch("click", resetBtn);
      await waitUntil(() => outputPre.textContent === "");
    }
    const te0 = performance.now();
    for (let i = 0; i < evN; i++) {
      textarea.value = "x = 20 + 22";
      root.dispatch("input", textarea);
      root.dispatch("click", runBtn);
      await waitUntil(() => outputPre.textContent.includes("=> 42"));
      root.dispatch("click", resetBtn);
      await waitUntil(() => outputPre.textContent === "");
    }
    const evElapsedMs = performance.now() - te0;

    // Final verification run
    textarea.value = "x = 20 + 22";
    root.dispatch("input", textarea);
    root.dispatch("click", runBtn);
    await waitUntil(() => outputPre.textContent.includes("=> 42"));
    const okParity = outputPre.textContent.includes("=> 42") && bindingsCode.textContent.includes("x: 42");
    vm.scheduler.send(pid, Runtime.atom("unmount"));
    await new Promise((r) => setImmediate(r));

    bench = {
      ok: okParity,
      hydrateUs: +hydrateUs.toFixed(2),
      eventOpsPerSec: +(((evN * 3) / evElapsedMs) * 1000).toFixed(2),
      eventMeanUs: +((evElapsedMs * 1000) / (evN * 3)).toFixed(2),
      eventsTested: evN * 3
    };
  }

  islandResults.push({
    id: isl.id,
    name: isl.name,
    standalone: {
      esbuildMinMs: +standalone.minMs.toFixed(2),
      unminBytes: standalone.unminBytes,
      minBytes: standalone.minBytes,
      gzipBytes: standalone.gzipBytes
    },
    shared: {
      esbuildMinMs: +shared.minMs.toFixed(2),
      unminBytes: shared.unminBytes,
      minBytes: shared.minBytes,
      gzipBytes: shared.gzipBytes
    },
    bench
  });
}

process.stdout.write(
  JSON.stringify({
    nodeVersion: process.version,
    sharedRuntimeStats,
    workloads: workloadResults,
    islands: islandResults
  })
);

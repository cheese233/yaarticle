import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildAstWithEsbuild } from "@beam-js/bundler";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { createMinimalVM } from "../src/index.js";

const DEMO_DIR = resolve(import.meta.dirname, "../../../examples/browser");

describe("Browser Demo (examples/browser/index.html + src/app.ast.json -> esbuild)", () => {
  it("runs all 3 Elixir actors (Counter, Todo, Ticker) built from ESTree AST JSON", async () => {
    const html = readFileSync(resolve(DEMO_DIR, "index.html"), "utf8");
    const dom = new JSDOM(html);
    const tempDir = mkdtempSync(join(tmpdir(), "beam-js-demo-"));
    const builtPath = join(tempDir, "app.mjs");

    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    (globalThis as any).window = dom.window;
    (globalThis as any).document = dom.window.document;

    try {
      await buildAstWithEsbuild(resolve(DEMO_DIR, "src/app.ast.json"), {
        outfile: builtPath,
        bundle: true,
        format: "esm",
        platform: "neutral"
      });

      const app = await import(pathToFileURL(builtPath).href);
      const vm = createMinimalVM();
      await app.start(vm);

      const doc = dom.window.document;

      // 1. VM status
      expect(doc.getElementById("vm-status")!.textContent).toBe(
        "BEAM VM Running (3 Elixir Actors)"
      );

      // 2. Counter actor (+1, +5, Reset)
      const btnInc1 = doc.getElementById("btn-inc-1") as HTMLButtonElement;
      const btnInc5 = doc.getElementById("btn-inc-5") as HTMLButtonElement;
      const btnReset = doc.getElementById("btn-reset") as HTMLButtonElement;
      const counterVal = doc.getElementById("counter-value")!;

      btnInc1.click();
      btnInc5.click();
      await new Promise((r) => setTimeout(r, 30));
      expect(counterVal.textContent).toBe("6");

      btnReset.click();
      await new Promise((r) => setTimeout(r, 30));
      expect(counterVal.textContent).toBe("0");

      // 3. Todo actor
      const todoInput = doc.getElementById("todo-input") as HTMLInputElement;
      const todoAdd = doc.getElementById("todo-add") as HTMLButtonElement;
      const todoCount = doc.getElementById("todo-count")!;
      const todoList = doc.getElementById("todo-list")!;

      todoInput.value = "Test Elixir Actor DOM";
      todoAdd.click();
      await new Promise((r) => setTimeout(r, 30));

      expect(todoCount.textContent).toBe("1");
      expect(todoInput.value).toBe("");
      expect(todoList.textContent).toContain("#1 Test Elixir Actor DOM");

      // 4. Event log
      const logText = doc.getElementById("event-log")!.textContent ?? "";
      expect(logText).toContain("Actor received :inc_one -> 1");
      expect(logText).toContain("Actor received :inc_five -> 6");
      expect(logText).toContain("Actor received :reset -> 0");
      expect(logText).toContain("Todo added: Test Elixir Actor DOM");

      // 5. Ticker actor (receive ... after 250)
      await new Promise((r) => setTimeout(r, 320));
      const ticks = Number(doc.getElementById("beam-ticks")!.textContent);
      expect(ticks).toBeGreaterThanOrEqual(1);
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

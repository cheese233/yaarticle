import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildAstWithEsbuild } from "@beam-js/bundler";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  binaryToString,
  createMinimalVM,
  eqExact,
  list,
  tuple,
  atom
} from "../src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const RUNTIME_ENTRY = pathToFileURL(
  resolve(import.meta.dirname, "../dist/index.js")
).href;

let tempDir: string;

async function compileElixirDoBlock(
  name: string,
  elixirBody: string,
  extraModules: string[] = []
): Promise<string> {
  const scriptPath = join(tempDir, `${name}.exs`);
  const astPath = join(tempDir, `${name}.ast.json`);
  const outPath = join(tempDir, `${name}.mjs`);
  const modName = `BeamJS.E2E.${name}`;
  const extraOpt =
    extraModules.length > 0 ? `, extra_modules: [${extraModules.join(", ")}]` : "";

  const script = `
require BeamJS
ast_json = BeamJS.compile module: ${modName}, entry: {:main, 0}, runtime_import: ${JSON.stringify(RUNTIME_ENTRY)}, format: :json${extraOpt} do
${elixirBody}
end
File.write!(${JSON.stringify(astPath)}, ast_json)
`;
  writeFileSync(scriptPath, script, "utf8");

  execFileSync("mix", ["run", scriptPath], {
    cwd: REPO_ROOT,
    shell: true,
    stdio: "pipe"
  });

  // Build the Elixir-generated ESTree AST JSON into JS via esbuild!
  await buildAstWithEsbuild(astPath, {
    outfile: outPath,
    format: "esm",
    bundle: false
  });

  return pathToFileURL(outPath).href;
}

describe("Elixir BeamJS.compile (ESTree AST) -> esbuild -> @beam-js/runtime E2E", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "beam-js-e2e-"));
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("executes custom Kernel macros, tail recursion, closures, maps, and strings", async () => {
    const modUrl = await compileElixirDoBlock(
      "LangFeatures",
      `
      def fact(0, acc), do: acc
      def fact(n, acc), do: fact(n - 1, n * acc)

      def make_mul(k), do: fn x -> x * k end

      def classify(n) do
        cond do
          n < 0 -> :neg
          n == 0 -> :zero
          true -> :pos
        end
      end

      def main() do
        f = 6 |> fact(1)
        doubler = make_mul(2)
        m = %{a: 10} |> map_put(:b, doubler.(5))
        sum_map = map_get(m, :a, 0) + map_get(m, :b, 0)
        xs = list_map([1, 2, 3], fn x -> x + 10 end)
        label = if f == 720 and classify(f) == :pos do
          "ok:" <> to_string(f + sum_map)
        else
          "fail"
        end
        {label, xs}
      end
      `
    );

    const mod = await import(modUrl);
    const res = await mod.start(createMinimalVM());
    expect(
      eqExact(
        res,
        tuple(
          { tag: "binary", bytes: new TextEncoder().encode("ok:740") },
          list(11, 12, 13)
        )
      )
    ).toBe(true);
  });

  it("executes BEAM actors (spawn, send, selective receive, after timeout)", async () => {
    const modUrl = await compileElixirDoBlock(
      "Actors",
      `
      def counter(val) do
        receive do
          {:inc, n} ->
            counter(val + n)
          {:get, from} ->
            send(from, {:value, val})
            counter(val)
          :stop ->
            val
        end
      end

      def main() do
        me = self()
        pid = spawn(fn -> counter(10) end)
        send(pid, {:inc, 5})
        send(pid, {:inc, 27})
        send(pid, {:get, me})
        send(pid, :stop)

        result = receive do
          {:value, v} -> v
        after
          500 -> :timed_out
        end

        timeout_check = receive do
          :never_arrives -> :bad
        after
          20 -> :timeout_ok
        end

        {result, timeout_check}
      end
      `
    );

    const mod = await import(modUrl);
    const res = await mod.start(createMinimalVM());
    expect(eqExact(res, tuple(42, atom("timeout_ok")))).toBe(true);
  });

  it("manipulates real DOM and handles click events via BEAM process messages (jsdom)", async () => {
    const dom = new JSDOM(`<!DOCTYPE html><body><div id="count">0</div><button id="inc">+</button></body>`);
    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    (globalThis as any).window = dom.window;
    (globalThis as any).document = dom.window.document;

    try {
      const modUrl = await compileElixirDoBlock(
        "DomActor",
        `
        alias BeamJS.DOM

        def loop(count, count_el) do
          receive do
            {:inc_click, "click", _ev} ->
              next = count + 1
              DOM.set_text(count_el, "Count: " <> to_string(next))
              loop(next, count_el)
            {:done, from} ->
              send(from, {:final_text, DOM.get_text(count_el)})
              :ok
          end
        end

        def main() do
          count_el = DOM.get_element_by_id("count")
          btn = DOM.get_element_by_id("inc")
          DOM.set_text(count_el, "Count: 0")
          actor = spawn(fn -> loop(0, count_el) end)
          DOM.on(btn, "click", actor, :inc_click)
          actor
        end
        `,
        ["BeamJS.JS", "BeamJS.DOM"]
      );

      const mod = await import(modUrl);
      const vm = createMinimalVM();
      const actorPid = await mod.start(vm);

      const btn = dom.window.document.getElementById("inc")!;
      const countEl = dom.window.document.getElementById("count")!;
      expect(countEl.textContent).toBe("Count: 0");

      btn.click();
      btn.click();
      btn.click();

      await new Promise((r) => setTimeout(r, 30));
      expect(countEl.textContent).toBe("Count: 3");

      const reply = await vm.scheduler.runAndAwait(async (proc) => {
        vm.scheduler.send(actorPid, tuple(atom("done"), proc.pid));
        await proc.waitForMessage(200);
        const msg = proc.peekMessage() as any;
        proc.removeMessage();
        return msg.elements[1];
      });
      expect(binaryToString(reply)).toBe("Count: 3");
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    }
  });

  it("tree-shakes unused BIFs and runtime helpers when bundled by esbuild", async () => {
    const scriptPath = join(tempDir, "TreeShake.exs");
    const astPath = join(tempDir, "TreeShake.ast.json");
    const runtimeDistPath = resolve(import.meta.dirname, "../dist/index.js");

    const script = `
require BeamJS
ast_json = BeamJS.compile module: BeamJS.E2E.TreeShake, entry: {:main, 0}, runtime_import: ${JSON.stringify(runtimeDistPath)}, format: :json do
  def main(), do: 20 + 22
end
File.write!(${JSON.stringify(astPath)}, ast_json)
`;
    writeFileSync(scriptPath, script, "utf8");
    execFileSync("mix", ["run", scriptPath], {
      cwd: REPO_ROOT,
      shell: true,
      stdio: "pipe"
    });

    const bundledJs = await buildAstWithEsbuild(astPath, {
      bundle: true,
      format: "esm",
      platform: "neutral"
    });

    // Only the used add/2 BIF is included; unused BIFs and monolithic registrars are shaken out!
    expect(bundledJs).toContain("bif_erlang_add_2");
    expect(bundledJs).not.toContain("bif_lists_reverse_1");
    expect(bundledJs).not.toContain("bif_maps_merge_2");
    expect(bundledJs).not.toContain("bif_beam_js_ffi_add_event_listener_4");
    expect(bundledJs).not.toContain("registerCoreBifs");
    expect(bundledJs).not.toContain("registerJsFfi");
  });
});

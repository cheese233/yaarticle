import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BeamExtension,
  atom,
  createVM,
  eqExact,
  list,
  registerCoreBifs,
  tuple
} from "@beam-js/runtime";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PhoenixChannelLike,
  PhoenixPushLike,
  createBeamJSHook,
  createPhoenixEvalExtension,
  loadEstreeAst
} from "../src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const RUNTIME_URL = pathToFileURL(
  resolve(import.meta.dirname, "../../runtime/dist/index.js")
).href;

let tempDir: string;

function runElixirRemoteEval(
  code: string,
  vars: string[],
  aliases: string[] = [],
  runtimeImport = "@beam-js/runtime"
): any {
  const scriptPath = join(tempDir, `eval_${Math.random().toString(36).slice(2)}.exs`);
  const outPath = join(tempDir, `eval_${Math.random().toString(36).slice(2)}.json`);
  const aliasesCode = aliases.length > 0 ? `[${aliases.join(", ")}]` : "[]";

  const script = `
case BeamJS.Eval.compile_string(${JSON.stringify(code)}, vars: ${JSON.stringify(vars)}, aliases: ${aliasesCode}, runtime_import: ${JSON.stringify(runtimeImport)}) do
  {:ok, %{module: mod, ast: ast}} ->
    json = ~s({"ok":true,"module":) <> BeamJS.to_json(mod) <> ~s(,"ast":) <> BeamJS.to_json(ast) <> "}"
    File.write!(${JSON.stringify(outPath)}, json)
  {:error, reason} ->
    json = ~s({"ok":false,"reason":) <> BeamJS.to_json(reason) <> "}"
    File.write!(${JSON.stringify(outPath)}, json)
end
`;
  writeFileSync(scriptPath, script, "utf8");
  execFileSync("mix", ["run", "--no-start", scriptPath], {
    cwd: REPO_ROOT,
    shell: true,
    stdio: "pipe"
  });
  return JSON.parse(readFileSync(outPath, "utf8"));
}

function compileElixirAppAst(modName: string, body: string, extraModules: string[] = []): string {
  const scriptPath = join(tempDir, `${modName}.exs`);
  const outPath = join(tempDir, `${modName}.ast.json`);
  const extraOpt = extraModules.length > 0 ? `, extra_modules: [${extraModules.join(", ")}]` : "";

  const script = `
require BeamJS
json = BeamJS.compile module: ${modName}, entry: {:main, 0}, format: :json${extraOpt} do
${body}
end
File.write!(${JSON.stringify(outPath)}, json)
`;
  writeFileSync(scriptPath, script, "utf8");
  execFileSync("mix", ["run", "--no-start", scriptPath], {
    cwd: REPO_ROOT,
    shell: true,
    stdio: "pipe"
  });
  return readFileSync(outPath, "utf8");
}

function createLocalPhoenixChannelBridge(): PhoenixChannelLike {
  return {
    push(event, payload) {
      const handlers: Record<string, (resp?: any) => void> = {};
      const pushObj: PhoenixPushLike = {
        receive(status: string, cb: (resp?: any) => void) {
          handlers[status] = cb;
          return pushObj;
        }
      };

      queueMicrotask(() => {
        if (event !== "eval") {
          handlers.error?.({ reason: `unknown event: ${event}` });
          return;
        }
        const res = runElixirRemoteEval(
          payload.code as string,
          (payload.vars as string[]) ?? [],
          (payload.aliases as string[]) ?? [],
          (payload.runtime_import as string) ?? "@beam-js/runtime"
        );
        if (res.ok) {
          handlers.ok?.({ module: res.module, ast: res.ast });
        } else {
          handlers.error?.({ reason: res.reason });
        }
      });

      return pushObj;
    }
  };
}

describe("@beam-js/runtime BIF extensions & @beam-js/phoenix remote Code.eval_string", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "beam-js-phx-"));
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("allows extensions to directly extend existing BIF modules on BeamVM", async () => {
    const customExt: BeamExtension = {
      name: "custom-math-ext",
      setup(vm) {
        vm.registerBif("erlang", "triple", 1, (_vm, _proc, [n]) => (n as number) * 3);
      }
    };

    const vm = createVM({ extensions: [registerCoreBifs, customExt] });
    expect(vm.hasExtension("custom-math-ext")).toBe(true);
    expect(await vm.run("erlang", "triple", [14])).toBe(42);
    // Existing :erlang BIFs remain intact
    expect(await vm.run("erlang", "+", [10, 5])).toBe(15);
  });

  it("executes Code.eval_string/1 and Code.eval_string/2 remotely while keeping Pid/terms in browser VM", async () => {
    const appAstJson = compileElixirAppAst(
      "BeamJS.PhxE2E",
      `
      def main() do
        {r1, _b1} = Code.eval_string("10 + 32")
        {r2, b2} = Code.eval_string("a = x + 1\\na * 2", [x: 10])

        # Pass live BEAM Pid directly in binding (never serialized to server!)
        me = self()
        {r3, _b3} = Code.eval_string("send(target, {:from_eval, n + 5})\\nn * 3", [target: me, n: 7])

        msg = receive do
          {:from_eval, v} -> v
        after
          500 -> :timeout
        end

        {r1, r2, b2, r3, msg}
      end
      `
    );

    const channel = createLocalPhoenixChannelBridge();
    // Use createMinimalVM() + native ESM runtimeImport URL (zero importmap, zero pre-registered BIFs!)
    const vm = createVM({
      extensions: [
        createPhoenixEvalExtension({
          channel,
          runtimeImport: RUNTIME_URL
        })
      ]
    });

    const loaded = await loadEstreeAst(vm, appAstJson);
    const res = await loaded.start!(vm);

    expect(
      eqExact(
        res,
        tuple(
          42,
          22,
          list(tuple(atom("a"), 11), tuple(atom("x"), 10)),
          21,
          12
        )
      )
    ).toBe(true);
  });

  it("boots embedded ESTree AST and remote Code.eval_string via createBeamJSHook", async () => {
    const appAstJson = compileElixirAppAst(
      "BeamJS.HookApp",
      `
      alias BeamJS.DOM

      def main() do
        {val, _} = Code.eval_string("x * 4", [x: 9])
        el = DOM.get_element_by_id("out")
        DOM.set_text(el, "Eval=" <> to_string(val))
        :ok
      end
      `,
      ["BeamJS.JS", "BeamJS.DOM"]
    );

    const dom = new JSDOM(
      `<!DOCTYPE html><body>
        <div id="root" data-beam-socket="/beam_js/socket" data-beam-topic="beam_js:eval">
          <script type="application/beam-ast+json">${appAstJson}</script>
          <span id="out"></span>
        </div>
      </body>`
    );

    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    (globalThis as any).window = dom.window;
    (globalThis as any).document = dom.window.document;

    try {
      const bridge = createLocalPhoenixChannelBridge();

      class MockSocket {
        connect() {}
        disconnect() {}
        channel() {
          return {
            push: bridge.push.bind(bridge),
            join() {
              return {
                receive(status: string, cb: () => void) {
                  if (status === "ok") queueMicrotask(cb);
                  return this;
                }
              };
            },
            leave() {}
          };
        }
      }

      let readyResolve!: () => void;
      const readyPromise = new Promise<void>((r) => {
        readyResolve = r;
      });

      const hook = createBeamJSHook({
        Socket: MockSocket as any,
        onReady: () => readyResolve()
      });

      const ctx = { el: dom.window.document.getElementById("root")! };
      hook.mounted.call(ctx);
      await readyPromise;

      expect(dom.window.document.getElementById("out")!.textContent).toBe("Eval=36");
      hook.destroyed.call(ctx);
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    }
  });

  it("drives the full apps/article Phoenix app (REPL + Counter + Todo + Ticker actors)", async () => {
    const scriptPath = join(tempDir, "render_article.exs");
    const htmlPath = join(tempDir, "article.html");
    const script = `
conn = Plug.Test.conn(:get, "/") |> ArticleWeb.Endpoint.call(ArticleWeb.Endpoint.init([]))
File.write!(${JSON.stringify(htmlPath)}, conn.resp_body)
`;
    writeFileSync(scriptPath, script, "utf8");
    execFileSync("mix", ["run", scriptPath], {
      cwd: REPO_ROOT,
      shell: true,
      stdio: "pipe"
    });

    const html = readFileSync(htmlPath, "utf8");
    const dom = new JSDOM(html);

    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    (globalThis as any).window = dom.window;
    (globalThis as any).document = dom.window.document;

    try {
      const doc = dom.window.document;
      const astScript = doc.querySelector('script[type="application/beam-ast+json"]');
      expect(astScript?.textContent).toBeTruthy();

      // Replace http://localhost/assets/beam-js-runtime.js with local file:// URL for Node native ESM import()
      const astJson = astScript!.textContent!.replace(
        /"http:\/\/[^"]+\/assets\/beam-js-runtime\.js"/g,
        JSON.stringify(RUNTIME_URL)
      );

      const channel = createLocalPhoenixChannelBridge();
      const vm = createVM({
        extensions: [
          createPhoenixEvalExtension({
            channel,
            runtimeImport: RUNTIME_URL,
            aliases: ["BeamJS.JS", "BeamJS.DOM"]
          })
        ]
      });

      const loaded = await loadEstreeAst(vm, astJson);
      await loaded.start!(vm);

      // 1. VM status
      expect(doc.getElementById("vm-status")!.textContent).toBe(
        "BEAM VM Running (4 Elixir Actors)"
      );

      // 2. Counter actor
      (doc.getElementById("btn-inc-1") as HTMLButtonElement).click();
      (doc.getElementById("btn-inc-5") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 30));
      expect(doc.getElementById("counter-value")!.textContent).toBe("6");

      // 3. Todo actor
      const todoInput = doc.getElementById("todo-input") as HTMLInputElement;
      todoInput.value = "Phoenix BEAM Actor";
      (doc.getElementById("todo-add") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 30));
      expect(doc.getElementById("todo-count")!.textContent).toBe("1");
      expect(doc.getElementById("todo-list")!.textContent).toContain("#1 Phoenix BEAM Actor");

      // 4. Interactive REPL actor with persistent bindings
      const input = doc.getElementById("repl-input") as HTMLTextAreaElement;
      const runBtn = doc.getElementById("repl-run") as HTMLButtonElement;
      const resetBtn = doc.getElementById("repl-reset") as HTMLButtonElement;
      const output = doc.getElementById("repl-output")!;
      const bindingsEl = doc.getElementById("repl-bindings")!;

      input.value = "x = 10";
      runBtn.click();
      await new Promise((r) => setTimeout(r, 1800));
      expect(output.textContent).toContain("iex(1)> x = 10");
      expect(output.textContent).toContain("=> 10");
      expect(bindingsEl.textContent).toContain(":x");

      input.value = "a = x + 1\na * 2";
      runBtn.click();
      await new Promise((r) => setTimeout(r, 1800));
      expect(output.textContent).toContain("=> 22");
      expect(bindingsEl.textContent).toContain(":a");

      resetBtn.click();
      await new Promise((r) => setTimeout(r, 50));
      expect(output.textContent).toBe("");
      expect(bindingsEl.textContent).toBe("[]");

      // 5. Ticker actor (receive after 250)
      const ticks = Number(doc.getElementById("beam-ticks")!.textContent);
      expect(ticks).toBeGreaterThanOrEqual(1);
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    }
  });
});

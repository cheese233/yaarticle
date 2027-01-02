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
} from "@beam-vm/runtime";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PhoenixChannelLike,
  PhoenixPushLike,
  SimpleSourceMap,
  createBeamJSHook,
  createBeamJSIslandHook,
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
  runtimeImport = "@beam-vm/runtime"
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

function createLocalPhoenixChannelBridge(
  serverActionHandler?: (payload: any) => { ok: boolean; result?: any; message?: string; stacktrace?: string }
): PhoenixChannelLike {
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
        if (event === "server_action" && serverActionHandler) {
          const res = serverActionHandler(payload);
          if (res.ok) {
            handlers.ok?.({ result: res.result });
          } else {
            handlers.error?.({ message: res.message, stacktrace: res.stacktrace });
          }
          return;
        }
        if (event !== "eval") {
          handlers.error?.({ reason: `unknown event: ${event}` });
          return;
        }
        const res = runElixirRemoteEval(
          payload.code as string,
          (payload.vars as string[]) ?? [],
          (payload.aliases as string[]) ?? [],
          (payload.runtime_import as string) ?? "@beam-vm/runtime"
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

describe("@beam-vm/runtime BIF extensions, SourceMap, & @beam-vm/phoenix", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "beam-js-phx-"));
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("generates valid inline VLQ SourceMap v3 comments", () => {
    const sm = new SimpleSourceMap();
    sm.addMapping({
      generated: { line: 2, column: 4 },
      original: { line: 10, column: 0 },
      source: "lib/demo.ex"
    });
    const comment = sm.toInlineComment();
    expect(comment).toContain("//# sourceMappingURL=data:application/json;base64,");
    const json = sm.toJSON();
    expect(json.version).toBe(3);
    expect(json.sources).toEqual(["lib/demo.ex"]);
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
    expect(await vm.run("erlang", "+", [10, 5])).toBe(15);
  });

  it("executes Code.eval_string/1 and Code.eval_string/2 remotely + try/catch error safety", async () => {
    const appAstJson = compileElixirAppAst(
      "BeamJS.PhxE2E",
      `
      def main() do
        {r1, _b1} = Code.eval_string("10 + 32")
        {r2, b2} = Code.eval_string("a = x + 1\\na * 2", [x: 10])

        me = self()
        {r3, _b3} = Code.eval_string("send(target, {:from_eval, n + 5})\\nn * 3", [target: me, n: 7])

        msg = receive do
          {:from_eval, v} -> v
        after
          500 -> :timeout
        end

        caught = try do
          div(10, 0)
        catch
          _k, _r -> :caught_ok
        end

        {r1, r2, b2, r3, msg, caught}
      end
      `
    );

    const channel = createLocalPhoenixChannelBridge();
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
          12,
          atom("caught_ok")
        )
      )
    ).toBe(true);
  });

  it("hydrates BeamJSIsland LikeButton with LiveView-style slot diffing, defserver error passthrough, and unmount cleanup", async () => {
    const scriptPath = join(tempDir, "render_like.exs");
    const htmlPath = join(tempDir, "like.html");
    const script = `
html =
  ArticleWeb.Components.LikeButton.like_button(%{
    __changed__: %{},
    slug: "hello-beamjs-phoenix",
    initial_count: 10,
    id: "like-e2e"
  })
  |> Phoenix.HTML.Safe.to_iodata()
  |> IO.iodata_to_binary()
File.write!(${JSON.stringify(htmlPath)}, html)
`;
    writeFileSync(scriptPath, script, "utf8");
    execFileSync("mix", ["run", "--no-start", scriptPath], {
      cwd: REPO_ROOT,
      shell: true,
      stdio: "pipe"
    });

    const rawHtml = readFileSync(htmlPath, "utf8").replace(
      /"\/assets\/beam-js-runtime\.js"/g,
      JSON.stringify(RUNTIME_URL)
    );

    const dom = new JSDOM(`<!DOCTYPE html><body>${rawHtml}</body>`);
    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    (globalThis as any).window = dom.window;
    (globalThis as any).document = dom.window.document;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      let callCount = 0;
      const bridge = createLocalPhoenixChannelBridge((payload) => {
        callCount++;
        if (callCount === 1) {
          expect(payload.action).toBe("increment");
          expect(payload.args).toEqual(["hello-beamjs-phoenix"]);
          return { ok: true, result: 11 };
        }
        return {
          ok: false,
          message: "DB temporarily unavailable",
          stacktrace: "  (article) lib/article/store.ex:42"
        };
      });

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

      const hook = createBeamJSIslandHook({
        Socket: MockSocket as any,
        runtimeImport: RUNTIME_URL
      });

      const islandEl = dom.window.document.getElementById("like-e2e")!;
      const ctx: any = { el: islandEl };
      hook.mounted.call(ctx);
      await new Promise((r) => setTimeout(r, 120));

      const btn = islandEl.querySelector("button")!;
      const countSpan = islandEl.querySelector('[beam-text="count"]')!;
      const statusSpan = islandEl.querySelector('[beam-text="status"]')!;

      // First click succeeds -> server returns 11 -> fine-grained slot patch updates count & status
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      expect(countSpan.textContent).toBe("11");
      expect(statusSpan.textContent).toBe("感谢赞同");

      // Second click fails on server -> error & stacktrace passed through to console.error, count preserved
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      expect(countSpan.textContent).toBe("11");
      expect(statusSpan.textContent).toBe("点赞失败，请重试");
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("DB temporarily unavailable")
      );

      // Unmount cleanup
      hook.destroyed.call(ctx);
      await new Promise((r) => setTimeout(r, 30));
    } finally {
      consoleErrorSpy.mockRestore();
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    }
  });

  it("keeps createBeamJSHook backward compatible", async () => {
    const appAstJson = compileElixirAppAst(
      "BeamJS.HookCompat",
      `
      alias BeamJS.DOM
      def main() do
        DOM.set_text(DOM.get_element_by_id("out"), "ok:" <> str_trim("  hi  "))
        :ok
      end
      `,
      ["BeamJS.JS", "BeamJS.DOM"]
    );

    const dom = new JSDOM(
      `<!DOCTYPE html><body>
        <div id="root"><script type="application/beam-ast+json">${appAstJson}</script><span id="out"></span></div>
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

      let done!: () => void;
      const p = new Promise<void>((r) => (done = r));
      const hook = createBeamJSHook({ Socket: MockSocket as any, onReady: () => done() });
      const ctx = { el: dom.window.document.getElementById("root")! };
      hook.mounted.call(ctx);
      await p;
      expect(dom.window.document.getElementById("out")!.textContent).toBe("ok:hi");
      hook.destroyed.call(ctx);
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    }
  });
});

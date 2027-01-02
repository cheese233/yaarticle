import {
  BeamError,
  BeamExtension,
  BeamMap,
  BeamTerm,
  BeamVM,
  NIL,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  fromJs,
  isAtom,
  isBinary,
  isMap,
  isTuple,
  list,
  listToArray,
  toJs,
  tuple
} from "@beam-vm/runtime";
import { ESTreeProgram, loadEstreeAst } from "./loader.js";

export interface PhoenixPushLike {
  receive(status: "ok", cb: (response: any) => void): PhoenixPushLike;
  receive(status: "error", cb: (response: any) => void): PhoenixPushLike;
  receive(status: "timeout", cb: () => void): PhoenixPushLike;
}

export interface PhoenixChannelLike {
  push(event: string, payload: Record<string, unknown>, timeout?: number): PhoenixPushLike;
}

export interface PhoenixEvalExtensionOptions {
  channel: PhoenixChannelLike;
  /** Absolute ESM URL for `@beam-vm/runtime` (enables native Blob/ESM `import()` with zero importmap). */
  runtimeImport?: string;
  aliases?: string[];
  timeoutMs?: number;
}

function pushAsync(
  channel: PhoenixChannelLike,
  event: string,
  payload: Record<string, unknown>,
  timeoutMs?: number
): Promise<any> {
  return new Promise((resolve, reject) => {
    const push = channel.push(event, payload, timeoutMs);
    push
      .receive("ok", (resp) => resolve(resp))
      .receive("error", (resp) => {
        const msg =
          typeof resp?.reason === "string"
            ? resp.reason
            : JSON.stringify(resp);
        reject(new BeamError(tuple(atom("eval_error"), atom(msg)), `Remote eval error: ${msg}`));
      })
      .receive("timeout", () => {
        reject(new BeamError(atom("eval_timeout"), "Remote eval timed out"));
      });
  });
}

function keywordListToBindingMap(bindingList: BeamTerm): {
  map: BeamMap;
  vars: string[];
} {
  const items = listToArray(bindingList);
  const entries: Array<[BeamTerm, BeamTerm]> = [];
  const vars: string[] = [];

  for (const item of items) {
    if (!isTuple(item) || item.elements.length !== 2 || !isAtom(item.elements[0])) {
      throw new BeamError(
        atom("badarg"),
        "Expected keyword list [{atom, term}, ...] as binding for Code.eval_string/2"
      );
    }
    const keyAtom = item.elements[0];
    entries.push([keyAtom, item.elements[1]]);
    vars.push(keyAtom.name);
  }

  return { map: beamMap(entries), vars };
}

function bindingMapToKeywordList(m: BeamTerm): BeamTerm {
  if (!isMap(m)) return NIL;
  return list(...m.entries.map(([k, v]) => tuple(k, v)));
}

/**
 * BeamVM extension that registers `Elixir.Code.eval_string/1` and
 * `Elixir.Code.eval_string/2` as native BIFs backed by remote compilation
 * over a Phoenix Channel (`BeamJS.Phoenix.Channel`).
 */
export function createPhoenixEvalExtension(
  options: PhoenixEvalExtensionOptions
): BeamExtension {
  const { channel, runtimeImport, aliases, timeoutMs } = options;

  async function runEval(
    vm: BeamVM,
    proc: Parameters<Parameters<BeamVM["registerBif"]>[3]>[1],
    codeTerm: BeamTerm,
    bindingListTerm: BeamTerm
  ): Promise<BeamTerm> {
    if (!isBinary(codeTerm)) {
      throw new BeamError(atom("badarg"), "Code.eval_string expects a binary string");
    }

    const code = binaryToString(codeTerm);
    const { map: bindingMap, vars } = keywordListToBindingMap(bindingListTerm);

    const payload: Record<string, unknown> = { code, vars };
    if (runtimeImport) {
      payload.runtime_import = runtimeImport;
    }
    if (aliases && aliases.length > 0) {
      payload.aliases = aliases;
    }

    const response = (await pushAsync(channel, "eval", payload, timeoutMs)) as {
      module: string;
      ast: ESTreeProgram;
    };

    await loadEstreeAst(vm, response.ast);

    const evalTuple = await vm.call(proc, response.module, "__eval__", 1, [bindingMap]);
    if (!isTuple(evalTuple) || evalTuple.elements.length !== 2) {
      return evalTuple;
    }

    const [result, updatedMap] = evalTuple.elements;
    return tuple(result, bindingMapToKeywordList(updatedMap));
  }

  return {
    name: "@beam-vm/phoenix:code-eval",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.Code", {
        "eval_string/1": (vmInst, proc, [codeTerm]) =>
          runEval(vmInst, proc, codeTerm, NIL),
        "eval_string/2": (vmInst, proc, [codeTerm, bindingTerm]) =>
          runEval(vmInst, proc, codeTerm, bindingTerm)
      });

      // Server Action RPC BIF (`defserver` in BeamJS.Phoenix.Component)
      vm.registerBifs("beam_js_server", {
        "call/3": async (_vmInst, _proc, [modTerm, actionTerm, argsList]) => {
          const mod = isBinary(modTerm) ? binaryToString(modTerm) : String(toJs(modTerm));
          const action = isBinary(actionTerm)
            ? binaryToString(actionTerm)
            : String(toJs(actionTerm));
          const jsArgs = listToArray(argsList).map(toJs);

          return new Promise<BeamTerm>((resolve) => {
            const push = channel.push(
              "server_action",
              { module: mod, action, args: jsArgs },
              timeoutMs
            );
            push
              .receive("ok", (resp) => {
                resolve(tuple(atom("ok"), fromJs(resp?.result)));
              })
              .receive("error", (resp) => {
                const msg =
                  typeof resp?.message === "string"
                    ? resp.message
                    : typeof resp?.reason === "string"
                      ? resp.reason
                      : "Server action failed";
                // Passthrough server Elixir error & stacktrace to browser DevTools console
                const header = `[BeamJS ServerAction Error] ${mod}.${action}: ${msg}`;
                if (typeof resp?.stacktrace === "string" && resp.stacktrace.length > 0) {
                  console.error(`${header}\n${resp.stacktrace}`);
                } else {
                  console.error(header);
                }
                resolve(tuple(atom("error"), binaryFromString(msg)));
              })
              .receive("timeout", () => {
                console.error(`[BeamJS ServerAction Timeout] ${mod}.${action}`);
                resolve(tuple(atom("error"), binaryFromString("timeout")));
              });
          });
        }
      });
    }
  };
}

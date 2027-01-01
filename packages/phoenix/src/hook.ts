import {
  BeamExtension,
  BeamPid,
  BeamVM,
  atom,
  createVM,
  fromJs,
  isPid,
  jsRef
} from "@beam-js/runtime";
import { PhoenixChannelLike, createPhoenixEvalExtension } from "./extension.js";
import { loadEstreeAst } from "./loader.js";

export interface PhoenixSocketLike {
  connect(): void;
  disconnect(): void;
  channel(topic: string, params?: Record<string, unknown>): PhoenixChannelLike & {
    join(): {
      receive(status: string, cb: (resp?: any) => void): any;
    };
    leave(): void;
  };
}

export interface CreateBeamJSHookOptions {
  /** Phoenix JS Socket constructor (from `"phoenix"`). */
  Socket: new (endpoint: string, opts?: Record<string, unknown>) => PhoenixSocketLike;
  /** Additional BeamVM extensions to register alongside Phoenix remote eval. */
  extensions?: Array<BeamExtension | ((vm: BeamVM) => void)>;
  /** Explicit ESM URL for `@beam-js/runtime` (overrides `data-beam-runtime`). */
  runtimeImport?: string;
  /** Module aliases allowed during remote `Code.eval_string`. */
  evalAliases?: string[];
  /** Called once the VM and Phoenix Channel are ready. */
  onReady?: (ctx: { vm: BeamVM; channel: PhoenixChannelLike; el: HTMLElement }) => void;
}

function resolveRuntimeUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  if (/^(https?:|file:|data:)/.test(raw)) return raw;
  if (
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null"
  ) {
    return new URL(raw, window.location.origin).href;
  }
  return raw;
}

/**
 * Creates a Phoenix LiveView Hook that connects to `BeamJS.Phoenix.Socket`,
 * initializes a `BeamVM` extended with `Code.eval_string/1,2` and `:beam_js_server`,
 * and boots an embedded `<script type="application/beam-ast+json">` payload.
 */
export function createBeamJSHook(options: CreateBeamJSHookOptions) {
  return {
    mounted(this: { el: HTMLElement; _beamSocket?: PhoenixSocketLike; _beamVm?: BeamVM }) {
      const socketPath = this.el.dataset.beamSocket || "/beam_js/socket";
      const topic = this.el.dataset.beamTopic || "beam_js:eval";
      const rawRuntimeUrl = options.runtimeImport ?? this.el.dataset.beamRuntime;
      const runtimeImport = resolveRuntimeUrl(rawRuntimeUrl);

      const socket = new options.Socket(socketPath);
      socket.connect();
      this._beamSocket = socket;

      const channel = socket.channel(topic, {});
      channel.join().receive("ok", async () => {
        const vm = createVM({
          extensions: [
            createPhoenixEvalExtension({
              channel,
              runtimeImport,
              aliases: options.evalAliases
            }),
            ...(options.extensions ?? [])
          ]
        });
        this._beamVm = vm;

        const astScript = this.el.querySelector(
          'script[type="application/beam-ast+json"]'
        );
        if (astScript?.textContent?.trim()) {
          const loaded = await loadEstreeAst(vm, astScript.textContent.trim());
          if (loaded.start) {
            await loaded.start(vm);
          }
        }

        options.onReady?.({ vm, channel, el: this.el });
      });
    },

    destroyed(this: { _beamSocket?: PhoenixSocketLike }) {
      this._beamSocket?.disconnect();
    }
  };
}

export interface CreateBeamJSIslandHookOptions {
  Socket: new (endpoint: string, opts?: Record<string, unknown>) => PhoenixSocketLike;
  socketPath?: string;
  topic?: string;
  runtimeImport?: string;
  evalAliases?: string[];
  extensions?: Array<BeamExtension | ((vm: BeamVM) => void)>;
}

/**
 * Creates a LiveView Hook (`phx-hook="BeamJSIsland"`) that shares a single
 * warm `BeamVM` + Phoenix Channel across all `<.beam_island>` elements and
 * across LiveView soft navigations, with automatic `:unmount` cleanup on `destroyed()`.
 */
export function createBeamJSIslandHook(options: CreateBeamJSIslandHookOptions) {
  let sharedReady: Promise<{ vm: BeamVM; channel: PhoenixChannelLike }> | null = null;
  const loadedModules = new Set<string>();

  function getSharedRuntime(el: HTMLElement): Promise<{ vm: BeamVM; channel: PhoenixChannelLike }> {
    if (sharedReady) return sharedReady;

    const socketPath = options.socketPath || el.dataset.beamSocket || "/beam_js/socket";
    const topic = options.topic || el.dataset.beamTopic || "beam_js:eval";
    const rawRuntimeUrl =
      options.runtimeImport ||
      el.dataset.beamRuntime ||
      (typeof document !== "undefined"
        ? document.documentElement.dataset.beamRuntime
        : undefined);
    const runtimeImport = resolveRuntimeUrl(rawRuntimeUrl);

    sharedReady = new Promise((resolve) => {
      const socket = new options.Socket(socketPath);
      socket.connect();
      const channel = socket.channel(topic, {});
      channel.join().receive("ok", () => {
        const vm = createVM({
          extensions: [
            createPhoenixEvalExtension({
              channel,
              runtimeImport,
              aliases: options.evalAliases
            }),
            ...(options.extensions ?? [])
          ]
        });
        resolve({ vm, channel });
      });
    });

    return sharedReady;
  }

  return {
    mounted(this: { el: HTMLElement; _beamPid?: BeamPid; _beamVm?: BeamVM }) {
      void (async () => {
        const { vm } = await getSharedRuntime(this.el);
        this._beamVm = vm;

        const modName = this.el.dataset.beamModule;
        if (!modName) return;

        if (!loadedModules.has(modName)) {
          const astScript = this.el.querySelector(
            'script[type="application/beam-ast+json"]'
          );
          if (astScript?.textContent?.trim()) {
            await loadEstreeAst(vm, astScript.textContent.trim());
            loadedModules.add(modName);
          }
        }

        const rawState = this.el.dataset.beamState;
        const parsedState = rawState ? JSON.parse(rawState) : {};
        const stateTerm = fromJs(parsedState);

        if (vm.hasFunction(modName, "mount", 2)) {
          const res = await vm.run(modName, "mount", [jsRef(this.el), stateTerm]);
          if (isPid(res)) {
            this._beamPid = res;
          }
        }
      })();
    },

    destroyed(this: { _beamPid?: BeamPid; _beamVm?: BeamVM }) {
      if (this._beamPid && this._beamVm) {
        this._beamVm.scheduler.send(this._beamPid, atom("unmount"));
      }
    }
  };
}


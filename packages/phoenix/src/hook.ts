import { BeamExtension, BeamVM, createMinimalVM } from "@beam-js/runtime";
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

/**
 * Creates a Phoenix LiveView Hook that connects to `BeamJS.Phoenix.Socket`,
 * initializes a `BeamVM` extended with `Code.eval_string/1,2`, and optionally
 * boots an embedded `<script type="application/beam-ast+json">` payload.
 */
export function createBeamJSHook(options: CreateBeamJSHookOptions) {
  return {
    mounted(this: { el: HTMLElement; _beamSocket?: PhoenixSocketLike; _beamVm?: BeamVM }) {
      const socketPath = this.el.dataset.beamSocket || "/beam_js/socket";
      const topic = this.el.dataset.beamTopic || "beam_js:eval";
      const rawRuntimeUrl = options.runtimeImport ?? this.el.dataset.beamRuntime;
      const runtimeImport =
        rawRuntimeUrl && typeof window !== "undefined" && window.location?.origin
          ? new URL(rawRuntimeUrl, window.location.origin).href
          : rawRuntimeUrl;

      const socket = new options.Socket(socketPath);
      socket.connect();
      this._beamSocket = socket;

      const channel = socket.channel(topic, {});
      channel.join().receive("ok", async () => {
        const vm = createMinimalVM({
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

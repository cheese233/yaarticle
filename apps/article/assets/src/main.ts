import { Socket } from "../../../../deps/phoenix/priv/static/phoenix.mjs";
import { LiveSocket } from "../../../../deps/phoenix_live_view/priv/static/phoenix_live_view.esm.js";
import { createBeamJSIslandHook } from "@beam-js/phoenix";
import initUnoRuntime from "@unocss/runtime";
import { sharedUnoConfig } from "../uno.shared.js";

// Runtime UnoCSS for dynamic classes inside CouchDB Markdown articles / REPL
initUnoRuntime({ defaults: sharedUnoConfig });

const csrfToken =
  document.querySelector("meta[name='csrf-token']")?.getAttribute("content") || "";

const liveSocket = new LiveSocket("/live", Socket, {
  params: { _csrf_token: csrfToken },
  hooks: {
    BeamJSIsland: createBeamJSIslandHook({
      Socket: Socket as any,
      socketPath: "/beam_js/socket",
      topic: "beam_js:eval",
      evalAliases: ["BeamJS.JS", "BeamJS.DOM"]
    })
  }
});

// Top loading progress bar (Next.js-style navigation feedback)
const bar = document.getElementById("top-progress-bar");
window.addEventListener("phx:page-loading-start", () => {
  if (bar) bar.style.width = "70%";
});
window.addEventListener("phx:page-loading-stop", () => {
  if (bar) {
    bar.style.width = "100%";
    setTimeout(() => {
      bar.style.width = "0%";
    }, 180);
  }
});

liveSocket.connect();

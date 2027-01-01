import { Socket } from "../../../../deps/phoenix/priv/static/phoenix.mjs";
import { createBeamJSHook } from "@beam-js/phoenix";

const root = document.getElementById("beam-root");
if (root) {
  const hook = createBeamJSHook({
    Socket: Socket as any,
    evalAliases: ["BeamJS.JS", "BeamJS.DOM"]
  });

  hook.mounted.call({ el: root });
}

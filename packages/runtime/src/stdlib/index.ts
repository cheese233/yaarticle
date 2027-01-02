import { BeamExtension, BeamVM } from "../vm.js";
import { createStdlibErtsTablesExtension } from "./erts_tables.js";
import { createStdlibEtsExtension } from "./ets.js";
import { createStdlibJsonExtension } from "./json.js";
import { createStdlibMathExtension } from "./math.js";
import { createStdlibRegexExtension } from "./regex.js";
import { createStdlibZlibExtension } from "./zlib.js";

export * from "./json.js";
export * from "./regex.js";
export * from "./ets.js";
export * from "./erts_tables.js";
export * from "./math.js";
export * from "./zlib.js";

/**
 * Opt-in registrar for all ESNext JS-NIF stdlib modules (for dynamic `apply/3`
 * or `Code.eval_string` sessions). Static AOT bundles import only the exact
 * `bif_*` functions they call, preserving 100% tree-shakeability.
 */
export function registerStdlibNifs(vm: BeamVM): void {
  vm.extend(createStdlibJsonExtension());
  vm.extend(createStdlibRegexExtension());
  vm.extend(createStdlibEtsExtension());
  vm.extend(createStdlibErtsTablesExtension());
  vm.extend(createStdlibMathExtension());
  vm.extend(createStdlibZlibExtension());
}

export function createStdlibNifsExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-nifs",
    setup(vm: BeamVM) {
      registerStdlibNifs(vm);
    }
  };
}

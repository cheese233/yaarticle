import { BeamExtension, BeamVM } from "../vm.js";
import { createStdlibBaseExtension } from "./base.js";
import { createStdlibCalendarExtension } from "./calendar.js";
import { createStdlibErtsTablesExtension } from "./erts_tables.js";
import { createStdlibEtsExtension } from "./ets.js";
import { createStdlibJsonExtension } from "./json.js";
import { createStdlibMathExtension } from "./math.js";
import { createStdlibRandExtension } from "./rand.js";
import { createStdlibRegexExtension } from "./regex.js";
import { createStdlibStringExtension } from "./string.js";
import { createStdlibUriExtension } from "./uri.js";
import { createStdlibZlibExtension } from "./zlib.js";

export * from "./json.js";
export * from "./regex.js";
export * from "./ets.js";
export * from "./erts_tables.js";
export * from "./math.js";
export * from "./zlib.js";
export * from "./base.js";
export * from "./string.js";
export * from "./uri.js";
export * from "./calendar.js";
export * from "./rand.js";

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
  vm.extend(createStdlibBaseExtension());
  vm.extend(createStdlibStringExtension());
  vm.extend(createStdlibUriExtension());
  vm.extend(createStdlibCalendarExtension());
  vm.extend(createStdlibRandExtension());
}

export function createStdlibNifsExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-nifs",
    setup(vm: BeamVM) {
      registerStdlibNifs(vm);
    }
  };
}

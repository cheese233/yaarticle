import { BeamExtension, BeamFn, BeamVM } from "../vm.js";
import * as arith from "./arithmetic.js";
import * as bin from "./binary.js";
import * as coll from "./collections.js";
import * as cmp from "./compare.js";
import * as ctrl from "./control.js";
import * as etf from "./etf.js";
import * as guards from "./guards.js";
import * as hash from "./hash.js";
import * as proc from "./processes.js";
import * as std from "./stdlib.js";
import * as sys from "./system.js";
import * as time from "./time.js";
import { createStdlibMathExtension } from "../stdlib/math.js";
import { createStdlibStringExtension } from "../stdlib/string.js";

/**
 * Opt-in registrar for all 353 OTP 29 `:erlang` BIFs + core stdlib BIFs.
 * Kept in a separate module so AOT bundles importing individual `bif_*`
 * functions never pull in this table (100% tree-shakeable).
 */
export function registerAllErlangBifs(vm: BeamVM): void {
  const erlangTable: Record<string, BeamFn> = {
    // Operators (aliased to canonical symbol names)
    "+/1": arith.bif_erlang_add_1,
    "-/1": arith.bif_erlang_sub_1,
    "+/2": arith.bif_erlang_add_2,
    "-/2": arith.bif_erlang_sub_2,
    "*/2": arith.bif_erlang_mul_2,
    "//2": arith.bif_erlang_divf_2,
    "==/2": cmp.bif_erlang_eq_2,
    "/=/2": cmp.bif_erlang_ne_2,
    "=:=/2": cmp.bif_erlang_eqx_2,
    "=/=/2": cmp.bif_erlang_nex_2,
    "</2": cmp.bif_erlang_lt_2,
    "=</2": cmp.bif_erlang_le_2,
    ">/2": cmp.bif_erlang_gt_2,
    ">=/2": cmp.bif_erlang_ge_2,
    "++/2": coll.bif_erlang_append_2,
    "--/2": coll.bif_erlang_subtract_2,
    "!/2": proc.bif_erlang_bang_2
  };

  const modules = [arith, cmp, guards, coll, bin, etf, hash, proc, time, ctrl, sys];
  for (const mod of modules) {
    for (const [exportName, fn] of Object.entries(mod)) {
      if (!exportName.startsWith("bif_erlang_") || typeof fn !== "function") continue;
      const rest = exportName.slice("bif_erlang_".length);
      const lastUnderscore = rest.lastIndexOf("_");
      if (lastUnderscore <= 0) continue;
      const funName = rest.slice(0, lastUnderscore);
      const arity = rest.slice(lastUnderscore + 1);
      // Skip operator encoded aliases (already mapped above)
      if (
        funName === "add" ||
        funName === "sub" ||
        funName === "mul" ||
        funName === "divf" ||
        funName === "eq" ||
        funName === "ne" ||
        funName === "eqx" ||
        funName === "nex" ||
        funName === "lt" ||
        funName === "le" ||
        funName === "gt" ||
        funName === "ge" ||
        funName === "bang"
      ) {
        continue;
      }
      erlangTable[`${funName}/${arity}`] = fn as BeamFn;
    }
  }

  vm.registerModule("erlang", erlangTable);

  const stdModules: Record<string, Record<string, BeamFn>> = {
    maps: {},
    lists: {},
    binary: {},
    string: {},
    math: {},
    unicode: {},
    os: {}
  };

  for (const [exportName, fn] of Object.entries(std)) {
    if (!exportName.startsWith("bif_") || typeof fn !== "function") continue;
    for (const modName of Object.keys(stdModules)) {
      const prefix = `bif_${modName}_`;
      if (exportName.startsWith(prefix)) {
        const rest = exportName.slice(prefix.length);
        const idx = rest.lastIndexOf("_");
        stdModules[modName][`${rest.slice(0, idx)}/${rest.slice(idx + 1)}`] = fn as BeamFn;
      }
    }
  }

  for (const [modName, table] of Object.entries(stdModules)) {
    vm.registerModule(modName, table);
  }
  vm.extend(createStdlibMathExtension());
  vm.extend(createStdlibStringExtension());
}

export const registerCoreBifs = registerAllErlangBifs;

export function createErlangBifsExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:erlang-bifs",
    setup(vm: BeamVM) {
      registerAllErlangBifs(vm);
    }
  };
}

import {
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_TRUE,
  BeamTerm,
  NIL,
  atom,
  float,
  isAtom,
  isCons,
  isInteger,
  isNil,
  isNumber,
  list,
  normalizeInt,
  toBigInt,
  toNumber
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

// Native JS NIF for Kernel pow/2 (**) using V8 BigInt ** BigInt for non-negative
// integer exponents and Math.pow for floats / negative exponents.
export const bif_beam_js_kernel_core_pow_2: BeamFn = (_vm, _p, [base, exp]) => {
  if (!isNumber(base) || !isNumber(exp)) {
    throw new BeamError(atom("badarith"));
  }
  if (isInteger(base) && isInteger(exp)) {
    const e = toBigInt(exp);
    if (e >= 0n) {
      return normalizeInt(toBigInt(base) ** e);
    }
  }
  const res = Math.pow(toNumber(base), toNumber(exp));
  if (!Number.isFinite(res)) {
    throw new BeamError(atom("badarith"));
  }
  return float(res);
};

/**
 * Iterative O(N) JS NIF for `Kernel.destructure/2` (`__destructure__/2`) —
 * zero stack overflow on arbitrarily large lists.
 */
export const bif_beam_js_kernel_core_destructure_2: BeamFn = (_vm, _p, [listTerm, countTerm]) => {
  if (!isInteger(countTerm)) throw new BeamError(atom("badarg"));
  const count = Number(countTerm);
  if (count === 0) return NIL;
  if (count < 0) throw new BeamError(atom("function_clause"));
  const out = new Array<BeamTerm>(count);
  if (listTerm === ATOM_NIL) {
    out.fill(ATOM_NIL);
    return list(...out);
  }
  let cur: BeamTerm = listTerm;
  let i = 0;
  while (i < count) {
    if (isCons(cur)) {
      out[i++] = cur.head;
      cur = cur.tail;
    } else if (isNil(cur)) {
      while (i < count) out[i++] = ATOM_NIL;
    } else {
      throw new BeamError(atom("function_clause"));
    }
  }
  return list(...out);
};

/**
 * Zero-atom-leak JS NIF for `Kernel.macro_exported?/3`.
 */
export const bif_beam_js_kernel_core_macro_exported_3: BeamFn = (vm, _p, [mod, name, arity]) => {
  if (!isAtom(mod) || !isAtom(name) || !isInteger(arity)) {
    throw new BeamError(atom("badarg"));
  }
  const a = Number(arity);
  if (a < 0) return ATOM_FALSE;
  const resolvedMod = mod.name === "Elixir.Kernel" ? "Elixir.BeamJS.Kernel" : mod.name;
  return vm.hasExportedFunction(resolvedMod, `MACRO-${name.name}`, a + 1)
    ? ATOM_TRUE
    : ATOM_FALSE;
};

export function createKernelCoreExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-core",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_core", {
        "pow/2": bif_beam_js_kernel_core_pow_2,
        "destructure/2": bif_beam_js_kernel_core_destructure_2,
        "macro_exported/3": bif_beam_js_kernel_core_macro_exported_3
      });
    }
  };
}

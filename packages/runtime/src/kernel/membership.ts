import {
  ATOM_FALSE,
  ATOM_TRUE,
  BeamTerm,
  atom,
  eqExact,
  isAtom,
  isCons,
  isInteger,
  isMap,
  isNil,
  isTuple,
  mapGet,
  mapHasKey,
  toBigInt
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

export const bif_beam_js_kernel_membership_in_2: BeamFn = (_vm, _p, [elem, right]) => {
  if (isNil(right)) return ATOM_FALSE;

  if (isCons(right)) {
    let cur: BeamTerm = right;
    while (isCons(cur)) {
      if (eqExact(cur.head, elem)) return ATOM_TRUE;
      cur = cur.tail;
    }
    if (!isNil(cur)) throw new BeamError(atom("badarg"));
    return ATOM_FALSE;
  }

  if (isMap(right)) {
    const structTag = mapGet(right, atom("__struct__"));
    if (structTag && isAtom(structTag)) {
      if (structTag.name === "Elixir.Range") {
        if (!isInteger(elem)) return ATOM_FALSE;
        const firstTerm = mapGet(right, atom("first"));
        const lastTerm = mapGet(right, atom("last"));
        const stepTerm = mapGet(right, atom("step"));
        if (!isInteger(firstTerm!) || !isInteger(lastTerm!)) return ATOM_FALSE;
        const x = toBigInt(elem);
        const first = toBigInt(firstTerm!);
        const last = toBigInt(lastTerm!);
        const step = stepTerm !== undefined && isInteger(stepTerm) ? toBigInt(stepTerm) : 1n;
        if (step > 0n) {
          if (x < first || x > last) return ATOM_FALSE;
          return (x - first) % step === 0n ? ATOM_TRUE : ATOM_FALSE;
        }
        if (step < 0n) {
          if (x > first || x < last) return ATOM_FALSE;
          return (first - x) % -step === 0n ? ATOM_TRUE : ATOM_FALSE;
        }
        return ATOM_FALSE;
      }
      if (structTag.name === "Elixir.MapSet") {
        const inner = mapGet(right, atom("map"));
        if (inner && isMap(inner)) {
          return mapHasKey(inner, elem) ? ATOM_TRUE : ATOM_FALSE;
        }
      }
    }
    // Plain map membership checks {k, v} tuple pairs
    if (isTuple(elem) && elem.elements.length === 2) {
      const val = mapGet(right, elem.elements[0]);
      return val !== undefined && eqExact(val, elem.elements[1]) ? ATOM_TRUE : ATOM_FALSE;
    }
    return ATOM_FALSE;
  }

  throw new BeamError(atom("badarg"), "Enumerable protocol not implemented for right side of `in`");
};

export function createKernelMembershipExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-membership",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_membership", {
        "in/2": bif_beam_js_kernel_membership_in_2
      });
    }
  };
}

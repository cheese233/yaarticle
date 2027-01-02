import {
  ATOM_FALSE,
  ATOM_TRUE,
  BeamTerm,
  atom,
  compareTerm,
  eq,
  eqExact,
  isBoolean
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

function boolAtom(v: boolean): BeamTerm {
  return v ? ATOM_TRUE : ATOM_FALSE;
}

export function p_erlang_eq_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(eq(a, b));
}
export function p_erlang_ne_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(!eq(a, b));
}
export function p_erlang_eqx_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(eqExact(a, b));
}
export function p_erlang_nex_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(!eqExact(a, b));
}
export function p_erlang_lt_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(compareTerm(a, b) < 0);
}
export function p_erlang_le_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(compareTerm(a, b) <= 0);
}
export function p_erlang_gt_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(compareTerm(a, b) > 0);
}
export function p_erlang_ge_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return boolAtom(compareTerm(a, b) >= 0);
}

export function p_erlang_not_1(a: BeamTerm): BeamTerm {
  if (a === ATOM_TRUE) return ATOM_FALSE;
  if (a === ATOM_FALSE) return ATOM_TRUE;
  throw new BeamError(atom("badarg"));
}

export function p_erlang_and_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
  return boolAtom(a === ATOM_TRUE && b === ATOM_TRUE);
}

export function p_erlang_or_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
  return boolAtom(a === ATOM_TRUE || b === ATOM_TRUE);
}

export function p_erlang_xor_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
  return boolAtom(a !== b);
}

export const bif_erlang_eq_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_eq_2(a, b);
export const bif_erlang_ne_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_ne_2(a, b);
export const bif_erlang_eqx_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_eqx_2(a, b);
export const bif_erlang_nex_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_nex_2(a, b);
export const bif_erlang_lt_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_lt_2(a, b);
export const bif_erlang_le_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_le_2(a, b);
export const bif_erlang_gt_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_gt_2(a, b);
export const bif_erlang_ge_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_ge_2(a, b);
export const bif_erlang_not_1: BeamFn = (_vm, _p, [a]) => p_erlang_not_1(a);
export const bif_erlang_and_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_and_2(a, b);
export const bif_erlang_or_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_or_2(a, b);
export const bif_erlang_xor_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_xor_2(a, b);

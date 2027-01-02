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

export const bif_erlang_eq_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(eq(a, b));
export const bif_erlang_ne_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(!eq(a, b));
export const bif_erlang_eqx_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(eqExact(a, b));
export const bif_erlang_nex_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(!eqExact(a, b));
export const bif_erlang_lt_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) < 0);
export const bif_erlang_le_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) <= 0);
export const bif_erlang_gt_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) > 0);
export const bif_erlang_ge_2: BeamFn = (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) >= 0);

export const bif_erlang_not_1: BeamFn = (_vm, _p, [a]) => {
  if (a === ATOM_TRUE) return ATOM_FALSE;
  if (a === ATOM_FALSE) return ATOM_TRUE;
  throw new BeamError(atom("badarg"));
};

export const bif_erlang_and_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
  return boolAtom(a === ATOM_TRUE && b === ATOM_TRUE);
};

export const bif_erlang_or_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
  return boolAtom(a === ATOM_TRUE || b === ATOM_TRUE);
};

export const bif_erlang_xor_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
  return boolAtom(a !== b);
};

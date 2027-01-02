import {
  ATOM_FALSE,
  ATOM_TRUE,
  BeamTerm,
  atom,
  eqExact,
  isAtom,
  isBinary,
  isBitstring,
  isBoolean,
  isFloat,
  isFun,
  isInteger,
  isList,
  isMap,
  isNumber,
  isPid,
  isPort,
  isRef,
  isTuple,
  mapHasKey,
  toBigInt,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

function boolAtom(v: boolean): BeamTerm {
  return v ? ATOM_TRUE : ATOM_FALSE;
}

export function p_erlang_is_atom_1(a: BeamTerm): BeamTerm {
  return boolAtom(isAtom(a));
}
export function p_erlang_is_boolean_1(a: BeamTerm): BeamTerm {
  return boolAtom(isBoolean(a));
}
export function p_erlang_is_integer_1(a: BeamTerm): BeamTerm {
  return boolAtom(isInteger(a));
}

// OTP 29: is_integer/3 checks min <= term <= max
export function p_erlang_is_integer_3(term: BeamTerm, min: BeamTerm, max: BeamTerm): BeamTerm {
  if (!isInteger(min) || !isInteger(max)) throw new BeamError(atom("badarg"));
  if (!isInteger(term)) return ATOM_FALSE;
  if (typeof term === "number" && typeof min === "number" && typeof max === "number") {
    return boolAtom(term >= min && term <= max);
  }
  const v = toBigInt(term);
  return boolAtom(v >= toBigInt(min) && v <= toBigInt(max));
}

export function p_erlang_is_float_1(a: BeamTerm): BeamTerm {
  return boolAtom(isFloat(a));
}
export function p_erlang_is_number_1(a: BeamTerm): BeamTerm {
  return boolAtom(isNumber(a));
}
export function p_erlang_is_tuple_1(a: BeamTerm): BeamTerm {
  return boolAtom(isTuple(a));
}
export function p_erlang_is_list_1(a: BeamTerm): BeamTerm {
  return boolAtom(isList(a));
}
export function p_erlang_is_binary_1(a: BeamTerm): BeamTerm {
  return boolAtom(isBinary(a));
}
export function p_erlang_is_bitstring_1(a: BeamTerm): BeamTerm {
  return boolAtom(isBitstring(a));
}
export function p_erlang_is_map_1(a: BeamTerm): BeamTerm {
  return boolAtom(isMap(a));
}

export function p_erlang_is_map_key_2(k: BeamTerm, m: BeamTerm): BeamTerm {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return boolAtom(mapHasKey(m, k));
}

export function p_erlang_is_pid_1(a: BeamTerm): BeamTerm {
  return boolAtom(isPid(a));
}
export function p_erlang_is_port_1(a: BeamTerm): BeamTerm {
  return boolAtom(isPort(a));
}
export function p_erlang_is_reference_1(a: BeamTerm): BeamTerm {
  return boolAtom(isRef(a));
}
export function p_erlang_is_function_1(a: BeamTerm): BeamTerm {
  return boolAtom(isFun(a));
}

export function p_erlang_is_function_2(a: BeamTerm, n: BeamTerm): BeamTerm {
  if (!isInteger(n) || toBigInt(n) < 0n) throw new BeamError(atom("badarg"));
  return boolAtom(isFun(a) && a.arity === Number(n));
}

// OTP 29: is_record/1 checks native EEP-79 records (false for plain tuples)
export function p_erlang_is_record_1(_a: BeamTerm): BeamTerm {
  return ATOM_FALSE;
}

export function p_erlang_is_record_2(term: BeamTerm, recordTag: BeamTerm): BeamTerm {
  if (!isAtom(recordTag)) throw new BeamError(atom("badarg"));
  return boolAtom(
    isTuple(term) &&
      term.elements.length > 0 &&
      eqExact(term.elements[0], recordTag)
  );
}

export function p_erlang_is_record_3(term: BeamTerm, recordTag: BeamTerm, size: BeamTerm): BeamTerm {
  if (!isAtom(recordTag) || !isInteger(size)) throw new BeamError(atom("badarg"));
  return boolAtom(
    isTuple(term) &&
      term.elements.length === Number(size) &&
      term.elements.length > 0 &&
      eqExact(term.elements[0], recordTag)
  );
}

export const bif_erlang_is_atom_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_atom_1(a);
export const bif_erlang_is_boolean_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_boolean_1(a);
export const bif_erlang_is_integer_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_integer_1(a);
export const bif_erlang_is_integer_3: BeamFn = (_vm, _p, [t, mn, mx]) =>
  p_erlang_is_integer_3(t, mn, mx);
export const bif_erlang_is_float_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_float_1(a);
export const bif_erlang_is_number_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_number_1(a);
export const bif_erlang_is_tuple_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_tuple_1(a);
export const bif_erlang_is_list_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_list_1(a);
export const bif_erlang_is_binary_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_binary_1(a);
export const bif_erlang_is_bitstring_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_bitstring_1(a);
export const bif_erlang_is_map_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_map_1(a);
export const bif_erlang_is_map_key_2: BeamFn = (_vm, _p, [k, m]) => p_erlang_is_map_key_2(k, m);
export const bif_erlang_is_pid_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_pid_1(a);
export const bif_erlang_is_port_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_port_1(a);
export const bif_erlang_is_reference_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_reference_1(a);
export const bif_erlang_is_function_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_function_1(a);
export const bif_erlang_is_function_2: BeamFn = (_vm, _p, [a, n]) => p_erlang_is_function_2(a, n);
export const bif_erlang_is_record_1: BeamFn = (_vm, _p, [a]) => p_erlang_is_record_1(a);
export const bif_erlang_is_record_2: BeamFn = (_vm, _p, [t, r]) => p_erlang_is_record_2(t, r);
export const bif_erlang_is_record_3: BeamFn = (_vm, _p, [t, r, s]) => p_erlang_is_record_3(t, r, s);

export const bif_erlang_is_builtin_3: BeamFn = (vm, _p, [mod, fun, arity]) => {
  if (!isAtom(mod) || !isAtom(fun) || !isInteger(arity)) {
    throw new BeamError(atom("badarg"));
  }
  const a = Number(arity);
  if (a < 0) return ATOM_FALSE;
  return boolAtom(mod.name === "erlang" || vm.hasFunction(mod.name, fun.name, a));
};

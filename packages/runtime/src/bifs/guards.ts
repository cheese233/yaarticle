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

export const bif_erlang_is_atom_1: BeamFn = (_vm, _p, [a]) => boolAtom(isAtom(a));
export const bif_erlang_is_boolean_1: BeamFn = (_vm, _p, [a]) => boolAtom(isBoolean(a));
export const bif_erlang_is_integer_1: BeamFn = (_vm, _p, [a]) => boolAtom(isInteger(a));

// OTP 29: is_integer/3 checks min <= term <= max
export const bif_erlang_is_integer_3: BeamFn = (_vm, _p, [term, min, max]) => {
  if (!isInteger(min) || !isInteger(max)) throw new BeamError(atom("badarg"));
  if (!isInteger(term)) return ATOM_FALSE;
  const v = toBigInt(term);
  return boolAtom(v >= toBigInt(min) && v <= toBigInt(max));
};

export const bif_erlang_is_float_1: BeamFn = (_vm, _p, [a]) => boolAtom(isFloat(a));
export const bif_erlang_is_number_1: BeamFn = (_vm, _p, [a]) => boolAtom(isNumber(a));
export const bif_erlang_is_tuple_1: BeamFn = (_vm, _p, [a]) => boolAtom(isTuple(a));
export const bif_erlang_is_list_1: BeamFn = (_vm, _p, [a]) => boolAtom(isList(a));
export const bif_erlang_is_binary_1: BeamFn = (_vm, _p, [a]) => boolAtom(isBinary(a));
export const bif_erlang_is_bitstring_1: BeamFn = (_vm, _p, [a]) => boolAtom(isBitstring(a));
export const bif_erlang_is_map_1: BeamFn = (_vm, _p, [a]) => boolAtom(isMap(a));

export const bif_erlang_is_map_key_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return boolAtom(mapHasKey(m, k));
};

export const bif_erlang_is_pid_1: BeamFn = (_vm, _p, [a]) => boolAtom(isPid(a));
export const bif_erlang_is_port_1: BeamFn = (_vm, _p, [a]) => boolAtom(isPort(a));
export const bif_erlang_is_reference_1: BeamFn = (_vm, _p, [a]) => boolAtom(isRef(a));
export const bif_erlang_is_function_1: BeamFn = (_vm, _p, [a]) => boolAtom(isFun(a));

export const bif_erlang_is_function_2: BeamFn = (_vm, _p, [a, n]) => {
  if (!isInteger(n) || toBigInt(n) < 0n) throw new BeamError(atom("badarg"));
  return boolAtom(isFun(a) && a.arity === Number(n));
};

// OTP 29: is_record/1 checks native EEP-79 records (false for plain tuples)
export const bif_erlang_is_record_1: BeamFn = () => ATOM_FALSE;

export const bif_erlang_is_record_2: BeamFn = (_vm, _p, [term, recordTag]) => {
  if (!isAtom(recordTag)) throw new BeamError(atom("badarg"));
  return boolAtom(
    isTuple(term) &&
      term.elements.length > 0 &&
      eqExact(term.elements[0], recordTag)
  );
};

export const bif_erlang_is_record_3: BeamFn = (_vm, _p, [term, recordTag, size]) => {
  if (!isAtom(recordTag) || !isInteger(size)) throw new BeamError(atom("badarg"));
  return boolAtom(
    isTuple(term) &&
      term.elements.length === Number(size) &&
      term.elements.length > 0 &&
      eqExact(term.elements[0], recordTag)
  );
};

export const bif_erlang_is_builtin_3: BeamFn = (vm, _p, [mod, fun, arity]) => {
  if (!isAtom(mod) || !isAtom(fun) || !isInteger(arity)) {
    throw new BeamError(atom("badarg"));
  }
  const a = Number(arity);
  if (a < 0) return ATOM_FALSE;
  return boolAtom(mod.name === "erlang" || vm.hasFunction(mod.name, fun.name, a));
};

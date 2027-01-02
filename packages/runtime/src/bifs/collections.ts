import {
  BeamTerm,
  atom,
  bitSize,
  cons,
  eqExact,
  isBitstring,
  isCons,
  isInteger,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

function listAppend(a: BeamTerm, b: BeamTerm): BeamTerm {
  const arr = listToArray(a);
  let acc: BeamTerm = b;
  for (let i = arr.length - 1; i >= 0; i--) {
    acc = cons(arr[i], acc);
  }
  return acc;
}

function listSubtract(a: BeamTerm, b: BeamTerm): BeamTerm {
  const left = listToArray(a);
  const right = listToArray(b);
  const out = [...left];
  for (const r of right) {
    const idx = out.findIndex((x) => eqExact(x, r));
    if (idx >= 0) out.splice(idx, 1);
  }
  return list(...out);
}

export function p_erlang_hd_1(a: BeamTerm): BeamTerm {
  if (!isCons(a)) throw new BeamError(atom("badarg"));
  return a.head;
}

export function p_erlang_tl_1(a: BeamTerm): BeamTerm {
  if (!isCons(a)) throw new BeamError(atom("badarg"));
  return a.tail;
}

export function p_erlang_length_1(a: BeamTerm): BeamTerm {
  let len = 0;
  let cur = a;
  while (isCons(cur)) {
    len++;
    cur = cur.tail;
  }
  if (!isNil(cur)) throw new BeamError(atom("badarg"));
  return len;
}

export function p_erlang_append_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  try {
    return listAppend(a, b);
  } catch {
    throw new BeamError(atom("badarg"));
  }
}

export function p_erlang_subtract_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  try {
    return listSubtract(a, b);
  } catch {
    throw new BeamError(atom("badarg"));
  }
}

export function p_erlang_tuple_size_1(a: BeamTerm): BeamTerm {
  if (!isTuple(a)) throw new BeamError(atom("badarg"));
  return a.elements.length;
}

export function p_erlang_size_1(a: BeamTerm): BeamTerm {
  if (isTuple(a)) return a.elements.length;
  if (isBitstring(a)) return Math.floor(bitSize(a) / 8);
  throw new BeamError(atom("badarg"));
}

export function p_erlang_element_2(idx: BeamTerm, t: BeamTerm): BeamTerm {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
  return t.elements[i];
}

export function p_erlang_setelement_3(idx: BeamTerm, t: BeamTerm, val: BeamTerm): BeamTerm {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
  return tuple(...t.elements.with(i, val));
}

export function p_erlang_append_element_2(t: BeamTerm, elem: BeamTerm): BeamTerm {
  if (!isTuple(t)) throw new BeamError(atom("badarg"));
  return tuple(...t.elements, elem);
}

export function p_erlang_insert_element_3(idx: BeamTerm, t: BeamTerm, val: BeamTerm): BeamTerm {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i > t.elements.length) throw new BeamError(atom("badarg"));
  const next = [...t.elements];
  next.splice(i, 0, val);
  return tuple(...next);
}

export function p_erlang_delete_element_2(idx: BeamTerm, t: BeamTerm): BeamTerm {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
  const next = [...t.elements];
  next.splice(i, 1);
  return tuple(...next);
}

export function p_erlang_make_tuple_2(arity: BeamTerm, initVal: BeamTerm): BeamTerm {
  if (!isInteger(arity)) throw new BeamError(atom("badarg"));
  const n = Number(arity);
  if (n < 0) throw new BeamError(atom("badarg"));
  return tuple(...new Array<BeamTerm>(n).fill(initVal));
}

export function p_erlang_make_tuple_3(
  arity: BeamTerm,
  defaultVal: BeamTerm,
  initList: BeamTerm
): BeamTerm {
  if (!isInteger(arity)) throw new BeamError(atom("badarg"));
  const n = Number(arity);
  if (n < 0) throw new BeamError(atom("badarg"));
  const arr = new Array<BeamTerm>(n).fill(defaultVal);
  let pairs: BeamTerm[];
  try {
    pairs = listToArray(initList);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  for (const pair of pairs) {
    if (!isTuple(pair) || pair.elements.length !== 2 || !isInteger(pair.elements[0])) {
      throw new BeamError(atom("badarg"));
    }
    const pos = Number(pair.elements[0]) - 1;
    if (pos < 0 || pos >= n) throw new BeamError(atom("badarg"));
    arr[pos] = pair.elements[1];
  }
  return tuple(...arr);
}

export function p_erlang_list_to_tuple_1(l: BeamTerm): BeamTerm {
  try {
    return tuple(...listToArray(l));
  } catch {
    throw new BeamError(atom("badarg"));
  }
}

export function p_erlang_tuple_to_list_1(t: BeamTerm): BeamTerm {
  if (!isTuple(t)) throw new BeamError(atom("badarg"));
  return list(...t.elements);
}

export function p_erlang_map_size_1(m: BeamTerm): BeamTerm {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return m.entries.length;
}

export function p_erlang_map_get_2(k: BeamTerm, m: BeamTerm): BeamTerm {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  const v = mapGet(m, k);
  if (v === undefined) throw new BeamError(tuple(atom("badkey"), k, m));
  return v;
}

export const bif_erlang_hd_1: BeamFn = (_vm, _p, [a]) => p_erlang_hd_1(a);
export const bif_erlang_tl_1: BeamFn = (_vm, _p, [a]) => p_erlang_tl_1(a);
export const bif_erlang_length_1: BeamFn = (_vm, _p, [a]) => p_erlang_length_1(a);
export const bif_erlang_append_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_append_2(a, b);
export const bif_erlang_subtract_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_subtract_2(a, b);
export const bif_erlang_tuple_size_1: BeamFn = (_vm, _p, [a]) => p_erlang_tuple_size_1(a);
export const bif_erlang_size_1: BeamFn = (_vm, _p, [a]) => p_erlang_size_1(a);
export const bif_erlang_element_2: BeamFn = (_vm, _p, [idx, t]) => p_erlang_element_2(idx, t);
export const bif_erlang_setelement_3: BeamFn = (_vm, _p, [idx, t, val]) =>
  p_erlang_setelement_3(idx, t, val);
export const bif_erlang_append_element_2: BeamFn = (_vm, _p, [t, el]) =>
  p_erlang_append_element_2(t, el);
export const bif_erlang_insert_element_3: BeamFn = (_vm, _p, [idx, t, val]) =>
  p_erlang_insert_element_3(idx, t, val);
export const bif_erlang_delete_element_2: BeamFn = (_vm, _p, [idx, t]) =>
  p_erlang_delete_element_2(idx, t);
export const bif_erlang_make_tuple_2: BeamFn = (_vm, _p, [a, v]) => p_erlang_make_tuple_2(a, v);
export const bif_erlang_make_tuple_3: BeamFn = (_vm, _p, [a, d, l]) =>
  p_erlang_make_tuple_3(a, d, l);
export const bif_erlang_list_to_tuple_1: BeamFn = (_vm, _p, [l]) => p_erlang_list_to_tuple_1(l);
export const bif_erlang_tuple_to_list_1: BeamFn = (_vm, _p, [t]) => p_erlang_tuple_to_list_1(t);
export const bif_erlang_map_size_1: BeamFn = (_vm, _p, [m]) => p_erlang_map_size_1(m);
export const bif_erlang_map_get_2: BeamFn = (_vm, _p, [k, m]) => p_erlang_map_get_2(k, m);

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

export const bif_erlang_hd_1: BeamFn = (_vm, _p, [a]) => {
  if (!isCons(a)) throw new BeamError(atom("badarg"));
  return a.head;
};

export const bif_erlang_tl_1: BeamFn = (_vm, _p, [a]) => {
  if (!isCons(a)) throw new BeamError(atom("badarg"));
  return a.tail;
};

export const bif_erlang_length_1: BeamFn = (_vm, _p, [a]) => {
  let len = 0;
  let cur = a;
  while (isCons(cur)) {
    len++;
    cur = cur.tail;
  }
  if (!isNil(cur)) throw new BeamError(atom("badarg"));
  return len;
};

export const bif_erlang_append_2: BeamFn = (_vm, _p, [a, b]) => {
  try {
    return listAppend(a, b);
  } catch {
    throw new BeamError(atom("badarg"));
  }
};

export const bif_erlang_subtract_2: BeamFn = (_vm, _p, [a, b]) => {
  try {
    return listSubtract(a, b);
  } catch {
    throw new BeamError(atom("badarg"));
  }
};

export const bif_erlang_tuple_size_1: BeamFn = (_vm, _p, [a]) => {
  if (!isTuple(a)) throw new BeamError(atom("badarg"));
  return a.elements.length;
};

export const bif_erlang_size_1: BeamFn = (_vm, _p, [a]) => {
  if (isTuple(a)) return a.elements.length;
  if (isBitstring(a)) return Math.floor(bitSize(a) / 8);
  throw new BeamError(atom("badarg"));
};

export const bif_erlang_element_2: BeamFn = (_vm, _p, [idx, t]) => {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
  return t.elements[i];
};

export const bif_erlang_setelement_3: BeamFn = (_vm, _p, [idx, t, val]) => {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
  return tuple(...t.elements.with(i, val));
};

export const bif_erlang_append_element_2: BeamFn = (_vm, _p, [t, elem]) => {
  if (!isTuple(t)) throw new BeamError(atom("badarg"));
  return tuple(...t.elements, elem);
};

export const bif_erlang_insert_element_3: BeamFn = (_vm, _p, [idx, t, val]) => {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i > t.elements.length) throw new BeamError(atom("badarg"));
  const next = [...t.elements];
  next.splice(i, 0, val);
  return tuple(...next);
};

export const bif_erlang_delete_element_2: BeamFn = (_vm, _p, [idx, t]) => {
  if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
  const i = Number(idx) - 1;
  if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
  const next = [...t.elements];
  next.splice(i, 1);
  return tuple(...next);
};

export const bif_erlang_make_tuple_2: BeamFn = (_vm, _p, [arity, initVal]) => {
  if (!isInteger(arity)) throw new BeamError(atom("badarg"));
  const n = Number(arity);
  if (n < 0) throw new BeamError(atom("badarg"));
  return tuple(...new Array<BeamTerm>(n).fill(initVal));
};

export const bif_erlang_make_tuple_3: BeamFn = (_vm, _p, [arity, defaultVal, initList]) => {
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
};

export const bif_erlang_list_to_tuple_1: BeamFn = (_vm, _p, [l]) => {
  try {
    return tuple(...listToArray(l));
  } catch {
    throw new BeamError(atom("badarg"));
  }
};

export const bif_erlang_tuple_to_list_1: BeamFn = (_vm, _p, [t]) => {
  if (!isTuple(t)) throw new BeamError(atom("badarg"));
  return list(...t.elements);
};

export const bif_erlang_map_size_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return m.entries.length;
};

export const bif_erlang_map_get_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  const v = mapGet(m, k);
  if (v === undefined) throw new BeamError(tuple(atom("badkey"), k, m));
  return v;
};

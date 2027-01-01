import {
  ATOM_FALSE,
  ATOM_TRUE,
  BeamMap,
  BeamTerm,
  atom,
  beamMap,
  binary,
  binaryFromString,
  binaryToString,
  compareTerm,
  cons,
  eq,
  eqExact,
  float,
  formatTerm,
  isAtom,
  isBinary,
  isBoolean,
  isCons,
  isFloat,
  isFun,
  isInteger,
  isList,
  isMap,
  isNil,
  isNumber,
  isPid,
  isRef,
  isTuple,
  list,
  listToArray,
  mapGet,
  mapHasKey,
  mapPut,
  mapRemove,
  normalizeInt,
  toBigInt,
  toNumber,
  tuple
} from "./terms.js";
import { BeamError, BeamFn, BeamVM } from "./vm.js";

function boolAtom(v: boolean): BeamTerm {
  return v ? ATOM_TRUE : ATOM_FALSE;
}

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

function flattenIolist(term: BeamTerm, out: number[]): void {
  if (isInteger(term)) {
    out.push(Number(term) & 0xff);
    return;
  }
  if (isBinary(term)) {
    for (let i = 0; i < term.bytes.length; i++) out.push(term.bytes[i]);
    return;
  }
  if (isNil(term)) return;
  if (isCons(term)) {
    flattenIolist(term.head, out);
    flattenIolist(term.tail, out);
    return;
  }
  throw new BeamError(atom("badarg"));
}

// ---- Individual tree-shakeable :erlang BIF exports ----

export const bif_erlang_add_1: BeamFn = (_vm, _p, [a]) => {
  if (!isNumber(a)) throw new BeamError(atom("badarith"));
  return a;
};

export const bif_erlang_sub_1: BeamFn = (_vm, _p, [a]) => {
  if (isInteger(a)) return normalizeInt(-toBigInt(a));
  if (isFloat(a)) return float(-a.value);
  throw new BeamError(atom("badarith"));
};

export const bif_erlang_add_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) return normalizeInt(toBigInt(a) + toBigInt(b));
  return float(toNumber(a) + toNumber(b));
};

export const bif_erlang_sub_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) return normalizeInt(toBigInt(a) - toBigInt(b));
  return float(toNumber(a) - toNumber(b));
};

export const bif_erlang_mul_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) return normalizeInt(toBigInt(a) * toBigInt(b));
  return float(toNumber(a) * toNumber(b));
};

export const bif_erlang_divf_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  const nb = toNumber(b);
  if (nb === 0) throw new BeamError(atom("badarith"));
  return float(toNumber(a) / nb);
};

export const bif_erlang_div_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const bb = toBigInt(b);
  if (bb === 0n) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) / bb);
};

export const bif_erlang_rem_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const bb = toBigInt(b);
  if (bb === 0n) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) % bb);
};

export const bif_erlang_abs_1: BeamFn = (_vm, _p, [a]) => {
  if (isInteger(a)) {
    const b = toBigInt(a);
    return normalizeInt(b < 0n ? -b : b);
  }
  if (isFloat(a)) return float(Math.abs(a.value));
  throw new BeamError(atom("badarg"));
};

export const bif_erlang_band_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) & toBigInt(b));
};

export const bif_erlang_bor_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) | toBigInt(b));
};

export const bif_erlang_bxor_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) ^ toBigInt(b));
};

export const bif_erlang_bsl_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) << toBigInt(b));
};

export const bif_erlang_bsr_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) >> toBigInt(b));
};

export const bif_erlang_bnot_1: BeamFn = (_vm, _p, [a]) => {
  if (!isInteger(a)) throw new BeamError(atom("badarith"));
  return normalizeInt(~toBigInt(a));
};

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

export const bif_erlang_is_atom_1: BeamFn = (_vm, _p, [a]) => boolAtom(isAtom(a));
export const bif_erlang_is_boolean_1: BeamFn = (_vm, _p, [a]) => boolAtom(isBoolean(a));
export const bif_erlang_is_integer_1: BeamFn = (_vm, _p, [a]) => boolAtom(isInteger(a));
export const bif_erlang_is_float_1: BeamFn = (_vm, _p, [a]) => boolAtom(isFloat(a));
export const bif_erlang_is_number_1: BeamFn = (_vm, _p, [a]) => boolAtom(isNumber(a));
export const bif_erlang_is_tuple_1: BeamFn = (_vm, _p, [a]) => boolAtom(isTuple(a));
export const bif_erlang_is_list_1: BeamFn = (_vm, _p, [a]) => boolAtom(isList(a));
export const bif_erlang_is_binary_1: BeamFn = (_vm, _p, [a]) => boolAtom(isBinary(a));
export const bif_erlang_is_bitstring_1: BeamFn = (_vm, _p, [a]) => boolAtom(isBinary(a));
export const bif_erlang_is_map_1: BeamFn = (_vm, _p, [a]) => boolAtom(isMap(a));
export const bif_erlang_is_pid_1: BeamFn = (_vm, _p, [a]) => boolAtom(isPid(a));
export const bif_erlang_is_reference_1: BeamFn = (_vm, _p, [a]) => boolAtom(isRef(a));
export const bif_erlang_is_function_1: BeamFn = (_vm, _p, [a]) => boolAtom(isFun(a));
export const bif_erlang_is_function_2: BeamFn = (_vm, _p, [a, n]) =>
  boolAtom(isFun(a) && isInteger(n) && a.arity === Number(n));

export const bif_erlang_hd_1: BeamFn = (_vm, _p, [a]) => {
  if (!isCons(a)) throw new BeamError(atom("badarg"));
  return a.head;
};

export const bif_erlang_tl_1: BeamFn = (_vm, _p, [a]) => {
  if (!isCons(a)) throw new BeamError(atom("badarg"));
  return a.tail;
};

export const bif_erlang_length_1: BeamFn = (_vm, _p, [a]) => listToArray(a).length;
export const bif_erlang_append_2: BeamFn = (_vm, _p, [a, b]) => listAppend(a, b);
export const bif_erlang_subtract_2: BeamFn = (_vm, _p, [a, b]) => listSubtract(a, b);

export const bif_erlang_tuple_size_1: BeamFn = (_vm, _p, [a]) => {
  if (!isTuple(a)) throw new BeamError(atom("badarg"));
  return a.elements.length;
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
  const next = [...t.elements];
  next[i] = val;
  return tuple(...next);
};

export const bif_erlang_list_to_tuple_1: BeamFn = (_vm, _p, [l]) => tuple(...listToArray(l));

export const bif_erlang_tuple_to_list_1: BeamFn = (_vm, _p, [t]) => {
  if (!isTuple(t)) throw new BeamError(atom("badarg"));
  return list(...t.elements);
};

export const bif_erlang_map_size_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return m.entries.length;
};

export const bif_erlang_map_get_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  const v = mapGet(m, k);
  if (v === undefined) throw new BeamError(tuple(atom("badkey"), k));
  return v;
};

export const bif_erlang_is_map_key_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return boolAtom(mapHasKey(m, k));
};

export const bif_erlang_byte_size_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return b.bytes.length;
};

export const bif_erlang_bit_size_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return b.bytes.length * 8;
};

export const bif_erlang_iolist_to_binary_1: BeamFn = (_vm, _p, [io]) => {
  const bytes: number[] = [];
  flattenIolist(io, bytes);
  return binary(bytes);
};

export const bif_erlang_integer_to_binary_1: BeamFn = (_vm, _p, [n]) => {
  if (!isInteger(n)) throw new BeamError(atom("badarg"));
  return binaryFromString(String(n));
};

export const bif_erlang_binary_to_integer_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  const s = binaryToString(b).trim();
  if (!/^-?\d+$/.test(s)) throw new BeamError(atom("badarg"));
  return normalizeInt(BigInt(s));
};

export const bif_erlang_float_to_binary_1: BeamFn = (_vm, _p, [f]) => {
  if (!isFloat(f)) throw new BeamError(atom("badarg"));
  return binaryFromString(String(f.value));
};

export const bif_erlang_atom_to_binary_1: BeamFn = (_vm, _p, [a]) => {
  if (!isAtom(a)) throw new BeamError(atom("badarg"));
  return binaryFromString(a.name);
};

export const bif_erlang_atom_to_binary_2: BeamFn = bif_erlang_atom_to_binary_1;

export const bif_erlang_binary_to_atom_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return atom(binaryToString(b));
};

export const bif_erlang_binary_to_atom_2: BeamFn = bif_erlang_binary_to_atom_1;

export const bif_erlang_binary_to_list_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return list(...Array.from(b.bytes));
};

export const bif_erlang_list_to_binary_1: BeamFn = (_vm, _p, [l]) => {
  const bytes: number[] = [];
  flattenIolist(l, bytes);
  return binary(bytes);
};

export const bif_erlang_self_0: BeamFn = (_vm, proc) => proc.pid;
export const bif_erlang_make_ref_0: BeamFn = (vm) => vm.scheduler.makeRef();

export const bif_erlang_send_2: BeamFn = (vm, _proc, [pid, msg]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  return vm.scheduler.send(pid, msg);
};

export const bif_erlang_bang_2: BeamFn = bif_erlang_send_2;

export const bif_erlang_spawn_1: BeamFn = (vm, _proc, [fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  return vm.scheduler.spawn((childProc) => vm.callFun(childProc, fun, []));
};

export const bif_erlang_spawn_3: BeamFn = (vm, _proc, [mod, fn, argsList]) => {
  if (!isAtom(mod) || !isAtom(fn)) throw new BeamError(atom("badarg"));
  const args = listToArray(argsList);
  return vm.scheduler.spawn((childProc) =>
    vm.call(childProc, mod.name, fn.name, args.length, args)
  );
};

export const bif_erlang_apply_2: BeamFn = (vm, proc, [fun, argsList]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  return vm.callFun(proc, fun, listToArray(argsList));
};

export const bif_erlang_apply_3: BeamFn = (vm, proc, [mod, fn, argsList]) => {
  if (!isAtom(mod) || !isAtom(fn)) throw new BeamError(atom("badarg"));
  return vm.apply(proc, mod.name, fn.name, argsList);
};

export const bif_erlang_error_1: BeamFn = (_vm, _p, [reason]) => {
  throw new BeamError(reason, `BEAM error: ${formatTerm(reason)}`);
};

export const bif_erlang_error_2: BeamFn = (_vm, _p, [reason, args]) => {
  throw new BeamError(reason, `BEAM error: ${formatTerm(reason)} with ${formatTerm(args)}`);
};

export const bif_erlang_throw_1: BeamFn = (_vm, _p, [val]) => {
  throw new BeamError(val, `BEAM throw: ${formatTerm(val)}`);
};

export const bif_erlang_exit_1: BeamFn = (_vm, _p, [reason]) => {
  throw new BeamError(reason, `BEAM exit: ${formatTerm(reason)}`);
};

export const bif_erlang_raise_2: BeamFn = (_vm, _p, [_stack, reason]) => {
  throw new BeamError(reason, `BEAM raise: ${formatTerm(reason)}`);
};

export const bif_erlang_max_2: BeamFn = (_vm, _p, [a, b]) =>
  compareTerm(a, b) >= 0 ? a : b;

export const bif_erlang_min_2: BeamFn = (_vm, _p, [a, b]) =>
  compareTerm(a, b) <= 0 ? a : b;

// ---- Individual tree-shakeable :maps BIF exports ----

export const bif_maps_new_0: BeamFn = () => beamMap([]);

export const bif_maps_size_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return m.entries.length;
};

export const bif_maps_get_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  const v = mapGet(m, k);
  if (v === undefined) throw new BeamError(tuple(atom("badkey"), k));
  return v;
};

export const bif_maps_get_3: BeamFn = (_vm, _p, [k, m, def]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  const v = mapGet(m, k);
  return v === undefined ? def : v;
};

export const bif_maps_find_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  const v = mapGet(m, k);
  return v === undefined ? atom("error") : tuple(atom("ok"), v);
};

export const bif_maps_is_key_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return boolAtom(mapHasKey(m, k));
};

export const bif_maps_put_3: BeamFn = (_vm, _p, [k, v, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return mapPut(m, k, v);
};

export const bif_maps_remove_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return mapRemove(m, k);
};

export const bif_maps_keys_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return list(...m.entries.map(([k]) => k));
};

export const bif_maps_values_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return list(...m.entries.map(([, v]) => v));
};

export const bif_maps_to_list_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return list(...m.entries.map(([k, v]) => tuple(k, v)));
};

export const bif_maps_from_list_1: BeamFn = (_vm, _p, [l]) => {
  const items = listToArray(l);
  const entries: [BeamTerm, BeamTerm][] = items.map((it) => {
    if (!isTuple(it) || it.elements.length !== 2) {
      throw new BeamError(atom("badarg"));
    }
    return [it.elements[0], it.elements[1]];
  });
  return beamMap(entries);
};

export const bif_maps_merge_2: BeamFn = (_vm, _p, [m1, m2]) => {
  if (!isMap(m1) || !isMap(m2)) throw new BeamError(atom("badmap"));
  let acc: BeamMap = m1;
  for (const [k, v] of m2.entries) {
    acc = mapPut(acc, k, v);
  }
  return acc;
};

// ---- Individual tree-shakeable :lists BIF exports ----

export const bif_lists_reverse_1: BeamFn = (_vm, _p, [l]) =>
  list(...listToArray(l).reverse());

export const bif_lists_reverse_2: BeamFn = (_vm, _p, [l, tail]) => {
  const arr = listToArray(l).reverse();
  let acc = tail;
  for (let i = arr.length - 1; i >= 0; i--) {
    acc = cons(arr[i], acc);
  }
  return acc;
};

export const bif_lists_append_2: BeamFn = (_vm, _p, [a, b]) => listAppend(a, b);

export const bif_lists_member_2: BeamFn = (_vm, _p, [elem, l]) => {
  const arr = listToArray(l);
  return boolAtom(arr.some((x) => eqExact(x, elem)));
};

export const bif_lists_map_2: BeamFn = async (vm, proc, [fun, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  const out: BeamTerm[] = [];
  for (const item of arr) {
    out.push(await vm.callFun(proc, fun, [item]));
  }
  return list(...out);
};

export const bif_lists_filter_2: BeamFn = async (vm, proc, [fun, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  const out: BeamTerm[] = [];
  for (const item of arr) {
    const res = await vm.callFun(proc, fun, [item]);
    if (res === ATOM_TRUE) out.push(item);
  }
  return list(...out);
};

export const bif_lists_foldl_3: BeamFn = async (vm, proc, [fun, acc0, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  let acc = acc0;
  for (const item of arr) {
    acc = await vm.callFun(proc, fun, [item, acc]);
  }
  return acc;
};

// ---- Individual tree-shakeable :binary BIF exports ----

export const bif_binary_part_3: BeamFn = (_vm, _p, [b, pos, len]) => {
  if (!isBinary(b) || !isInteger(pos) || !isInteger(len)) {
    throw new BeamError(atom("badarg"));
  }
  const p = Number(pos);
  const l = Number(len);
  return binary(b.bytes.slice(p, p + l));
};

export const bif_binary_split_2: BeamFn = (_vm, _p, [subject, pattern]) => {
  if (!isBinary(subject) || !isBinary(pattern)) {
    throw new BeamError(atom("badarg"));
  }
  const s = binaryToString(subject);
  const p = binaryToString(pattern);
  const idx = s.indexOf(p);
  if (idx < 0) return list(subject);
  return list(
    binaryFromString(s.slice(0, idx)),
    binaryFromString(s.slice(idx + p.length))
  );
};

export const bif_binary_split_3: BeamFn = (_vm, _p, [subject, pattern, opts]) => {
  if (!isBinary(subject) || !isBinary(pattern)) {
    throw new BeamError(atom("badarg"));
  }
  const s = binaryToString(subject);
  const p = binaryToString(pattern);
  const optList = listToArray(opts);
  const isGlobal = optList.some((o) => isAtom(o) && o.name === "global");
  if (!isGlobal) {
    return bif_binary_split_2(_vm, _p, [subject, pattern]);
  }
  return list(...s.split(p).map(binaryFromString));
};

export const bif_binary_replace_3: BeamFn = (_vm, _p, [subject, pattern, replacement]) => {
  if (!isBinary(subject) || !isBinary(pattern) || !isBinary(replacement)) {
    throw new BeamError(atom("badarg"));
  }
  const s = binaryToString(subject);
  const p = binaryToString(pattern);
  const r = binaryToString(replacement);
  return binaryFromString(s.replace(p, r));
};

export const bif_binary_replace_4: BeamFn = (_vm, _p, [subject, pattern, replacement, opts]) => {
  if (!isBinary(subject) || !isBinary(pattern) || !isBinary(replacement)) {
    throw new BeamError(atom("badarg"));
  }
  const s = binaryToString(subject);
  const p = binaryToString(pattern);
  const r = binaryToString(replacement);
  const optList = listToArray(opts);
  const isGlobal = optList.some((o) => isAtom(o) && o.name === "global");
  return binaryFromString(isGlobal ? s.split(p).join(r) : s.replace(p, r));
};

// ---- Individual tree-shakeable :string BIF exports ----

export const bif_string_trim_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).trim());
};

export const bif_string_lowercase_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).toLowerCase());
};

export const bif_string_find_2: BeamFn = (_vm, _p, [subject, pattern]) => {
  if (!isBinary(subject) || !isBinary(pattern)) throw new BeamError(atom("badarg"));
  const s = binaryToString(subject);
  const p = binaryToString(pattern);
  const idx = s.indexOf(p);
  if (idx < 0) return atom("nomatch");
  return binaryFromString(s.slice(idx));
};

// ---- Full registration helper (for createVM()) ----

export function registerCoreBifs(vm: BeamVM): void {
  vm.registerModule("erlang", {
    "+/1": bif_erlang_add_1,
    "-/1": bif_erlang_sub_1,
    "+/2": bif_erlang_add_2,
    "-/2": bif_erlang_sub_2,
    "*/2": bif_erlang_mul_2,
    "//2": bif_erlang_divf_2,
    "div/2": bif_erlang_div_2,
    "rem/2": bif_erlang_rem_2,
    "abs/1": bif_erlang_abs_1,
    "band/2": bif_erlang_band_2,
    "bor/2": bif_erlang_bor_2,
    "bxor/2": bif_erlang_bxor_2,
    "bsl/2": bif_erlang_bsl_2,
    "bsr/2": bif_erlang_bsr_2,
    "bnot/1": bif_erlang_bnot_1,
    "==/2": bif_erlang_eq_2,
    "/=/2": bif_erlang_ne_2,
    "=:=/2": bif_erlang_eqx_2,
    "=/=/2": bif_erlang_nex_2,
    "</2": bif_erlang_lt_2,
    "=</2": bif_erlang_le_2,
    ">/2": bif_erlang_gt_2,
    ">=/2": bif_erlang_ge_2,
    "not/1": bif_erlang_not_1,
    "and/2": bif_erlang_and_2,
    "or/2": bif_erlang_or_2,
    "xor/2": bif_erlang_xor_2,
    "is_atom/1": bif_erlang_is_atom_1,
    "is_boolean/1": bif_erlang_is_boolean_1,
    "is_integer/1": bif_erlang_is_integer_1,
    "is_float/1": bif_erlang_is_float_1,
    "is_number/1": bif_erlang_is_number_1,
    "is_tuple/1": bif_erlang_is_tuple_1,
    "is_list/1": bif_erlang_is_list_1,
    "is_binary/1": bif_erlang_is_binary_1,
    "is_bitstring/1": bif_erlang_is_bitstring_1,
    "is_map/1": bif_erlang_is_map_1,
    "is_pid/1": bif_erlang_is_pid_1,
    "is_reference/1": bif_erlang_is_reference_1,
    "is_function/1": bif_erlang_is_function_1,
    "is_function/2": bif_erlang_is_function_2,
    "hd/1": bif_erlang_hd_1,
    "tl/1": bif_erlang_tl_1,
    "length/1": bif_erlang_length_1,
    "++/2": bif_erlang_append_2,
    "--/2": bif_erlang_subtract_2,
    "tuple_size/1": bif_erlang_tuple_size_1,
    "element/2": bif_erlang_element_2,
    "setelement/3": bif_erlang_setelement_3,
    "list_to_tuple/1": bif_erlang_list_to_tuple_1,
    "tuple_to_list/1": bif_erlang_tuple_to_list_1,
    "map_size/1": bif_erlang_map_size_1,
    "map_get/2": bif_erlang_map_get_2,
    "is_map_key/2": bif_erlang_is_map_key_2,
    "byte_size/1": bif_erlang_byte_size_1,
    "bit_size/1": bif_erlang_bit_size_1,
    "iolist_to_binary/1": bif_erlang_iolist_to_binary_1,
    "integer_to_binary/1": bif_erlang_integer_to_binary_1,
    "binary_to_integer/1": bif_erlang_binary_to_integer_1,
    "float_to_binary/1": bif_erlang_float_to_binary_1,
    "atom_to_binary/1": bif_erlang_atom_to_binary_1,
    "atom_to_binary/2": bif_erlang_atom_to_binary_2,
    "binary_to_atom/1": bif_erlang_binary_to_atom_1,
    "binary_to_atom/2": bif_erlang_binary_to_atom_2,
    "binary_to_list/1": bif_erlang_binary_to_list_1,
    "list_to_binary/1": bif_erlang_list_to_binary_1,
    "self/0": bif_erlang_self_0,
    "make_ref/0": bif_erlang_make_ref_0,
    "send/2": bif_erlang_send_2,
    "!/2": bif_erlang_bang_2,
    "spawn/1": bif_erlang_spawn_1,
    "spawn/3": bif_erlang_spawn_3,
    "apply/2": bif_erlang_apply_2,
    "apply/3": bif_erlang_apply_3,
    "error/1": bif_erlang_error_1,
    "error/2": bif_erlang_error_2,
    "throw/1": bif_erlang_throw_1,
    "exit/1": bif_erlang_exit_1,
    "raise/2": bif_erlang_raise_2,
    "max/2": bif_erlang_max_2,
    "min/2": bif_erlang_min_2
  });

  vm.registerModule("maps", {
    "new/0": bif_maps_new_0,
    "size/1": bif_maps_size_1,
    "get/2": bif_maps_get_2,
    "get/3": bif_maps_get_3,
    "find/2": bif_maps_find_2,
    "is_key/2": bif_maps_is_key_2,
    "put/3": bif_maps_put_3,
    "remove/2": bif_maps_remove_2,
    "keys/1": bif_maps_keys_1,
    "values/1": bif_maps_values_1,
    "to_list/1": bif_maps_to_list_1,
    "from_list/1": bif_maps_from_list_1,
    "merge/2": bif_maps_merge_2
  });

  vm.registerModule("lists", {
    "reverse/1": bif_lists_reverse_1,
    "reverse/2": bif_lists_reverse_2,
    "append/2": bif_lists_append_2,
    "member/2": bif_lists_member_2,
    "map/2": bif_lists_map_2,
    "filter/2": bif_lists_filter_2,
    "foldl/3": bif_lists_foldl_3
  });

  vm.registerModule("binary", {
    "part/3": bif_binary_part_3,
    "split/2": bif_binary_split_2,
    "split/3": bif_binary_split_3,
    "replace/3": bif_binary_replace_3,
    "replace/4": bif_binary_replace_4
  });

  vm.registerModule("string", {
    "trim/1": bif_string_trim_1,
    "lowercase/1": bif_string_lowercase_1,
    "find/2": bif_string_find_2
  });
}

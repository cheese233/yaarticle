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
  eqExact,
  float,
  isAtom,
  isBinary,
  isCons,
  isFun,
  isInteger,
  isMap,
  isNil,
  isNumber,
  isTuple,
  list,
  listToArray,
  mapGet,
  mapHasKey,
  mapPut,
  mapRemove,
  toNumber,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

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

// ---- :maps BIF exports ----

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

export const bif_maps_update_3: BeamFn = (_vm, _p, [k, v, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  if (!mapHasKey(m, k)) throw new BeamError(tuple(atom("badkey"), k));
  return mapPut(m, k, v);
};

export const bif_maps_remove_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  return mapRemove(m, k);
};

export const bif_maps_take_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(atom("badmap"));
  const v = mapGet(m, k);
  if (v === undefined) return atom("error");
  return tuple(v, mapRemove(m, k));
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

// ---- :lists BIF exports ----

export const bif_lists_reverse_1: BeamFn = (_vm, _p, [l]) =>
  list(...listToArray(l).toReversed());

export const bif_lists_reverse_2: BeamFn = (_vm, _p, [l, tail]) => {
  const arr = listToArray(l).toReversed();
  let acc = tail;
  for (let i = arr.length - 1; i >= 0; i--) {
    acc = cons(arr[i], acc);
  }
  return acc;
};

export const bif_lists_append_1: BeamFn = (_vm, _p, [listOfLists]) => {
  const outer = listToArray(listOfLists);
  let acc: BeamTerm = list();
  for (let i = outer.length - 1; i >= 0; i--) {
    acc = listAppend(outer[i], acc);
  }
  return acc;
};

export const bif_lists_append_2: BeamFn = (_vm, _p, [a, b]) => listAppend(a, b);

export const bif_lists_member_2: BeamFn = (_vm, _p, [elem, l]) => {
  const arr = listToArray(l);
  return boolAtom(arr.some((x) => eqExact(x, elem)));
};

export const bif_lists_keyfind_3: BeamFn = (_vm, _p, [key, nTerm, l]) => {
  if (!isInteger(nTerm)) throw new BeamError(atom("badarg"));
  const idx = Number(nTerm) - 1;
  if (idx < 0) throw new BeamError(atom("badarg"));
  for (const item of listToArray(l)) {
    if (isTuple(item) && idx < item.elements.length && eqExact(item.elements[idx], key)) {
      return item;
    }
  }
  return ATOM_FALSE;
};

export const bif_lists_keymember_3: BeamFn = (vm, proc, args) => {
  const found = bif_lists_keyfind_3(vm, proc, args);
  return found === ATOM_FALSE ? ATOM_FALSE : ATOM_TRUE;
};

export const bif_lists_keysearch_3: BeamFn = (vm, proc, args) => {
  const found = bif_lists_keyfind_3(vm, proc, args) as BeamTerm;
  return found === ATOM_FALSE ? ATOM_FALSE : tuple(atom("value"), found);
};

export const bif_lists_sort_1: BeamFn = (_vm, _p, [l]) => {
  return list(...listToArray(l).toSorted(compareTerm));
};

export const bif_lists_flatten_1: BeamFn = (_vm, _p, [l]) => {
  const out: BeamTerm[] = [];
  const walk = (term: BeamTerm) => {
    if (isNil(term)) return;
    if (isCons(term)) {
      walk(term.head);
      walk(term.tail);
      return;
    }
    out.push(term);
  };
  walk(l);
  return list(...out);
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

export const bif_lists_foldr_3: BeamFn = async (vm, proc, [fun, acc0, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  let acc = acc0;
  for (let i = arr.length - 1; i >= 0; i--) {
    acc = await vm.callFun(proc, fun, [arr[i], acc]);
  }
  return acc;
};

// ---- :binary BIF exports ----

export const bif_binary_part_3: BeamFn = (_vm, _p, [b, pos, len]) => {
  if (!isBinary(b) || !isInteger(pos) || !isInteger(len)) {
    throw new BeamError(atom("badarg"));
  }
  const p = Number(pos);
  const l = Number(len);
  const start = l >= 0 ? p : p + l;
  const end = l >= 0 ? p + l : p;
  if (start < 0 || end < 0 || start > b.bytes.length || end > b.bytes.length) {
    throw new BeamError(atom("badarg"));
  }
  return binary(b.bytes.slice(start, end));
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

export const bif_binary_match_2: BeamFn = (_vm, _p, [subject, pattern]) => {
  if (!isBinary(subject) || !isBinary(pattern)) throw new BeamError(atom("badarg"));
  const sub = subject.bytes;
  const pat = pattern.bytes;
  if (pat.length === 0) throw new BeamError(atom("badarg"));
  outer: for (let i = 0; i <= sub.length - pat.length; i++) {
    for (let j = 0; j < pat.length; j++) {
      if (sub[i + j] !== pat[j]) continue outer;
    }
    return tuple(i, pat.length);
  }
  return atom("nomatch");
};

export const bif_binary_copy_2: BeamFn = (_vm, _p, [b, n]) => {
  if (!isBinary(b) || !isInteger(n) || Number(n) < 0) throw new BeamError(atom("badarg"));
  const count = Number(n);
  const out = new Uint8Array(b.bytes.length * count);
  for (let i = 0; i < count; i++) out.set(b.bytes, i * b.bytes.length);
  return binary(out);
};

// ---- :string BIF exports ----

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

// ---- :math BIF exports (used by Kernel **/2 etc.) ----

export const bif_math_pow_2: BeamFn = (_vm, _p, [base, exp]) => {
  if (!isNumber(base) || !isNumber(exp)) throw new BeamError(atom("badarith"));
  const res = Math.pow(toNumber(base), toNumber(exp));
  if (!Number.isFinite(res)) throw new BeamError(atom("badarith"));
  return float(res);
};

// ---- :unicode BIF exports ----

export const bif_unicode_characters_to_binary_1: BeamFn = (_vm, _p, [data]) => {
  const parts: string[] = [];
  const walk = (t: BeamTerm): void => {
    if (isBinary(t)) {
      parts.push(binaryToString(t));
      return;
    }
    if (isInteger(t)) {
      const cp = Number(t);
      if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        throw new BeamError(atom("badarg"));
      }
      parts.push(String.fromCodePoint(cp));
      return;
    }
    if (isNil(t)) return;
    if (isCons(t)) {
      walk(t.head);
      walk(t.tail);
      return;
    }
    throw new BeamError(atom("badarg"));
  };
  walk(data);
  return binaryFromString(parts.join(""));
};

export const bif_unicode_characters_to_list_1: BeamFn = (vm, proc, [data]) => {
  const bin = bif_unicode_characters_to_binary_1(vm, proc, [data]) as { bytes: Uint8Array };
  const str = new TextDecoder("utf-8").decode(bin.bytes);
  return list(...Array.from(str, (c) => c.codePointAt(0)!));
};

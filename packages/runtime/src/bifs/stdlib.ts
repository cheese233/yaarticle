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
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return m.entries.length;
};

export const bif_maps_get_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  const v = mapGet(m, k);
  if (v === undefined) throw new BeamError(tuple(atom("badkey"), k, m));
  return v;
};

export const bif_maps_get_3: BeamFn = (_vm, _p, [k, m, def]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  const v = mapGet(m, k);
  return v === undefined ? def : v;
};

export const bif_maps_find_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  const v = mapGet(m, k);
  return v === undefined ? atom("error") : tuple(atom("ok"), v);
};

export const bif_maps_is_key_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return boolAtom(mapHasKey(m, k));
};

export const bif_maps_put_3: BeamFn = (_vm, _p, [k, v, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return mapPut(m, k, v);
};

export const bif_maps_update_3: BeamFn = (_vm, _p, [k, v, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  if (!mapHasKey(m, k)) throw new BeamError(tuple(atom("badkey"), k, m));
  return mapPut(m, k, v);
};

export const bif_maps_remove_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return mapRemove(m, k);
};

export const bif_maps_take_2: BeamFn = (_vm, _p, [k, m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  const v = mapGet(m, k);
  if (v === undefined) return atom("error");
  return tuple(v, mapRemove(m, k));
};

export const bif_maps_keys_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return list(...m.entries.map(([k]) => k));
};

export const bif_maps_values_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
  return list(...m.entries.map(([, v]) => v));
};

export const bif_maps_to_list_1: BeamFn = (_vm, _p, [m]) => {
  if (!isMap(m)) throw new BeamError(tuple(atom("badmap"), m));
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
  if (!isMap(m1)) throw new BeamError(tuple(atom("badmap"), m1));
  if (!isMap(m2)) throw new BeamError(tuple(atom("badmap"), m2));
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

export const bif_lists_last_1: BeamFn = (_vm, _p, [l]) => {
  const arr = listToArray(l);
  if (arr.length === 0) throw new BeamError(atom("function_clause"));
  return arr[arr.length - 1];
};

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

export const bif_lists_map_2: BeamFn = (vm, proc, [fun, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  const out: BeamTerm[] = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [arr[i]]);
    if (r instanceof Promise) {
      return (async () => {
        out[i] = await r;
        for (let j = i + 1; j < arr.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [arr[j]]);
          out[j] = next instanceof Promise ? await next : next;
        }
        return list(...out);
      })();
    }
    out[i] = r;
  }
  return list(...out);
};

export const bif_lists_filter_2: BeamFn = (vm, proc, [fun, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  const out: BeamTerm[] = [];
  for (let i = 0; i < arr.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [arr[i]]);
    if (r instanceof Promise) {
      return (async () => {
        if ((await r) === ATOM_TRUE) out.push(arr[i]);
        for (let j = i + 1; j < arr.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [arr[j]]);
          const res = next instanceof Promise ? await next : next;
          if (res === ATOM_TRUE) out.push(arr[j]);
        }
        return list(...out);
      })();
    }
    if (r === ATOM_TRUE) out.push(arr[i]);
  }
  return list(...out);
};

export const bif_lists_foldl_3: BeamFn = (vm, proc, [fun, acc0, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  let acc = acc0;
  for (let i = 0; i < arr.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [arr[i], acc]);
    if (r instanceof Promise) {
      return (async () => {
        let a = await r;
        for (let j = i + 1; j < arr.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [arr[j], a]);
          a = next instanceof Promise ? await next : next;
        }
        return a;
      })();
    }
    acc = r;
  }
  return acc;
};

export const bif_lists_foldr_3: BeamFn = (vm, proc, [fun, acc0, l]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const arr = listToArray(l);
  let acc = acc0;
  for (let i = arr.length - 1; i >= 0; i--) {
    const r = vm.callFunMaybeAsync(proc, fun, [arr[i], acc]);
    if (r instanceof Promise) {
      return (async () => {
        let a = await r;
        for (let j = i - 1; j >= 0; j--) {
          const next = vm.callFunMaybeAsync(proc, fun, [arr[j], a]);
          a = next instanceof Promise ? await next : next;
        }
        return a;
      })();
    }
    acc = r;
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
  return binary(b.bytes.subarray(start, end));
};

function extractBytePatterns(patternTerm: BeamTerm): Uint8Array[] {
  // Unwrap compiled pattern {:__beam_cp__, patterns}
  if (
    isTuple(patternTerm) &&
    patternTerm.elements.length === 2 &&
    isAtom(patternTerm.elements[0]) &&
    patternTerm.elements[0].name === "__beam_cp__"
  ) {
    return extractBytePatterns(patternTerm.elements[1]);
  }
  if (isBinary(patternTerm)) {
    if (patternTerm.bytes.length === 0) throw new BeamError(atom("badarg"));
    return [patternTerm.bytes];
  }
  if (isCons(patternTerm)) {
    let items: BeamTerm[];
    try {
      items = listToArray(patternTerm);
    } catch {
      throw new BeamError(atom("badarg"));
    }
    if (items.length === 0) throw new BeamError(atom("badarg"));
    return items.map((p) => {
      if (!isBinary(p) || p.bytes.length === 0) throw new BeamError(atom("badarg"));
      return p.bytes;
    });
  }
  throw new BeamError(atom("badarg"));
}

export const bif_binary_compile_pattern_1: BeamFn = (_vm, _p, [pattern]) => {
  // Validate eagerly just like OTP :binary.compile_pattern/1
  extractBytePatterns(pattern);
  return tuple(atom("__beam_cp__"), pattern);
};

export const bif_binary_at_2: BeamFn = (_vm, _p, [b, pos]) => {
  if (!isBinary(b) || !isInteger(pos)) throw new BeamError(atom("badarg"));
  const idx = Number(pos);
  if (idx < 0 || idx >= b.bytes.length) throw new BeamError(atom("badarg"));
  return b.bytes[idx];
};

export const bif_binary_copy_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return binary(b.bytes.slice());
};

function findNextByteMatch(
  sub: Uint8Array,
  from: number,
  patterns: Uint8Array[]
): { pos: number; len: number } | null {
  let bestPos = -1;
  let bestLen = 0;
  for (const pat of patterns) {
    const maxStart = sub.length - pat.length;
    for (let i = from; i <= maxStart; i++) {
      if (bestPos >= 0 && i > bestPos) break;
      let matched = true;
      for (let j = 0; j < pat.length; j++) {
        if (sub[i + j] !== pat[j]) {
          matched = false;
          break;
        }
      }
      if (matched) {
        if (bestPos < 0 || i < bestPos || (i === bestPos && pat.length > bestLen)) {
          bestPos = i;
          bestLen = pat.length;
        }
        break;
      }
    }
  }
  return bestPos >= 0 ? { pos: bestPos, len: bestLen } : null;
}

export const bif_binary_split_2: BeamFn = (vm, proc, [subject, pattern]) => {
  return bif_binary_split_3(vm, proc, [subject, pattern, list()]);
};

export const bif_binary_split_3: BeamFn = (_vm, _p, [subject, pattern, opts]) => {
  if (!isBinary(subject)) throw new BeamError(atom("badarg"));
  const patterns = extractBytePatterns(pattern);
  let optList: BeamTerm[];
  try {
    optList = listToArray(opts);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  let isGlobal = false;
  let trim = false;
  let trimAll = false;
  for (const o of optList) {
    if (isAtom(o)) {
      if (o.name === "global") isGlobal = true;
      else if (o.name === "trim") trim = true;
      else if (o.name === "trim_all") trimAll = true;
      else throw new BeamError(atom("badarg"));
    } else {
      throw new BeamError(atom("badarg"));
    }
  }

  const sub = subject.bytes;
  const parts: Uint8Array[] = [];
  let cursor = 0;
  while (true) {
    const found = findNextByteMatch(sub, cursor, patterns);
    if (!found) {
      parts.push(sub.subarray(cursor));
      break;
    }
    parts.push(sub.subarray(cursor, found.pos));
    cursor = found.pos + found.len;
    if (!isGlobal) {
      parts.push(sub.subarray(cursor));
      break;
    }
  }

  let filtered = parts;
  if (trimAll) {
    filtered = parts.filter((p) => p.length > 0);
  } else if (trim) {
    let end = parts.length;
    while (end > 0 && parts[end - 1].length === 0) end--;
    filtered = parts.slice(0, end);
  }
  return list(...filtered.map((p) => binary(p)));
};

export const bif_binary_replace_3: BeamFn = (vm, proc, [subject, pattern, replacement]) => {
  return bif_binary_replace_4(vm, proc, [subject, pattern, replacement, list()]);
};

export const bif_binary_replace_4: BeamFn = (_vm, _p, [subject, pattern, replacement, opts]) => {
  if (!isBinary(subject) || !isBinary(replacement)) throw new BeamError(atom("badarg"));
  const patterns = extractBytePatterns(pattern);
  let optList: BeamTerm[];
  try {
    optList = listToArray(opts);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  let isGlobal = false;
  for (const o of optList) {
    if (isAtom(o) && o.name === "global") isGlobal = true;
    else throw new BeamError(atom("badarg"));
  }

  const sub = subject.bytes;
  const rep = replacement.bytes;
  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  let cursor = 0;

  while (true) {
    const found = findNextByteMatch(sub, cursor, patterns);
    if (!found) {
      const tail = sub.subarray(cursor);
      chunks.push(tail);
      totalLen += tail.length;
      break;
    }
    const pre = sub.subarray(cursor, found.pos);
    chunks.push(pre, rep);
    totalLen += pre.length + rep.length;
    cursor = found.pos + found.len;
    if (!isGlobal) {
      const tail = sub.subarray(cursor);
      chunks.push(tail);
      totalLen += tail.length;
      break;
    }
  }

  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return binary(out);
};

export const bif_binary_match_2: BeamFn = (_vm, _p, [subject, pattern]) => {
  if (!isBinary(subject)) throw new BeamError(atom("badarg"));
  const patterns = extractBytePatterns(pattern);
  const found = findNextByteMatch(subject.bytes, 0, patterns);
  if (!found) return atom("nomatch");
  return tuple(found.pos, found.len);
};

export const bif_binary_matches_2: BeamFn = (_vm, _p, [subject, pattern]) => {
  if (!isBinary(subject)) throw new BeamError(atom("badarg"));
  const patterns = extractBytePatterns(pattern);
  const out: BeamTerm[] = [];
  let cursor = 0;
  while (cursor <= subject.bytes.length) {
    const found = findNextByteMatch(subject.bytes, cursor, patterns);
    if (!found) break;
    out.push(tuple(found.pos, found.len));
    cursor = found.pos + found.len;
  }
  return list(...out);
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

// ---- :os BIF exports ----

export const bif_os_type_0: BeamFn = () => {
  const p =
    typeof globalThis !== "undefined" &&
    (globalThis as { process?: { platform?: string } }).process?.platform;
  if (p === "win32") return tuple(atom("win32"), atom("nt"));
  if (p === "darwin") return tuple(atom("unix"), atom("darwin"));
  return tuple(atom("unix"), atom("linux"));
};

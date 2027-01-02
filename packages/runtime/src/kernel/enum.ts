import {
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_TRUE,
  BeamBinary,
  BeamMap,
  BeamTerm,
  NIL,
  atom,
  binary,
  binaryFromString,
  binaryToString,
  bitSize,
  bitstring,
  cons,
  eq,
  isAtom,
  isBinary,
  isBitstring,
  isCons,
  isFun,
  isInteger,
  isList,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  makeFun,
  mapGet,
  mapPut,
  normalizeInt,
  toBigInt,
  toNumber,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { bif_Elixir_String_Chars_to_string_1 } from "./convert.js";

function toEnumerableArray(enumerable: BeamTerm): BeamTerm[] {
  if (isNil(enumerable)) return [];
  if (isCons(enumerable)) return listToArray(enumerable);
  if (isMap(enumerable)) {
    const st = mapGet(enumerable, atom("__struct__"));
    if (st && isAtom(st) && st.name === "Elixir.Range") {
      const f = toBigInt(mapGet(enumerable, atom("first")) as number);
      const l = toBigInt(mapGet(enumerable, atom("last")) as number);
      const sTerm = mapGet(enumerable, atom("step"));
      const s = sTerm !== undefined && isInteger(sTerm) ? toBigInt(sTerm) : f <= l ? 1n : -1n;
      const out: BeamTerm[] = [];
      if (s > 0n) {
        for (let i = f; i <= l; i += s) out.push(normalizeInt(i));
      } else if (s < 0n) {
        for (let i = f; i >= l; i += s) out.push(normalizeInt(i));
      }
      return out;
    }
    if (st && isAtom(st) && st.name === "Elixir.MapSet") {
      const inner = mapGet(enumerable, atom("map"));
      if (inner && isMap(inner)) return inner.entries.map(([k]) => k);
    }
    return enumerable.entries.map(([k, v]) => tuple(k, v));
  }
  throw new BeamError(atom("badarg"), "Enumerable protocol not implemented for term");
}

export const bif_Elixir_Enum_reduce_3: BeamFn = (vm, proc, [enumerable, acc0, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  let acc = acc0;
  for (let i = 0; i < items.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [items[i], acc]);
    if (r instanceof Promise) {
      return (async () => {
        let a = await r;
        for (let j = i + 1; j < items.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [items[j], a]);
          a = next instanceof Promise ? await next : next;
        }
        return a;
      })();
    }
    acc = r;
  }
  return acc;
};

export const bif_Elixir_Enum_map_2: BeamFn = (vm, proc, [enumerable, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  const out: BeamTerm[] = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [items[i]]);
    if (r instanceof Promise) {
      return (async () => {
        out[i] = await r;
        for (let j = i + 1; j < items.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [items[j]]);
          out[j] = next instanceof Promise ? await next : next;
        }
        return list(...out);
      })();
    }
    out[i] = r;
  }
  return list(...out);
};

export const bif_Elixir_Enum_each_2: BeamFn = (vm, proc, [enumerable, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  for (let i = 0; i < items.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [items[i]]);
    if (r instanceof Promise) {
      return (async () => {
        await r;
        for (let j = i + 1; j < items.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [items[j]]);
          if (next instanceof Promise) await next;
        }
        return atom("ok");
      })();
    }
  }
  return atom("ok");
};

export const bif_Elixir_Enum_to_list_1: BeamFn = (_vm, _p, [enumerable]) => {
  return list(...toEnumerableArray(enumerable));
};

export const bif_Elixir_Enum_reverse_1: BeamFn = (_vm, _p, [enumerable]) => {
  return list(...toEnumerableArray(enumerable).toReversed());
};

export const bif_Elixir_Enum_reverse_2: BeamFn = (_vm, _p, [enumerable, tail]) => {
  const rev = toEnumerableArray(enumerable).toReversed();
  let acc = tail;
  for (let i = rev.length - 1; i >= 0; i--) {
    acc = cons(rev[i], acc);
  }
  return acc;
};

export const bif_Elixir_Collectable_into_1: BeamFn = (vm, _proc, [collectable]) => {
  if (isList(collectable)) {
    const id = "__collect_list";
    if (!vm.hasFunction("__beam_collectable__", id, 3)) {
      vm.registerBif("__beam_collectable__", id, 3, (_v, _p, [acc, cmd, origCollectable]) => {
        if (
          isTuple(cmd) &&
          cmd.elements.length === 2 &&
          isAtom(cmd.elements[0]) &&
          cmd.elements[0].name === "cont"
        ) {
          return cons(cmd.elements[1], acc);
        }
        if (isAtom(cmd) && cmd.name === "done") {
          const prefix = listToArray(origCollectable);
          const rev = listToArray(acc).toReversed();
          return list(...prefix, ...rev);
        }
        return atom("ok");
      });
    }
    return tuple(NIL, makeFun("__beam_collectable__", id, 2, [collectable]));
  }

  if (isMap(collectable)) {
    const id = "__collect_map";
    if (!vm.hasFunction("__beam_collectable__", id, 2)) {
      vm.registerBif("__beam_collectable__", id, 2, (_v, _p, [acc, cmd]) => {
        if (
          isTuple(cmd) &&
          cmd.elements.length === 2 &&
          isAtom(cmd.elements[0]) &&
          cmd.elements[0].name === "cont"
        ) {
          const entry = cmd.elements[1];
          if (!isTuple(entry) || entry.elements.length !== 2) {
            throw new BeamError(atom("badarg"));
          }
          return mapPut(acc as BeamMap, entry.elements[0], entry.elements[1]);
        }
        if (isAtom(cmd) && cmd.name === "done") return acc;
        return atom("ok");
      });
    }
    return tuple(collectable, makeFun("__beam_collectable__", id, 2));
  }

  if (isBitstring(collectable)) {
    const id = "__collect_bin";
    if (!vm.hasFunction("__beam_collectable__", id, 3)) {
      vm.registerBif("__beam_collectable__", id, 3, (_v, _p, [acc, cmd, origCollectable]) => {
        if (
          isTuple(cmd) &&
          cmd.elements.length === 2 &&
          isAtom(cmd.elements[0]) &&
          cmd.elements[0].name === "cont"
        ) {
          const elem = cmd.elements[1];
          if (!isBitstring(elem)) throw new BeamError(atom("badarg"));
          return cons(elem, acc);
        }
        if (isAtom(cmd) && cmd.name === "done") {
          const parts = [
            origCollectable as BeamBinary,
            ...(listToArray(acc).toReversed() as BeamBinary[])
          ];
          let totalBits = 0;
          for (const p of parts) totalBits += bitSize(p);
          const out = new Uint8Array(Math.ceil(totalBits / 8));
          let bitPos = 0;
          for (const p of parts) {
            const pBits = bitSize(p);
            if ((bitPos & 7) === 0 && (pBits & 7) === 0) {
              out.set(p.bytes.subarray(0, pBits >> 3), bitPos >> 3);
              bitPos += pBits;
            } else {
              for (let i = 0; i < pBits; i++) {
                const bit = (p.bytes[i >> 3] >> (7 - (i & 7))) & 1;
                if (bit) out[bitPos >> 3] |= 1 << (7 - (bitPos & 7));
                bitPos++;
              }
            }
          }
          return (totalBits & 7) === 0 ? binary(out) : bitstring(out, totalBits);
        }
        return atom("ok");
      });
    }
    return tuple(NIL, makeFun("__beam_collectable__", id, 2, [collectable]));
  }

  throw new BeamError(atom("badarg"), "Collectable protocol not implemented for term");
};

export const bif_Elixir_Enum_take_2: BeamFn = (_vm, _p, [enumerable, amount]) => {
  if (!isInteger(amount)) throw new BeamError(atom("badarg"));
  const n = toNumber(amount);
  const items = toEnumerableArray(enumerable);
  if (n === 0) return NIL;
  if (n > 0) return list(...items.slice(0, n));
  return list(...items.slice(Math.max(0, items.length + n)));
};

export const bif_Elixir_Enum_at_2: BeamFn = (vm, proc, [enumerable, index]) => {
  return bif_Elixir_Enum_at_3(vm, proc, [enumerable, index, ATOM_NIL]);
};

export const bif_Elixir_Enum_at_3: BeamFn = (_vm, _p, [enumerable, index, def]) => {
  if (!isInteger(index)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  let idx = toNumber(index);
  if (idx < 0) idx = items.length + idx;
  if (idx < 0 || idx >= items.length) return def;
  return items[idx];
};

export const bif_Elixir_Enum_random_1: BeamFn = (_vm, _p, [enumerable]) => {
  const items = toEnumerableArray(enumerable);
  if (items.length === 0) throw new BeamError(atom("empty_error"), "empty enumerable");
  return items[Math.floor(Math.random() * items.length)];
};

export const bif_Elixir_Enum_slice_2: BeamFn = (_vm, _p, [enumerable, range]) => {
  const items = toEnumerableArray(enumerable);
  if (isMap(range)) {
    const st = mapGet(range, atom("__struct__"));
    if (st && isAtom(st) && st.name === "Elixir.Range") {
      const len = items.length;
      let first = toNumber(mapGet(range, atom("first")) as number);
      let last = toNumber(mapGet(range, atom("last")) as number);
      const stepTerm = mapGet(range, atom("step"));
      const step = stepTerm !== undefined && isInteger(stepTerm) ? toNumber(stepTerm) : first <= last ? 1 : -1;
      if (first < 0) first = Math.max(0, len + first);
      if (last < 0) last = len + last;
      if (step <= 0 || first >= len || last < first) return NIL;
      const clampedLast = Math.min(len - 1, last);
      const out: BeamTerm[] = [];
      for (let i = first; i <= clampedLast; i += step) {
        out.push(items[i]);
      }
      return list(...out);
    }
  }
  throw new BeamError(atom("badarg"));
};

export const bif_Elixir_Enum_reject_2: BeamFn = (vm, proc, [enumerable, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  const out: BeamTerm[] = [];
  for (let i = 0; i < items.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [items[i]]);
    if (r instanceof Promise) {
      return (async () => {
        const first = await r;
        if (first === ATOM_FALSE || first === ATOM_NIL) out.push(items[i]);
        for (let j = i + 1; j < items.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [items[j]]);
          const res = next instanceof Promise ? await next : next;
          if (res === ATOM_FALSE || res === ATOM_NIL) out.push(items[j]);
        }
        return list(...out);
      })();
    }
    if (r === ATOM_FALSE || r === ATOM_NIL) out.push(items[i]);
  }
  return list(...out);
};

export const bif_Elixir_Enum_with_index_2: BeamFn = (vm, proc, [enumerable, offsetOrFun]) => {
  const items = toEnumerableArray(enumerable);
  if (isFun(offsetOrFun)) {
    const out: BeamTerm[] = new Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const r = vm.callFunMaybeAsync(proc, offsetOrFun, [items[i], i]);
      if (r instanceof Promise) {
        return (async () => {
          out[i] = await r;
          for (let j = i + 1; j < items.length; j++) {
            const next = vm.callFunMaybeAsync(proc, offsetOrFun, [items[j], j]);
            out[j] = next instanceof Promise ? await next : next;
          }
          return list(...out);
        })();
      }
      out[i] = r;
    }
    return list(...out);
  }
  if (!isInteger(offsetOrFun)) throw new BeamError(atom("badarg"));
  const offset = toNumber(offsetOrFun);
  return list(...items.map((item, i) => tuple(item, offset + i)));
};

export const bif_Elixir_Enum_join_2: BeamFn = (vm, proc, [enumerable, joiner]) => {
  if (!isBinary(joiner)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  const parts: string[] = [];
  for (const item of items) {
    const strTerm = bif_Elixir_String_Chars_to_string_1(vm, proc, [item]) as BeamTerm;
    parts.push(isBinary(strTerm) ? binaryToString(strTerm) : "");
  }
  return binaryFromString(parts.join(binaryToString(joiner)));
};

function collectInto(items: BeamTerm[], collectable: BeamTerm): BeamTerm {
  if (isList(collectable)) {
    const prefix = listToArray(collectable);
    return list(...prefix, ...items);
  }
  if (isMap(collectable)) {
    let acc: BeamMap = collectable;
    for (const item of items) {
      if (!isTuple(item) || item.elements.length !== 2) throw new BeamError(atom("badarg"));
      acc = mapPut(acc, item.elements[0], item.elements[1]);
    }
    return acc;
  }
  if (isBitstring(collectable)) {
    const parts = [collectable, ...(items as BeamBinary[])];
    let totalBits = 0;
    for (const p of parts) {
      if (!isBitstring(p)) throw new BeamError(atom("badarg"));
      totalBits += bitSize(p);
    }
    const out = new Uint8Array(Math.ceil(totalBits / 8));
    let bitPos = 0;
    for (const p of parts) {
      const pBits = bitSize(p);
      if ((bitPos & 7) === 0 && (pBits & 7) === 0) {
        out.set(p.bytes.subarray(0, pBits >> 3), bitPos >> 3);
        bitPos += pBits;
      } else {
        for (let i = 0; i < pBits; i++) {
          const bit = (p.bytes[i >> 3] >> (7 - (i & 7))) & 1;
          if (bit) out[bitPos >> 3] |= 1 << (7 - (bitPos & 7));
          bitPos++;
        }
      }
    }
    return (totalBits & 7) === 0 ? binary(out) : bitstring(out, totalBits);
  }
  throw new BeamError(atom("badarg"), "Collectable protocol not implemented for term");
}

export const bif_Elixir_Enum_into_2: BeamFn = (_vm, _p, [enumerable, collectable]) => {
  return collectInto(toEnumerableArray(enumerable), collectable);
};

export const bif_Elixir_Enum_into_3: BeamFn = (vm, proc, [enumerable, collectable, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  const mapped: BeamTerm[] = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const r = vm.callFunMaybeAsync(proc, fun, [items[i]]);
    if (r instanceof Promise) {
      return (async () => {
        mapped[i] = await r;
        for (let j = i + 1; j < items.length; j++) {
          const next = vm.callFunMaybeAsync(proc, fun, [items[j]]);
          mapped[j] = next instanceof Promise ? await next : next;
        }
        return collectInto(mapped, collectable);
      })();
    }
    mapped[i] = r;
  }
  return collectInto(mapped, collectable);
};

export const bif_Elixir_List_delete_2: BeamFn = (_vm, _p, [xs, item]) => {
  const arr = listToArray(xs);
  const idx = arr.findIndex((el) => eq(el, item));
  if (idx === -1) return xs;
  return list(...arr.slice(0, idx), ...arr.slice(idx + 1));
};

export const bif_Elixir_List_flatten_1: BeamFn = (_vm, _p, [l]) => {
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

export const bif_Elixir_List_to_string_1: BeamFn = (_vm, _p, [data]) => {
  const parts: string[] = [];
  const walk = (t: BeamTerm): void => {
    if (isBinary(t)) {
      parts.push(binaryToString(t));
      return;
    }
    if (isInteger(t)) {
      const cp = toNumber(t);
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

export const bif_Elixir_List_wrap_1: BeamFn = (_vm, _p, [term]) => {
  if (term === ATOM_NIL) return NIL;
  if (isList(term)) return term;
  return list(term);
};

export function createKernelEnumExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-enum",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.Enum", {
        "reduce/3": bif_Elixir_Enum_reduce_3,
        "map/2": bif_Elixir_Enum_map_2,
        "each/2": bif_Elixir_Enum_each_2,
        "to_list/1": bif_Elixir_Enum_to_list_1,
        "reverse/1": bif_Elixir_Enum_reverse_1,
        "reverse/2": bif_Elixir_Enum_reverse_2,
        "take/2": bif_Elixir_Enum_take_2,
        "at/2": bif_Elixir_Enum_at_2,
        "at/3": bif_Elixir_Enum_at_3,
        "random/1": bif_Elixir_Enum_random_1,
        "slice/2": bif_Elixir_Enum_slice_2,
        "reject/2": bif_Elixir_Enum_reject_2,
        "with_index/2": bif_Elixir_Enum_with_index_2,
        "join/2": bif_Elixir_Enum_join_2,
        "into/2": bif_Elixir_Enum_into_2,
        "into/3": bif_Elixir_Enum_into_3
      });
      vm.registerBifs("Elixir.Collectable", {
        "into/1": bif_Elixir_Collectable_into_1
      });
      vm.registerBifs("Elixir.List", {
        "delete/2": bif_Elixir_List_delete_2,
        "flatten/1": bif_Elixir_List_flatten_1,
        "to_string/1": bif_Elixir_List_to_string_1,
        "wrap/1": bif_Elixir_List_wrap_1
      });
    }
  };
}

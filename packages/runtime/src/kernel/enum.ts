import {
  BeamBinary,
  BeamMap,
  BeamTerm,
  NIL,
  atom,
  binary,
  bitSize,
  bitstring,
  cons,
  eq,
  isAtom,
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
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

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

export const bif_Elixir_Enum_reduce_3: BeamFn = async (vm, proc, [enumerable, acc0, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  let acc = acc0;
  for (const item of items) {
    acc = await vm.callFun(proc, fun, [item, acc]);
  }
  return acc;
};

export const bif_Elixir_Enum_map_2: BeamFn = async (vm, proc, [enumerable, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  const out: BeamTerm[] = [];
  for (const item of items) {
    out.push(await vm.callFun(proc, fun, [item]));
  }
  return list(...out);
};

export const bif_Elixir_Enum_each_2: BeamFn = async (vm, proc, [enumerable, fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const items = toEnumerableArray(enumerable);
  for (const item of items) {
    await vm.callFun(proc, fun, [item]);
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

export const bif_Elixir_List_delete_2: BeamFn = (_vm, _p, [xs, item]) => {
  const arr = listToArray(xs);
  const idx = arr.findIndex((el) => eq(el, item));
  if (idx === -1) return xs;
  return list(...arr.slice(0, idx), ...arr.slice(idx + 1));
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
        "reverse/2": bif_Elixir_Enum_reverse_2
      });
      vm.registerBifs("Elixir.Collectable", {
        "into/1": bif_Elixir_Collectable_into_1
      });
      vm.registerBifs("Elixir.List", {
        "delete/2": bif_Elixir_List_delete_2
      });
    }
  };
}

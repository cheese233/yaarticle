import {
  ATOM_TRUE,
  BeamMap,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  formatTerm,
  isAtom,
  isCons,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  mapHasKey,
  mapPut,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { BeamProcess } from "../scheduler.js";

function toKvPairs(kv: BeamTerm): Array<[BeamTerm, BeamTerm]> {
  if (isMap(kv)) {
    return kv.entries.map(([k, v]) => [k, v]);
  }
  if (isNil(kv) || isCons(kv)) {
    return listToArray(kv).map((el) => {
      if (!isTuple(el) || el.elements.length !== 2) {
        throw new BeamError(atom("badarg"));
      }
      return [el.elements[0], el.elements[1]];
    });
  }
  throw new BeamError(atom("badarg"));
}

function resolveBaseStruct(
  vm: BeamVM,
  proc: BeamProcess,
  structOrMod: BeamTerm
): BeamMap | Promise<BeamMap> {
  if (isAtom(structOrMod)) {
    if (vm.hasFunction(structOrMod.name, "__struct__", 0)) {
      const res = vm.callMaybeAsync(proc, structOrMod.name, "__struct__", 0, []);
      if (res instanceof Promise) {
        return res.then((resolved) => {
          if (isMap(resolved)) return resolved;
          throw new BeamError(
            atom("undef"),
            `Struct ${structOrMod.name} is not defined (missing __struct__/0)`
          );
        });
      }
      if (isMap(res)) return res;
    }
    throw new BeamError(
      atom("undef"),
      `Struct ${structOrMod.name} is not defined (missing __struct__/0)`
    );
  }
  if (isMap(structOrMod) && mapHasKey(structOrMod, atom("__struct__"))) {
    return structOrMod;
  }
  throw new BeamError(atom("badarg"), "struct/2 expects a struct or struct module atom");
}

function applyStructFields(base: BeamMap, kv: BeamTerm): BeamMap {
  let acc = base;
  for (const [k, v] of toKvPairs(kv)) {
    if (isAtom(k) && k.name !== "__struct__" && mapHasKey(acc, k)) {
      acc = mapPut(acc, k, v);
    }
  }
  return acc;
}

function applyStructBangFields(base: BeamMap, kv: BeamTerm): BeamMap {
  let acc = base;
  for (const [k, v] of toKvPairs(kv)) {
    if (isAtom(k) && k.name === "__struct__") continue;
    if (!isAtom(k) || !mapHasKey(acc, k)) {
      const structMod = mapGet(acc, atom("__struct__"));
      throw new BeamError(
        beamMap([
          [atom("__struct__"), atom("Elixir.KeyError")],
          [atom("__exception__"), ATOM_TRUE],
          [atom("key"), k],
          [atom("term"), acc],
          [
            atom("message"),
            binaryFromString(
              `key ${formatTerm(k)} not found in struct ${structMod ? formatTerm(structMod) : ""}`
            )
          ]
        ])
      );
    }
    acc = mapPut(acc, k, v);
  }
  return acc;
}

export const bif_beam_js_kernel_struct_struct_2: BeamFn = (vm, proc, [structOrMod, kv]) => {
  const base = resolveBaseStruct(vm, proc, structOrMod);
  if (base instanceof Promise) {
    return base.then((b) => applyStructFields(b, kv));
  }
  return applyStructFields(base, kv);
};

export const bif_beam_js_kernel_struct_struct_bang_2: BeamFn = (
  vm,
  proc,
  [structOrMod, kv]
) => {
  if (isAtom(structOrMod) && vm.hasFunction(structOrMod.name, "__struct__", 1)) {
    const arg = isMap(kv)
      ? list(...kv.entries.map(([k, v]) => tuple(k, v)))
      : kv;
    return vm.callMaybeAsync(proc, structOrMod.name, "__struct__", 1, [arg]);
  }
  const base = resolveBaseStruct(vm, proc, structOrMod);
  if (base instanceof Promise) {
    return base.then((b) => applyStructBangFields(b, kv));
  }
  return applyStructBangFields(base, kv);
};

export function createKernelStructExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-struct",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_struct", {
        "struct/2": bif_beam_js_kernel_struct_struct_2,
        "struct_bang/2": bif_beam_js_kernel_struct_struct_bang_2
      });
    }
  };
}

import {
  ATOM_NIL,
  BeamTerm,
  NIL,
  atom,
  cons,
  eqExact,
  isAtom,
  isCons,
  isFun,
  isList,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  mapPut,
  mapRemove,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { BeamProcess } from "../scheduler.js";

function isKeywordList(term: BeamTerm): boolean {
  let cur = term;
  while (isCons(cur)) {
    const h = cur.head;
    if (!isTuple(h) || h.elements.length !== 2 || !isAtom(h.elements[0])) return false;
    cur = cur.tail;
  }
  return isNil(cur);
}

function kwGet(kw: BeamTerm, key: BeamTerm): { found: boolean; value: BeamTerm } {
  let cur = kw;
  while (isCons(cur)) {
    const pair = cur.head as { elements: readonly BeamTerm[] };
    if (eqExact(pair.elements[0], key)) return { found: true, value: pair.elements[1] };
    cur = cur.tail;
  }
  return { found: false, value: ATOM_NIL };
}

function kwPut(kw: BeamTerm, key: BeamTerm, val: BeamTerm): BeamTerm {
  const arr = listToArray(kw);
  let replaced = false;
  const out: BeamTerm[] = [];
  for (const item of arr) {
    const pair = item as { elements: readonly BeamTerm[] };
    if (!replaced && eqExact(pair.elements[0], key)) {
      out.push(tuple(key, val));
      replaced = true;
    } else {
      out.push(item);
    }
  }
  if (!replaced) out.unshift(tuple(key, val));
  return list(...out);
}

function kwPop(kw: BeamTerm, key: BeamTerm): [BeamTerm, BeamTerm] {
  const arr = listToArray(kw);
  let popped: BeamTerm = ATOM_NIL;
  let found = false;
  const out: BeamTerm[] = [];
  for (const item of arr) {
    const pair = item as { elements: readonly BeamTerm[] };
    if (!found && eqExact(pair.elements[0], key)) {
      popped = pair.elements[1];
      found = true;
    } else {
      out.push(item);
    }
  }
  return [popped, list(...out)];
}

async function accessGet(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  keys: BeamTerm[]
): Promise<BeamTerm> {
  if (keys.length === 0) return data;
  const [key, ...rest] = keys;
  if (isFun(key)) {
    const nextFn = {
      tag: "fun" as const,
      module: "__access_internal__",
      name: "get",
      arity: 1,
      env: []
    };
    void nextFn;
    // If key is an Access function (arity 3: :get, data, next)
    if (key.arity === 3) {
      const id = `__access_next_${Math.random().toString(36).slice(2)}`;
      vm.registerBif("__access_next__", id, 1, (_v, p, [sub]) => accessGet(vm, p, sub, rest));
      const cb = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
      return vm.callFun(proc, key, [atom("get"), data, cb]);
    }
  }
  if (data === ATOM_NIL) return ATOM_NIL;
  let nextVal: BeamTerm = ATOM_NIL;
  if (isMap(data)) {
    nextVal = mapGet(data, key) ?? ATOM_NIL;
  } else if (isList(data) && isKeywordList(data)) {
    if (!isAtom(key)) throw new BeamError(atom("badarg"), "Keyword access requires atom key");
    nextVal = kwGet(data, key).value;
  } else {
    throw new BeamError(atom("badarg"), "Access.get requires map, keyword list, or nil");
  }
  return accessGet(vm, proc, nextVal, rest);
}

async function accessGetAndUpdate(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  keys: BeamTerm[],
  fun: BeamTerm
): Promise<BeamTerm> {
  if (keys.length === 0) {
    if (!isFun(fun)) throw new BeamError(atom("badarg"));
    return vm.callFun(proc, fun, [data]);
  }
  const [key, ...rest] = keys;
  if (isFun(key) && key.arity === 3) {
    const id = `__access_gu_${Math.random().toString(36).slice(2)}`;
    vm.registerBif("__access_next__", id, 1, (_v, p, [sub]) =>
      accessGetAndUpdate(vm, p, sub, rest, fun)
    );
    const cb = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
    return vm.callFun(proc, key, [atom("get_and_update"), data, cb]);
  }

  const isLeaf = rest.length === 0;
  let curVal: BeamTerm;
  if (isMap(data)) {
    curVal = mapGet(data, key) ?? ATOM_NIL;
  } else if (isList(data) && isKeywordList(data)) {
    if (!isAtom(key)) throw new BeamError(atom("badarg"));
    curVal = kwGet(data, key).value;
  } else {
    throw new BeamError(atom("badarg"), "get_and_update_in requires map or keyword list");
  }

  const res = isLeaf
    ? await vm.callFun(proc, fun as any, [curVal])
    : await accessGetAndUpdate(vm, proc, curVal, rest, fun);

  if (eqExact(res, atom("pop"))) {
    if (isMap(data)) {
      return tuple(curVal, mapRemove(data, key));
    }
    const [popped, nextKw] = kwPop(data, key);
    return tuple(popped, nextKw);
  }
  if (!isTuple(res) || res.elements.length !== 2) {
    throw new BeamError(atom("badarg"), "get_and_update_in callback must return {get, update} or :pop");
  }
  const [getVal, newVal] = res.elements;
  if (isMap(data)) {
    return tuple(getVal, mapPut(data, key, newVal));
  }
  return tuple(getVal, kwPut(data, key, newVal));
}

async function accessPop(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  keys: BeamTerm[]
): Promise<BeamTerm> {
  if (keys.length === 0) throw new BeamError(atom("badarg"));
  const [key, ...rest] = keys;
  if (rest.length === 0) {
    if (data === ATOM_NIL) return tuple(ATOM_NIL, ATOM_NIL);
    if (isMap(data)) {
      const val = mapGet(data, key) ?? ATOM_NIL;
      return tuple(val, mapRemove(data, key));
    }
    if (isList(data) && isKeywordList(data)) {
      if (!isAtom(key)) throw new BeamError(atom("badarg"));
      const [val, nextKw] = kwPop(data, key);
      return tuple(val, nextKw);
    }
    throw new BeamError(atom("badarg"));
  }
  if (data === ATOM_NIL) return tuple(ATOM_NIL, ATOM_NIL);
  if (isMap(data)) {
    const sub = mapGet(data, key);
    if (sub === undefined) return tuple(ATOM_NIL, data);
    const res = (await accessPop(vm, proc, sub, rest)) as { elements: readonly BeamTerm[] };
    return tuple(res.elements[0], mapPut(data, key, res.elements[1]));
  }
  if (isList(data) && isKeywordList(data)) {
    const { found, value } = kwGet(data, key);
    if (!found) return tuple(ATOM_NIL, data);
    const res = (await accessPop(vm, proc, value, rest)) as { elements: readonly BeamTerm[] };
    return tuple(res.elements[0], kwPut(data, key, res.elements[1]));
  }
  throw new BeamError(atom("badarg"));
}

export const bif_beam_js_kernel_access_get_in_2: BeamFn = async (vm, proc, [data, keysTerm]) => {
  const keys = listToArray(keysTerm);
  if (keys.length === 0) throw new BeamError(atom("badarg"));
  return accessGet(vm, proc, data, keys);
};

export const bif_beam_js_kernel_access_get_and_update_in_3: BeamFn = async (
  vm,
  proc,
  [data, keysTerm, fun]
) => {
  const keys = listToArray(keysTerm);
  if (keys.length === 0 || !isFun(fun)) throw new BeamError(atom("badarg"));
  return accessGetAndUpdate(vm, proc, data, keys, fun);
};

export const bif_beam_js_kernel_access_put_in_3: BeamFn = async (
  vm,
  proc,
  [data, keysTerm, value]
) => {
  const keys = listToArray(keysTerm);
  if (keys.length === 0) throw new BeamError(atom("badarg"));
  const id = `__put_${Math.random().toString(36).slice(2)}`;
  vm.registerBif("__access_next__", id, 1, (_v, _p, [old]) => tuple(old, value));
  const updater = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
  const res = (await accessGetAndUpdate(vm, proc, data, keys, updater)) as {
    elements: readonly BeamTerm[];
  };
  return res.elements[1];
};

export const bif_beam_js_kernel_access_update_in_3: BeamFn = async (
  vm,
  proc,
  [data, keysTerm, fun]
) => {
  const keys = listToArray(keysTerm);
  if (keys.length === 0 || !isFun(fun)) throw new BeamError(atom("badarg"));
  const id = `__upd_${Math.random().toString(36).slice(2)}`;
  vm.registerBif("__access_next__", id, 1, async (v, p, [old]) => {
    const next = await v.callFun(p, fun, [old]);
    return tuple(old, next);
  });
  const updater = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
  const res = (await accessGetAndUpdate(vm, proc, data, keys, updater)) as {
    elements: readonly BeamTerm[];
  };
  return res.elements[1];
};

export const bif_beam_js_kernel_access_pop_in_2: BeamFn = async (vm, proc, [data, keysTerm]) => {
  const keys = listToArray(keysTerm);
  if (keys.length === 0) throw new BeamError(atom("badarg"));
  return accessPop(vm, proc, data, keys);
};

export function createKernelAccessExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-access",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_access", {
        "get_in/2": bif_beam_js_kernel_access_get_in_2,
        "put_in/3": bif_beam_js_kernel_access_put_in_3,
        "update_in/3": bif_beam_js_kernel_access_update_in_3,
        "pop_in/2": bif_beam_js_kernel_access_pop_in_2,
        "get_and_update_in/3": bif_beam_js_kernel_access_get_and_update_in_3
      });
    }
  };
}

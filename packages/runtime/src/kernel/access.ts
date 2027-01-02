import {
  ATOM_NIL,
  BeamTerm,
  NIL,
  atom,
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
  mapHasKey,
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

interface AccessStep {
  readonly dot: boolean;
  readonly key: BeamTerm;
}

function unwrapStep(step: BeamTerm): AccessStep {
  if (
    isTuple(step) &&
    step.elements.length === 2 &&
    isAtom(step.elements[0]) &&
    (step.elements[0].name === "$dot" || step.elements[0].name === "$key")
  ) {
    return { dot: step.elements[0].name === "$dot", key: step.elements[1] };
  }
  return { dot: false, key: step };
}

async function accessGet(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  steps: AccessStep[]
): Promise<BeamTerm> {
  if (steps.length === 0) return data;
  const [{ dot, key }, ...rest] = steps;

  if (!dot && isFun(key) && key.arity === 3) {
    const id = `__access_next_${Math.random().toString(36).slice(2)}`;
    vm.registerBif("__access_next__", id, 1, (_v, p, [sub]) => accessGet(vm, p, sub, rest));
    const cb = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
    return vm.callFun(proc, key, [atom("get"), data, cb]);
  }

  if (data === ATOM_NIL) return ATOM_NIL;

  if (dot) {
    if (!isMap(data)) throw new BeamError(tuple(atom("badmap"), data));
    const val = mapGet(data, key);
    if (val === undefined) throw new BeamError(tuple(atom("badkey"), key, data));
    return accessGet(vm, proc, val, rest);
  }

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
  steps: AccessStep[],
  fun: BeamTerm
): Promise<BeamTerm> {
  if (steps.length === 0) {
    if (!isFun(fun)) throw new BeamError(atom("badarg"));
    return vm.callFun(proc, fun, [data]);
  }
  const [{ dot, key }, ...rest] = steps;

  if (!dot && isFun(key) && key.arity === 3) {
    const id = `__access_gu_${Math.random().toString(36).slice(2)}`;
    vm.registerBif("__access_next__", id, 1, (_v, p, [sub]) =>
      accessGetAndUpdate(vm, p, sub, rest, fun)
    );
    const cb = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
    return vm.callFun(proc, key, [atom("get_and_update"), data, cb]);
  }

  const isLeaf = rest.length === 0;
  let curVal: BeamTerm;

  if (dot) {
    if (!isMap(data)) throw new BeamError(tuple(atom("badmap"), data));
    const existing = mapGet(data, key);
    if (existing === undefined) throw new BeamError(tuple(atom("badkey"), key, data));
    curVal = existing;
  } else if (data === ATOM_NIL) {
    throw new BeamError(atom("badarg"), "could not put/update key on a nil value");
  } else if (isMap(data)) {
    if (mapHasKey(data, atom("__struct__"))) {
      throw new BeamError(atom("undef"), "struct does not implement Access behaviour");
    }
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
    if (dot) throw new BeamError(atom("badarg"), "cannot pop from struct/dot access");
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
  steps: AccessStep[],
  isRoot = true
): Promise<BeamTerm> {
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  const [{ dot, key }, ...rest] = steps;

  if (data === ATOM_NIL) {
    if (isRoot) {
      throw new BeamError(atom("badarg"), "could not pop key on a nil value");
    }
    return tuple(ATOM_NIL, ATOM_NIL);
  }

  if (!dot && isFun(key) && key.arity === 3) {
    const id = `__access_pop_${Math.random().toString(36).slice(2)}`;
    vm.registerBif("__access_next__", id, 1, (_v, p, [sub]) =>
      rest.length === 0 ? atom("pop") : accessPop(vm, p, sub, rest, false)
    );
    const cb = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
    return vm.callFun(proc, key, [atom("get_and_update"), data, cb]);
  }

  if (rest.length === 0) {
    if (dot) {
      if (!isMap(data)) throw new BeamError(tuple(atom("badmap"), data));
      const val = mapGet(data, key);
      if (val === undefined) throw new BeamError(tuple(atom("badkey"), key, data));
      return tuple(val, mapRemove(data, key));
    }
    if (isMap(data)) {
      if (mapHasKey(data, atom("__struct__"))) {
        throw new BeamError(atom("undef"), "struct does not implement Access behaviour");
      }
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

  if (dot) {
    if (!isMap(data)) throw new BeamError(tuple(atom("badmap"), data));
    const sub = mapGet(data, key);
    if (sub === undefined) throw new BeamError(tuple(atom("badkey"), key, data));
    if (sub === ATOM_NIL) return tuple(ATOM_NIL, data);
    const res = (await accessPop(vm, proc, sub, rest, false)) as { elements: readonly BeamTerm[] };
    return tuple(res.elements[0], mapPut(data, key, res.elements[1]));
  }

  if (isMap(data)) {
    if (mapHasKey(data, atom("__struct__"))) {
      throw new BeamError(atom("undef"), "struct does not implement Access behaviour");
    }
    const sub = mapGet(data, key);
    if (sub === undefined) return tuple(ATOM_NIL, data);
    if (sub === ATOM_NIL) return tuple(ATOM_NIL, mapRemove(data, key));
    const res = (await accessPop(vm, proc, sub, rest, false)) as { elements: readonly BeamTerm[] };
    return tuple(res.elements[0], mapPut(data, key, res.elements[1]));
  }
  if (isList(data) && isKeywordList(data)) {
    const { found, value } = kwGet(data, key);
    if (!found) return tuple(ATOM_NIL, data);
    if (value === ATOM_NIL) {
      const [, nextKw] = kwPop(data, key);
      return tuple(ATOM_NIL, nextKw);
    }
    const res = (await accessPop(vm, proc, value, rest, false)) as { elements: readonly BeamTerm[] };
    return tuple(res.elements[0], kwPut(data, key, res.elements[1]));
  }
  throw new BeamError(atom("badarg"));
}

export const bif_beam_js_kernel_access_get_in_2: BeamFn = async (vm, proc, [data, keysTerm]) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  return accessGet(vm, proc, data, steps);
};

export const bif_beam_js_kernel_access_get_and_update_in_3: BeamFn = async (
  vm,
  proc,
  [data, keysTerm, fun]
) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0 || !isFun(fun)) throw new BeamError(atom("badarg"));
  return accessGetAndUpdate(vm, proc, data, steps, fun);
};

export const bif_beam_js_kernel_access_put_in_3: BeamFn = async (
  vm,
  proc,
  [data, keysTerm, value]
) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  const id = `__put_${Math.random().toString(36).slice(2)}`;
  vm.registerBif("__access_next__", id, 1, (_v, _p, [old]) => tuple(old, value));
  const updater = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
  const res = (await accessGetAndUpdate(vm, proc, data, steps, updater)) as {
    elements: readonly BeamTerm[];
  };
  return res.elements[1];
};

export const bif_beam_js_kernel_access_update_in_3: BeamFn = async (
  vm,
  proc,
  [data, keysTerm, fun]
) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0 || !isFun(fun)) throw new BeamError(atom("badarg"));
  const id = `__upd_${Math.random().toString(36).slice(2)}`;
  vm.registerBif("__access_next__", id, 1, async (v, p, [old]) => {
    const next = await v.callFun(p, fun, [old]);
    return tuple(old, next);
  });
  const updater = { tag: "fun" as const, module: "__access_next__", name: id, arity: 1, env: [] };
  const res = (await accessGetAndUpdate(vm, proc, data, steps, updater)) as {
    elements: readonly BeamTerm[];
  };
  return res.elements[1];
};

export const bif_beam_js_kernel_access_pop_in_2: BeamFn = async (vm, proc, [data, keysTerm]) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  return accessPop(vm, proc, data, steps);
};

export const bif_Elixir_Access_get_2: BeamFn = async (vm, proc, [data, key]) => {
  return accessGet(vm, proc, data, [{ dot: false, key }]);
};

export const bif_Elixir_Access_get_3: BeamFn = async (vm, proc, [data, key, defaultVal]) => {
  const val = await accessGet(vm, proc, data, [{ dot: false, key }]);
  return val === ATOM_NIL ? defaultVal : val;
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
      vm.registerBifs("Elixir.Access", {
        "get/2": bif_Elixir_Access_get_2,
        "get/3": bif_Elixir_Access_get_3
      });
    }
  };
}

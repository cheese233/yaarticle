import {
  ATOM_NIL,
  ATOM_TRUE,
  BeamJsRef,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  eqExact,
  formatTerm,
  isAtom,
  isBinary,
  isCons,
  isFun,
  isList,
  isMap,
  isNil,
  isTuple,
  jsRef,
  list,
  listToArray,
  makeFun,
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

const ACCESS_MOD = "__beam_access_internal__";

// Lazily register a fixed set of 5 static internal helpers (zero per-call VM Map allocation/leaks)
function ensureAccessCallbacks(vm: BeamVM): void {
  if (vm.hasFunction(ACCESS_MOD, "get", 2)) return;
  vm.registerModule(ACCESS_MOD, {
    "get/2": (v, p, [sub, stepsRef]) => {
      const rest = (stepsRef as BeamJsRef).value as AccessStep[];
      return accessGet(v, p, sub, rest);
    },
    "gu/3": (v, p, [sub, stepsRef, fun]) => {
      const rest = (stepsRef as BeamJsRef).value as AccessStep[];
      return accessGetAndUpdate(v, p, sub, rest, fun);
    },
    "pop/2": (v, p, [sub, stepsRef]) => {
      const rest = (stepsRef as BeamJsRef).value as AccessStep[];
      return rest.length === 0 ? atom("pop") : accessPop(v, p, sub, rest, false);
    },
    "put/2": (_v, _p, [old, value]) => tuple(old, value),
    "upd/2": (v, p, [old, fun]) => {
      const next = v.callFunMaybeAsync(p, fun as any, [old]);
      if (next instanceof Promise) return next.then((n) => tuple(old, n));
      return tuple(old, next);
    }
  });
}

function accessGet(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  steps: AccessStep[]
): BeamTerm | Promise<BeamTerm> {
  if (steps.length === 0) return data;
  const [{ dot, key }, ...rest] = steps;

  if (!dot && isFun(key) && key.arity === 3) {
    ensureAccessCallbacks(vm);
    const cb = makeFun(ACCESS_MOD, "get", 1, [jsRef(rest)]);
    return vm.callFunMaybeAsync(proc, key, [atom("get"), data, cb]);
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

function finalizeGetAndUpdate(
  data: BeamTerm,
  dot: boolean,
  key: BeamTerm,
  curVal: BeamTerm,
  res: BeamTerm
): BeamTerm {
  if (eqExact(res, atom("pop"))) {
    if (dot) throw new BeamError(atom("badarg"), "cannot pop from struct/dot access");
    if (isMap(data)) {
      return tuple(curVal, mapRemove(data, key));
    }
    const [popped, nextKw] = kwPop(data, key);
    return tuple(popped, nextKw);
  }
  if (!isTuple(res) || res.elements.length !== 2) {
    throw new BeamError(
      atom("badarg"),
      "get_and_update_in callback must return {get, update} or :pop"
    );
  }
  const [getVal, newVal] = res.elements;
  if (isMap(data)) {
    return tuple(getVal, mapPut(data, key, newVal));
  }
  return tuple(getVal, kwPut(data, key, newVal));
}

function accessGetAndUpdate(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  steps: AccessStep[],
  fun: BeamTerm
): BeamTerm | Promise<BeamTerm> {
  if (steps.length === 0) {
    if (!isFun(fun)) throw new BeamError(atom("badarg"));
    return vm.callFunMaybeAsync(proc, fun, [data]);
  }
  const [{ dot, key }, ...rest] = steps;

  if (!dot && isFun(key) && key.arity === 3) {
    ensureAccessCallbacks(vm);
    const cb = makeFun(ACCESS_MOD, "gu", 1, [jsRef(rest), fun]);
    return vm.callFunMaybeAsync(proc, key, [atom("get_and_update"), data, cb]);
  }

  const isLeaf = rest.length === 0;
  let curVal: BeamTerm;

  if (dot) {
    if (!isMap(data)) throw new BeamError(tuple(atom("badmap"), data));
    const existing = mapGet(data, key);
    if (existing === undefined) throw new BeamError(tuple(atom("badkey"), key, data));
    curVal = existing;
  } else if (data === ATOM_NIL) {
    const keyRepr = isBinary(key) ? `"${binaryToString(key)}"` : formatTerm(key);
    const msg = `could not put/update key ${keyRepr} on a nil value`;
    throw new BeamError(
      beamMap([
        [atom("__struct__"), atom("Elixir.ArgumentError")],
        [atom("__exception__"), ATOM_TRUE],
        [atom("message"), binaryFromString(msg)]
      ]),
      msg
    );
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
    ? vm.callFunMaybeAsync(proc, fun as any, [curVal])
    : accessGetAndUpdate(vm, proc, curVal, rest, fun);

  if (res instanceof Promise) {
    return res.then((r) => finalizeGetAndUpdate(data, dot, key, curVal, r));
  }
  return finalizeGetAndUpdate(data, dot, key, curVal, res);
}

function accessPop(
  vm: BeamVM,
  proc: BeamProcess,
  data: BeamTerm,
  steps: AccessStep[],
  isRoot = true
): BeamTerm | Promise<BeamTerm> {
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  const [{ dot, key }, ...rest] = steps;

  if (data === ATOM_NIL) {
    if (isRoot) {
      throw new BeamError(atom("badarg"), "could not pop key on a nil value");
    }
    return tuple(ATOM_NIL, ATOM_NIL);
  }

  if (!dot && isFun(key) && key.arity === 3) {
    ensureAccessCallbacks(vm);
    const cb = makeFun(ACCESS_MOD, "pop", 1, [jsRef(rest)]);
    return vm.callFunMaybeAsync(proc, key, [atom("get_and_update"), data, cb]);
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
    const res = accessPop(vm, proc, sub, rest, false);
    if (res instanceof Promise) {
      return res.then((r) => {
        const t = r as { elements: readonly BeamTerm[] };
        return tuple(t.elements[0], mapPut(data, key, t.elements[1]));
      });
    }
    const t = res as { elements: readonly BeamTerm[] };
    return tuple(t.elements[0], mapPut(data, key, t.elements[1]));
  }

  if (isMap(data)) {
    if (mapHasKey(data, atom("__struct__"))) {
      throw new BeamError(atom("undef"), "struct does not implement Access behaviour");
    }
    const sub = mapGet(data, key);
    if (sub === undefined) return tuple(ATOM_NIL, data);
    if (sub === ATOM_NIL) return tuple(ATOM_NIL, mapRemove(data, key));
    const res = accessPop(vm, proc, sub, rest, false);
    if (res instanceof Promise) {
      return res.then((r) => {
        const t = r as { elements: readonly BeamTerm[] };
        return tuple(t.elements[0], mapPut(data, key, t.elements[1]));
      });
    }
    const t = res as { elements: readonly BeamTerm[] };
    return tuple(t.elements[0], mapPut(data, key, t.elements[1]));
  }
  if (isList(data) && isKeywordList(data)) {
    const { found, value } = kwGet(data, key);
    if (!found) return tuple(ATOM_NIL, data);
    if (value === ATOM_NIL) {
      const [, nextKw] = kwPop(data, key);
      return tuple(ATOM_NIL, nextKw);
    }
    const res = accessPop(vm, proc, value, rest, false);
    if (res instanceof Promise) {
      return res.then((r) => {
        const t = r as { elements: readonly BeamTerm[] };
        return tuple(t.elements[0], kwPut(data, key, t.elements[1]));
      });
    }
    const t = res as { elements: readonly BeamTerm[] };
    return tuple(t.elements[0], kwPut(data, key, t.elements[1]));
  }
  throw new BeamError(atom("badarg"));
}

export const bif_beam_js_kernel_access_get_in_2: BeamFn = (vm, proc, [data, keysTerm]) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  return accessGet(vm, proc, data, steps);
};

export const bif_beam_js_kernel_access_get_and_update_in_3: BeamFn = (
  vm,
  proc,
  [data, keysTerm, fun]
) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0 || !isFun(fun)) throw new BeamError(atom("badarg"));
  return accessGetAndUpdate(vm, proc, data, steps, fun);
};

export const bif_beam_js_kernel_access_put_in_3: BeamFn = (
  vm,
  proc,
  [data, keysTerm, value]
) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  ensureAccessCallbacks(vm);
  const updater = makeFun(ACCESS_MOD, "put", 1, [value]);
  const res = accessGetAndUpdate(vm, proc, data, steps, updater);
  if (res instanceof Promise) {
    return res.then((r) => (r as { elements: readonly BeamTerm[] }).elements[1]);
  }
  return (res as { elements: readonly BeamTerm[] }).elements[1];
};

export const bif_beam_js_kernel_access_update_in_3: BeamFn = (
  vm,
  proc,
  [data, keysTerm, fun]
) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0 || !isFun(fun)) throw new BeamError(atom("badarg"));
  ensureAccessCallbacks(vm);
  const updater = makeFun(ACCESS_MOD, "upd", 1, [fun]);
  const res = accessGetAndUpdate(vm, proc, data, steps, updater);
  if (res instanceof Promise) {
    return res.then((r) => (r as { elements: readonly BeamTerm[] }).elements[1]);
  }
  return (res as { elements: readonly BeamTerm[] }).elements[1];
};

export const bif_beam_js_kernel_access_pop_in_2: BeamFn = (vm, proc, [data, keysTerm]) => {
  const steps = listToArray(keysTerm).map(unwrapStep);
  if (steps.length === 0) throw new BeamError(atom("badarg"));
  return accessPop(vm, proc, data, steps);
};

export const bif_Elixir_Access_get_2: BeamFn = (vm, proc, [data, key]) => {
  return accessGet(vm, proc, data, [{ dot: false, key }]);
};

export const bif_Elixir_Access_get_3: BeamFn = (vm, proc, [data, key, defaultVal]) => {
  const val = accessGet(vm, proc, data, [{ dot: false, key }]);
  if (val instanceof Promise) {
    return val.then((v) => (v === ATOM_NIL ? defaultVal : v));
  }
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

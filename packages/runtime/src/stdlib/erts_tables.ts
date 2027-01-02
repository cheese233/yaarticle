import {
  ATOM_FALSE,
  ATOM_OK,
  ATOM_TRUE,
  BeamTerm,
  atom,
  beamMap,
  eqExact,
  isAtom,
  isInteger,
  isJsRef,
  isNil,
  jsRef,
  list,
  listToArray,
  normalizeInt,
  toBigInt,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

// ---- :persistent_term (per-BeamVM WeakMap store) ----

const ptStores = /*#__PURE__*/ new WeakMap<BeamVM, Array<[BeamTerm, BeamTerm]>>();

function getPtStore(vm: BeamVM): Array<[BeamTerm, BeamTerm]> {
  let store = ptStores.get(vm);
  if (!store) {
    store = [];
    ptStores.set(vm, store);
  }
  return store;
}

export const bif_persistent_term_get_0: BeamFn = (vm) => {
  return list(...getPtStore(vm).map(([k, v]) => tuple(k, v)));
};

export const bif_persistent_term_get_1: BeamFn = (vm, _p, [key]) => {
  const store = getPtStore(vm);
  for (const [k, v] of store) {
    if (eqExact(k, key)) return v;
  }
  throw new BeamError(atom("badarg"));
};

export const bif_persistent_term_get_2: BeamFn = (vm, _p, [key, defaultVal]) => {
  const store = getPtStore(vm);
  for (const [k, v] of store) {
    if (eqExact(k, key)) return v;
  }
  return defaultVal;
};

export const bif_persistent_term_put_2: BeamFn = (vm, _p, [key, val]) => {
  const store = getPtStore(vm);
  for (let i = 0; i < store.length; i++) {
    if (eqExact(store[i][0], key)) {
      store[i] = [key, val];
      return ATOM_OK;
    }
  }
  store.push([key, val]);
  return ATOM_OK;
};

export const bif_persistent_term_erase_1: BeamFn = (vm, _p, [key]) => {
  const store = getPtStore(vm);
  for (let i = 0; i < store.length; i++) {
    if (eqExact(store[i][0], key)) {
      store.splice(i, 1);
      return ATOM_TRUE;
    }
  }
  return ATOM_FALSE;
};

export const bif_persistent_term_info_0: BeamFn = (vm) => {
  const store = getPtStore(vm);
  return beamMap([
    [atom("count"), store.length],
    [atom("memory"), store.length * 64]
  ]);
};

// ---- :counters (BigInt64Array-backed 1-based mutable counter arrays) ----

interface CounterArray {
  readonly kind: "counters";
  readonly buf: BigInt64Array;
}

function unwrapCounters(ref: BeamTerm): BigInt64Array {
  if (!isJsRef(ref)) throw new BeamError(atom("badarg"));
  const v = ref.value as CounterArray | null;
  if (!v || v.kind !== "counters") throw new BeamError(atom("badarg"));
  return v.buf;
}

function checkIndex(buf: BigInt64Array | BigUint64Array, ixTerm: BeamTerm): number {
  if (!isInteger(ixTerm)) throw new BeamError(atom("badarg"));
  const ix = Number(ixTerm) - 1;
  if (ix < 0 || ix >= buf.length) throw new BeamError(atom("badarg"));
  return ix;
}

export const bif_counters_new_2: BeamFn = (_vm, _p, [sizeTerm, _opts]) => {
  if (!isInteger(sizeTerm)) throw new BeamError(atom("badarg"));
  const size = Number(sizeTerm);
  if (size < 1) throw new BeamError(atom("badarg"));
  const obj: CounterArray = { kind: "counters", buf: new BigInt64Array(size) };
  return jsRef(obj);
};

export const bif_counters_get_2: BeamFn = (_vm, _p, [ref, ix]) => {
  const buf = unwrapCounters(ref);
  return normalizeInt(buf[checkIndex(buf, ix)]);
};

export const bif_counters_add_3: BeamFn = (_vm, _p, [ref, ix, incr]) => {
  if (!isInteger(incr)) throw new BeamError(atom("badarg"));
  const buf = unwrapCounters(ref);
  const i = checkIndex(buf, ix);
  buf[i] += toBigInt(incr);
  return ATOM_OK;
};

export const bif_counters_sub_3: BeamFn = (_vm, _p, [ref, ix, decr]) => {
  if (!isInteger(decr)) throw new BeamError(atom("badarg"));
  const buf = unwrapCounters(ref);
  const i = checkIndex(buf, ix);
  buf[i] -= toBigInt(decr);
  return ATOM_OK;
};

export const bif_counters_put_3: BeamFn = (_vm, _p, [ref, ix, val]) => {
  if (!isInteger(val)) throw new BeamError(atom("badarg"));
  const buf = unwrapCounters(ref);
  buf[checkIndex(buf, ix)] = toBigInt(val);
  return ATOM_OK;
};

export const bif_counters_info_1: BeamFn = (_vm, _p, [ref]) => {
  const buf = unwrapCounters(ref);
  return beamMap([
    [atom("size"), buf.length],
    [atom("memory"), buf.byteLength + 32]
  ]);
};

// ---- :atomics (BigInt64Array / BigUint64Array + ESNext Atomics) ----

interface AtomicArray {
  readonly kind: "atomics";
  readonly signed: boolean;
  readonly buf: BigInt64Array | BigUint64Array;
}

function unwrapAtomics(ref: BeamTerm): AtomicArray {
  if (!isJsRef(ref)) throw new BeamError(atom("badarg"));
  const v = ref.value as AtomicArray | null;
  if (!v || v.kind !== "atomics") throw new BeamError(atom("badarg"));
  return v;
}

export const bif_atomics_new_2: BeamFn = (_vm, _p, [arityTerm, optsTerm]) => {
  if (!isInteger(arityTerm)) throw new BeamError(atom("badarg"));
  const arity = Number(arityTerm);
  if (arity < 1) throw new BeamError(atom("badarg"));
  let signed = true;
  if (!isNil(optsTerm)) {
    for (const o of listToArray(optsTerm)) {
      if (
        typeof o === "object" &&
        o !== null &&
        o.tag === "tuple" &&
        o.elements.length === 2 &&
        isAtom(o.elements[0]) &&
        o.elements[0].name === "signed"
      ) {
        signed = o.elements[1] !== ATOM_FALSE;
      }
    }
  }
  const buf = signed ? new BigInt64Array(arity) : new BigUint64Array(arity);
  return jsRef({ kind: "atomics", signed, buf } satisfies AtomicArray);
};

export const bif_atomics_get_2: BeamFn = (_vm, _p, [ref, ix]) => {
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  return normalizeInt(Atomics.load(a.buf as BigInt64Array, i));
};

export const bif_atomics_put_3: BeamFn = (_vm, _p, [ref, ix, val]) => {
  if (!isInteger(val)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  Atomics.store(a.buf as BigInt64Array, i, toBigInt(val));
  return ATOM_OK;
};

export const bif_atomics_add_3: BeamFn = (_vm, _p, [ref, ix, incr]) => {
  if (!isInteger(incr)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  Atomics.add(a.buf as BigInt64Array, i, toBigInt(incr));
  return ATOM_OK;
};

export const bif_atomics_add_get_3: BeamFn = (_vm, _p, [ref, ix, incr]) => {
  if (!isInteger(incr)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  const prev = Atomics.add(a.buf as BigInt64Array, i, toBigInt(incr));
  return normalizeInt(BigInt.asIntN(64, prev + toBigInt(incr)));
};

export const bif_atomics_sub_3: BeamFn = (_vm, _p, [ref, ix, decr]) => {
  if (!isInteger(decr)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  Atomics.sub(a.buf as BigInt64Array, i, toBigInt(decr));
  return ATOM_OK;
};

export const bif_atomics_sub_get_3: BeamFn = (_vm, _p, [ref, ix, decr]) => {
  if (!isInteger(decr)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  const prev = Atomics.sub(a.buf as BigInt64Array, i, toBigInt(decr));
  return normalizeInt(BigInt.asIntN(64, prev - toBigInt(decr)));
};

export const bif_atomics_exchange_3: BeamFn = (_vm, _p, [ref, ix, desired]) => {
  if (!isInteger(desired)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  return normalizeInt(Atomics.exchange(a.buf as BigInt64Array, i, toBigInt(desired)));
};

export const bif_atomics_compare_exchange_4: BeamFn = (_vm, _p, [ref, ix, expected, desired]) => {
  if (!isInteger(expected) || !isInteger(desired)) throw new BeamError(atom("badarg"));
  const a = unwrapAtomics(ref);
  const i = checkIndex(a.buf, ix);
  const exp = toBigInt(expected);
  const prev = Atomics.compareExchange(a.buf as BigInt64Array, i, exp, toBigInt(desired));
  return prev === exp ? ATOM_OK : normalizeInt(prev);
};

export const bif_atomics_info_1: BeamFn = (_vm, _p, [ref]) => {
  const a = unwrapAtomics(ref);
  const maxVal = a.signed ? (1n << 63n) - 1n : (1n << 64n) - 1n;
  const minVal = a.signed ? -(1n << 63n) : 0n;
  return beamMap([
    [atom("size"), a.buf.length],
    [atom("max"), maxVal],
    [atom("min"), minVal],
    [atom("memory"), a.buf.byteLength + 32]
  ]);
};

export function createStdlibErtsTablesExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-erts-tables",
    setup(vm: BeamVM) {
      vm.registerBifs("persistent_term", {
        "get/0": bif_persistent_term_get_0,
        "get/1": bif_persistent_term_get_1,
        "get/2": bif_persistent_term_get_2,
        "put/2": bif_persistent_term_put_2,
        "erase/1": bif_persistent_term_erase_1,
        "info/0": bif_persistent_term_info_0
      });
      vm.registerBifs("counters", {
        "new/2": bif_counters_new_2,
        "get/2": bif_counters_get_2,
        "add/3": bif_counters_add_3,
        "sub/3": bif_counters_sub_3,
        "put/3": bif_counters_put_3,
        "info/1": bif_counters_info_1
      });
      vm.registerBifs("atomics", {
        "new/2": bif_atomics_new_2,
        "get/2": bif_atomics_get_2,
        "put/3": bif_atomics_put_3,
        "add/3": bif_atomics_add_3,
        "add_get/3": bif_atomics_add_get_3,
        "sub/3": bif_atomics_sub_3,
        "sub_get/3": bif_atomics_sub_get_3,
        "exchange/3": bif_atomics_exchange_3,
        "compare_exchange/4": bif_atomics_compare_exchange_4,
        "info/1": bif_atomics_info_1
      });
    }
  };
}

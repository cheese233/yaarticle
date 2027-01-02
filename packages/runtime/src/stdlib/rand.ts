import {
  BeamTerm,
  atom,
  binary,
  float,
  isAtom,
  isInteger,
  isNumber,
  isTuple,
  list,
  listToArray,
  normalizeInt,
  toBigInt,
  toNumber,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { BeamProcess } from "../scheduler.js";

// Per-process SplitMix64 PRNG state when explicitly seeded; Web Crypto otherwise
const prngStates = /*#__PURE__*/ new WeakMap<BeamProcess, { s: bigint }>();

function nextSeededU64(st: { s: bigint }): bigint {
  st.s = BigInt.asUintN(64, st.s + 0x9e3779b97f4a7c15n);
  let z = st.s;
  z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
  z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
  return BigInt.asUintN(64, z ^ (z >> 31n));
}

function nextFloat01(proc: BeamProcess): number {
  const st = prngStates.get(proc);
  if (st) {
    const bits = Number(nextSeededU64(st) >> 11n);
    return bits / 9007199254740992; // 2^53
  }
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  const hi = buf[0] >>> 5; // 27 bits
  const lo = buf[1] >>> 6; // 26 bits
  return (hi * 67108864 + lo) / 9007199254740992;
}

export const bif_rand_uniform_0: BeamFn = (_vm, proc) => float(nextFloat01(proc));

export const bif_rand_uniform_1: BeamFn = (_vm, proc, [nTerm]) => {
  if (!isInteger(nTerm)) throw new BeamError(atom("badarg"));
  const n = toBigInt(nTerm);
  if (n < 1n) throw new BeamError(atom("badarg"));
  if (n <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Math.floor(nextFloat01(proc) * Number(n)) + 1;
  }
  const st = prngStates.get(proc);
  const r = st ? nextSeededU64(st) : BigInt(Math.floor(Math.random() * 0x100000000));
  return normalizeInt((r % n) + 1n);
};

export const bif_rand_uniform_real_0: BeamFn = (_vm, proc) => {
  let u = nextFloat01(proc);
  if (u === 0) u = Number.MIN_VALUE;
  return float(u);
};

export const bif_rand_bytes_1: BeamFn = (_vm, proc, [nTerm]) => {
  if (!isInteger(nTerm)) throw new BeamError(atom("badarg"));
  const n = Number(nTerm);
  if (n < 0) throw new BeamError(atom("badarg"));
  const out = new Uint8Array(n);
  const st = prngStates.get(proc);
  if (st) {
    let i = 0;
    while (i < n) {
      let chunk = nextSeededU64(st);
      for (let k = 0; k < 8 && i < n; k++, i++) {
        out[i] = Number(chunk & 0xffn);
        chunk >>= 8n;
      }
    }
  } else if (n > 0) {
    // crypto.getRandomValues max 65536 bytes per call
    for (let off = 0; off < n; off += 65536) {
      crypto.getRandomValues(out.subarray(off, Math.min(n, off + 65536)));
    }
  }
  return binary(out);
};

export const bif_rand_seed_1: BeamFn = (vm, proc, [alg]) => {
  const buf = new Uint32Array(3);
  crypto.getRandomValues(buf);
  return bif_rand_seed_2(vm, proc, [alg, tuple(buf[0], buf[1], buf[2])]);
};

export const bif_rand_seed_2: BeamFn = (_vm, proc, [alg, seedTerm]) => {
  if (!isAtom(alg)) throw new BeamError(atom("badarg"));
  let s = 0x123456789abcdef0n;
  if (isInteger(seedTerm)) {
    s = BigInt.asUintN(64, toBigInt(seedTerm));
  } else if (isTuple(seedTerm) && seedTerm.elements.length === 3) {
    const a = toBigInt(seedTerm.elements[0] as number);
    const b = toBigInt(seedTerm.elements[1] as number);
    const c = toBigInt(seedTerm.elements[2] as number);
    s = BigInt.asUintN(64, (a << 42n) ^ (b << 21n) ^ c ^ 0x9e3779b97f4a7c15n);
  }
  prngStates.set(proc, { s });
  return tuple(alg, normalizeInt(s));
};

export const bif_rand_normal_0: BeamFn = (_vm, proc) => {
  // Box-Muller transform
  let u1 = nextFloat01(proc);
  if (u1 <= 0) u1 = 1e-15;
  const u2 = nextFloat01(proc);
  return float(Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2));
};

export const bif_rand_normal_2: BeamFn = (vm, proc, [meanTerm, varTerm]) => {
  if (!isNumber(meanTerm) || !isNumber(varTerm)) throw new BeamError(atom("badarg"));
  const variance = toNumber(varTerm);
  if (variance < 0) throw new BeamError(atom("badarg"));
  const z = (bif_rand_normal_0(vm, proc, []) as { value: number }).value;
  return float(toNumber(meanTerm) + z * Math.sqrt(variance));
};

export const bif_rand_shuffle_1: BeamFn = (_vm, proc, [listTerm]) => {
  const arr = listToArray(listTerm);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextFloat01(proc) * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return list(...arr);
};

export function createStdlibRandExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-rand",
    setup(vm: BeamVM) {
      vm.registerBifs("rand", {
        "uniform/0": bif_rand_uniform_0,
        "uniform/1": bif_rand_uniform_1,
        "uniform_real/0": bif_rand_uniform_real_0,
        "bytes/1": bif_rand_bytes_1,
        "seed/1": bif_rand_seed_1,
        "seed/2": bif_rand_seed_2,
        "normal/0": bif_rand_normal_0,
        "normal/2": bif_rand_normal_2,
        "shuffle/1": bif_rand_shuffle_1
      });
    }
  };
}

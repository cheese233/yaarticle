import {
  BeamTerm,
  atom,
  compareTerm,
  float,
  isFloat,
  isInteger,
  isNumber,
  normalizeInt,
  toBigInt,
  toNumber
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

function checkedFloat(v: number): BeamTerm {
  if (!Number.isFinite(v)) throw new BeamError(atom("badarith"));
  return float(v);
}

export function p_erlang_add_1(a: BeamTerm): BeamTerm {
  if (!isNumber(a)) throw new BeamError(atom("badarith"));
  return a;
}

export function p_erlang_sub_1(a: BeamTerm): BeamTerm {
  if (typeof a === "number") {
    const r = -a;
    if (Number.isSafeInteger(r)) return r === 0 ? 0 : r;
    return -BigInt(a);
  }
  if (isInteger(a)) return normalizeInt(-toBigInt(a));
  if (isFloat(a)) return float(-a.value);
  throw new BeamError(atom("badarith"));
}

export function p_erlang_add_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (typeof a === "number" && typeof b === "number") {
    const r = a + b;
    if (Number.isSafeInteger(r)) return r;
    return BigInt(a) + BigInt(b);
  }
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) return normalizeInt(toBigInt(a) + toBigInt(b));
  return checkedFloat(toNumber(a) + toNumber(b));
}

export function p_erlang_sub_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (typeof a === "number" && typeof b === "number") {
    const r = a - b;
    if (Number.isSafeInteger(r)) return r;
    return BigInt(a) - BigInt(b);
  }
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) return normalizeInt(toBigInt(a) - toBigInt(b));
  return checkedFloat(toNumber(a) - toNumber(b));
}

export function p_erlang_mul_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (typeof a === "number" && typeof b === "number") {
    const r = a * b;
    if (Number.isSafeInteger(r)) return r === 0 ? 0 : r;
    return BigInt(a) * BigInt(b);
  }
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) return normalizeInt(toBigInt(a) * toBigInt(b));
  return checkedFloat(toNumber(a) * toNumber(b));
}

export function p_erlang_divf_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  const nb = toNumber(b);
  if (nb === 0) throw new BeamError(atom("badarith"));
  return checkedFloat(toNumber(a) / nb);
}

export function p_erlang_div_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (typeof a === "number" && typeof b === "number") {
    if (b === 0) throw new BeamError(atom("badarith"));
    const r = Math.trunc(a / b);
    return r === 0 ? 0 : r;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const bb = toBigInt(b);
  if (bb === 0n) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) / bb);
}

export function p_erlang_rem_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (typeof a === "number" && typeof b === "number") {
    if (b === 0) throw new BeamError(atom("badarith"));
    const r = a % b;
    return r === 0 ? 0 : r;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const bb = toBigInt(b);
  if (bb === 0n) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) % bb);
}

export function p_erlang_abs_1(a: BeamTerm): BeamTerm {
  if (typeof a === "number") return a < 0 ? -a : a;
  if (isInteger(a)) {
    const b = toBigInt(a);
    return normalizeInt(b < 0n ? -b : b);
  }
  if (isFloat(a)) return float(Math.abs(a.value));
  throw new BeamError(atom("badarg"));
}

export function p_erlang_band_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    a >= 0 &&
    a <= 0x7fffffff &&
    b >= 0 &&
    b <= 0x7fffffff
  ) {
    return a & b;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) & toBigInt(b));
}

export function p_erlang_bor_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    a >= 0 &&
    a <= 0x7fffffff &&
    b >= 0 &&
    b <= 0x7fffffff
  ) {
    return a | b;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) | toBigInt(b));
}

export function p_erlang_bxor_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    a >= 0 &&
    a <= 0x7fffffff &&
    b >= 0 &&
    b <= 0x7fffffff
  ) {
    return a ^ b;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) ^ toBigInt(b));
}

export function p_erlang_bsl_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    a >= 0 &&
    a <= 0xffff &&
    b >= 0 &&
    b <= 14
  ) {
    return a << b;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const shift = toBigInt(b);
  if (shift < 0n) return normalizeInt(toBigInt(a) >> -shift);
  return normalizeInt(toBigInt(a) << shift);
}

export function p_erlang_bsr_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    a >= 0 &&
    a <= 0x7fffffff &&
    b >= 0 &&
    b < 31
  ) {
    return a >> b;
  }
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const shift = toBigInt(b);
  if (shift < 0n) return normalizeInt(toBigInt(a) << -shift);
  return normalizeInt(toBigInt(a) >> shift);
}

export function p_erlang_bnot_1(a: BeamTerm): BeamTerm {
  if (typeof a === "number" && a >= -0x80000000 && a <= 0x7fffffff) {
    return ~a;
  }
  if (!isInteger(a)) throw new BeamError(atom("badarith"));
  return normalizeInt(~toBigInt(a));
}

export function p_erlang_float_1(a: BeamTerm): BeamTerm {
  if (isFloat(a)) return a;
  if (isInteger(a)) return checkedFloat(toNumber(a));
  throw new BeamError(atom("badarg"));
}

export function p_erlang_trunc_1(a: BeamTerm): BeamTerm {
  if (isInteger(a)) return a;
  if (isFloat(a)) return normalizeInt(BigInt(Math.trunc(a.value)));
  throw new BeamError(atom("badarg"));
}

export function p_erlang_round_1(a: BeamTerm): BeamTerm {
  if (isInteger(a)) return a;
  if (isFloat(a)) {
    const v = a.value;
    if (Number.isInteger(v)) return normalizeInt(BigInt(v));
    const t = Math.trunc(v);
    const r = Math.abs(v - t) >= 0.5 ? t + Math.sign(v) : t;
    return normalizeInt(BigInt(r));
  }
  throw new BeamError(atom("badarg"));
}

export function p_erlang_floor_1(a: BeamTerm): BeamTerm {
  if (isInteger(a)) return a;
  if (isFloat(a)) return normalizeInt(BigInt(Math.floor(a.value)));
  throw new BeamError(atom("badarg"));
}

export function p_erlang_ceil_1(a: BeamTerm): BeamTerm {
  if (isInteger(a)) return a;
  if (isFloat(a)) return normalizeInt(BigInt(Math.ceil(a.value)));
  throw new BeamError(atom("badarg"));
}

export function p_erlang_max_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return compareTerm(a, b) >= 0 ? a : b;
}

export function p_erlang_min_2(a: BeamTerm, b: BeamTerm): BeamTerm {
  return compareTerm(a, b) <= 0 ? a : b;
}

export const bif_erlang_add_1: BeamFn = (_vm, _p, [a]) => p_erlang_add_1(a);
export const bif_erlang_sub_1: BeamFn = (_vm, _p, [a]) => p_erlang_sub_1(a);
export const bif_erlang_add_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_add_2(a, b);
export const bif_erlang_sub_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_sub_2(a, b);
export const bif_erlang_mul_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_mul_2(a, b);
export const bif_erlang_divf_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_divf_2(a, b);
export const bif_erlang_div_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_div_2(a, b);
export const bif_erlang_rem_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_rem_2(a, b);
export const bif_erlang_abs_1: BeamFn = (_vm, _p, [a]) => p_erlang_abs_1(a);
export const bif_erlang_band_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_band_2(a, b);
export const bif_erlang_bor_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_bor_2(a, b);
export const bif_erlang_bxor_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_bxor_2(a, b);
export const bif_erlang_bsl_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_bsl_2(a, b);
export const bif_erlang_bsr_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_bsr_2(a, b);
export const bif_erlang_bnot_1: BeamFn = (_vm, _p, [a]) => p_erlang_bnot_1(a);
export const bif_erlang_float_1: BeamFn = (_vm, _p, [a]) => p_erlang_float_1(a);
export const bif_erlang_trunc_1: BeamFn = (_vm, _p, [a]) => p_erlang_trunc_1(a);
export const bif_erlang_round_1: BeamFn = (_vm, _p, [a]) => p_erlang_round_1(a);
export const bif_erlang_floor_1: BeamFn = (_vm, _p, [a]) => p_erlang_floor_1(a);
export const bif_erlang_ceil_1: BeamFn = (_vm, _p, [a]) => p_erlang_ceil_1(a);
export const bif_erlang_max_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_max_2(a, b);
export const bif_erlang_min_2: BeamFn = (_vm, _p, [a, b]) => p_erlang_min_2(a, b);

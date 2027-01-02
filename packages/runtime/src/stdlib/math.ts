import { BeamTerm, atom, float, isNumber, toNumber } from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

function numArg(t: BeamTerm): number {
  if (!isNumber(t)) throw new BeamError(atom("badarith"));
  return toNumber(t);
}

function checkedFloat(v: number): BeamTerm {
  if (!Number.isFinite(v)) throw new BeamError(atom("badarith"));
  return float(v);
}

// High-accuracy erf(x) (Abramowitz & Stegun 7.1.26, max error < 1.5e-7)
function erfImpl(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t);
  return sign * (1 - poly * Math.exp(-ax * ax));
}

export const bif_math_acos_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.acos(numArg(x)));
export const bif_math_acosh_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.acosh(numArg(x)));
export const bif_math_asin_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.asin(numArg(x)));
export const bif_math_asinh_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.asinh(numArg(x)));
export const bif_math_atan_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.atan(numArg(x)));
export const bif_math_atan2_2: BeamFn = (_vm, _p, [y, x]) =>
  checkedFloat(Math.atan2(numArg(y), numArg(x)));
export const bif_math_atanh_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.atanh(numArg(x)));
export const bif_math_ceil_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.ceil(numArg(x)));
export const bif_math_cos_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.cos(numArg(x)));
export const bif_math_cosh_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.cosh(numArg(x)));
export const bif_math_erf_1: BeamFn = (_vm, _p, [x]) => checkedFloat(erfImpl(numArg(x)));
export const bif_math_erfc_1: BeamFn = (_vm, _p, [x]) => checkedFloat(1 - erfImpl(numArg(x)));
export const bif_math_exp_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.exp(numArg(x)));
export const bif_math_floor_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.floor(numArg(x)));
export const bif_math_fmod_2: BeamFn = (_vm, _p, [x, y]) => {
  const b = numArg(y);
  if (b === 0) throw new BeamError(atom("badarith"));
  return checkedFloat(numArg(x) % b);
};
export const bif_math_log_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.log(numArg(x)));
export const bif_math_log2_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.log2(numArg(x)));
export const bif_math_log10_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.log10(numArg(x)));
export const bif_math_pi_0: BeamFn = () => float(Math.PI);
export const bif_math_pow_2: BeamFn = (_vm, _p, [x, y]) =>
  checkedFloat(Math.pow(numArg(x), numArg(y)));
export const bif_math_sin_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.sin(numArg(x)));
export const bif_math_sinh_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.sinh(numArg(x)));
export const bif_math_sqrt_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.sqrt(numArg(x)));
export const bif_math_tan_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.tan(numArg(x)));
export const bif_math_tanh_1: BeamFn = (_vm, _p, [x]) => checkedFloat(Math.tanh(numArg(x)));
export const bif_math_tau_0: BeamFn = () => float(Math.PI * 2);

export function createStdlibMathExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-math",
    setup(vm: BeamVM) {
      vm.registerBifs("math", {
        "acos/1": bif_math_acos_1,
        "acosh/1": bif_math_acosh_1,
        "asin/1": bif_math_asin_1,
        "asinh/1": bif_math_asinh_1,
        "atan/1": bif_math_atan_1,
        "atan2/2": bif_math_atan2_2,
        "atanh/1": bif_math_atanh_1,
        "ceil/1": bif_math_ceil_1,
        "cos/1": bif_math_cos_1,
        "cosh/1": bif_math_cosh_1,
        "erf/1": bif_math_erf_1,
        "erfc/1": bif_math_erfc_1,
        "exp/1": bif_math_exp_1,
        "floor/1": bif_math_floor_1,
        "fmod/2": bif_math_fmod_2,
        "log/1": bif_math_log_1,
        "log2/1": bif_math_log2_1,
        "log10/1": bif_math_log10_1,
        "pi/0": bif_math_pi_0,
        "pow/2": bif_math_pow_2,
        "sin/1": bif_math_sin_1,
        "sinh/1": bif_math_sinh_1,
        "sqrt/1": bif_math_sqrt_1,
        "tan/1": bif_math_tan_1,
        "tanh/1": bif_math_tanh_1,
        "tau/0": bif_math_tau_0
      });
    }
  };
}

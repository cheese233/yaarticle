import {
  BeamTerm,
  atom,
  binary,
  isAtom,
  isBinary,
  isInteger,
  isMap,
  mapGet
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

export const bif_beam_js_kernel_slice_binary_slice_2: BeamFn = (_vm, _p, [bin, range]) => {
  if (!isBinary(bin) || !isMap(range)) throw new BeamError(atom("badarg"));
  const structTag = mapGet(range, atom("__struct__"));
  if (!structTag || !isAtom(structTag) || structTag.name !== "Elixir.Range") {
    throw new BeamError(atom("badarg"));
  }
  const firstTerm = mapGet(range, atom("first"));
  const lastTerm = mapGet(range, atom("last"));
  const stepTerm = mapGet(range, atom("step"));
  if (!isInteger(firstTerm!) || !isInteger(lastTerm!)) throw new BeamError(atom("badarg"));
  const step = stepTerm !== undefined && isInteger(stepTerm) ? Number(stepTerm) : 1;
  if (step <= 0) {
    throw new BeamError(atom("badarg"), "binary_slice/2 requires a positive step");
  }
  const len = bin.bytes.length;
  let first = Number(firstTerm);
  let last = Number(lastTerm);
  if (first < 0) first = Math.max(0, len + first);
  if (last < 0) last = len + last;
  if (first >= len || last < first || last < 0) {
    return binary(new Uint8Array(0));
  }
  const clampedLast = Math.min(last, len - 1);
  if (step === 1) {
    return binary(bin.bytes.subarray(first, clampedLast + 1));
  }
  const out: number[] = [];
  for (let i = first; i <= clampedLast; i += step) {
    out.push(bin.bytes[i]);
  }
  return binary(out);
};

export const bif_beam_js_kernel_slice_binary_slice_3: BeamFn = (
  _vm,
  _p,
  [bin, startTerm, lengthTerm]
) => {
  if (!isBinary(bin) || !isInteger(startTerm) || !isInteger(lengthTerm)) {
    throw new BeamError(atom("badarg"));
  }
  const len = bin.bytes.length;
  const reqLen = Number(lengthTerm);
  if (reqLen < 0) throw new BeamError(atom("badarg"));
  let start = Number(startTerm);
  if (start < 0) start = len + start;
  if (start < 0) {
    // Negative start before beginning of binary returns empty binary in Elixir
    return binary(new Uint8Array(0));
  }
  if (start >= len || reqLen === 0) return binary(new Uint8Array(0));
  return binary(bin.bytes.subarray(start, Math.min(len, start + reqLen)));
};

export function createKernelSliceExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-slice",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_slice", {
        "binary_slice/2": bif_beam_js_kernel_slice_binary_slice_2,
        "binary_slice/3": bif_beam_js_kernel_slice_binary_slice_3
      });
    }
  };
}

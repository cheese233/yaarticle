import { BeamExtension, BeamVM } from "../vm.js";
import { createKernelAccessExtension } from "./access.js";
import { createKernelConvertExtension } from "./convert.js";
import { createKernelCoreExtension } from "./core.js";
import { createKernelEnumExtension } from "./enum.js";
import { createKernelExceptionExtension } from "./exception.js";
import { createKernelInspectExtension } from "./inspect.js";
import { createKernelMembershipExtension } from "./membership.js";
import { createKernelRegexExtension } from "./regex.js";
import { createKernelSliceExtension } from "./slice.js";
import { createKernelStructExtension } from "./struct.js";
import { createKernelTimeoutExtension } from "./timeout.js";

export * from "./access.js";
export * from "./core.js";
export * from "./inspect.js";
export * from "./regex.js";
export * from "./struct.js";
export * from "./slice.js";
export * from "./convert.js";
export * from "./timeout.js";
export * from "./exception.js";
export * from "./membership.js";
export * from "./enum.js";

/**
 * Opt-in extension registering all modular BeamJS Kernel primitives at once
 * (for dynamic `apply/3` or `Code.eval_string` sessions).
 * Individual AOT bundles import only the exact `bif_beam_js_kernel_*` exports
 * they statically call, keeping unused primitives 100% tree-shakeable.
 */
export function registerKernelPrimitives(vm: BeamVM): void {
  vm.extend(createKernelAccessExtension());
  vm.extend(createKernelCoreExtension());
  vm.extend(createKernelInspectExtension());
  vm.extend(createKernelRegexExtension());
  vm.extend(createKernelStructExtension());
  vm.extend(createKernelSliceExtension());
  vm.extend(createKernelConvertExtension());
  vm.extend(createKernelTimeoutExtension());
  vm.extend(createKernelExceptionExtension());
  vm.extend(createKernelMembershipExtension());
  vm.extend(createKernelEnumExtension());
}

export function createKernelPrimitivesExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-primitives",
    setup(vm: BeamVM) {
      registerKernelPrimitives(vm);
    }
  };
}

import { BeamExtension, BeamVM } from "./vm.js";

export * from "./terms.js";
export * from "./bs.js";
export * from "./scheduler.js";
export * from "./vm.js";
export * from "./bifs.js";
export * from "./kernel/index.js";
export * from "./stdlib/index.js";
export * from "./js_ffi.js";

export interface CreateVMOptions {
  extensions?: Array<BeamExtension | ((vm: BeamVM) => void)>;
}

/**
 * Creates a tree-shakeable BeamVM with zero pre-registered BIFs.
 * AOT-compiled modules (including remote `Code.eval_string`) register only the
 * exact BIFs they statically use.
 */
export function createVM(options: CreateVMOptions = {}): BeamVM {
  const vm = new BeamVM();
  if (options.extensions) {
    for (const ext of options.extensions) {
      vm.extend(ext);
    }
  }
  return vm;
}

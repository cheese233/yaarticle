import { registerCoreBifs } from "./bifs.js";
import { registerJsFfi } from "./js_ffi.js";
import { BeamExtension, BeamVM } from "./vm.js";

export * from "./terms.js";
export * from "./scheduler.js";
export * from "./vm.js";
export * from "./bifs.js";
export * from "./js_ffi.js";

export interface CreateVMOptions {
  extensions?: Array<BeamExtension | ((vm: BeamVM) => void)>;
}

/**
 * Creates a full BeamVM with all core Erlang BIFs and JS FFI pre-registered.
 */
export function createVM(options: CreateVMOptions = {}): BeamVM {
  const vm = new BeamVM();
  registerCoreBifs(vm);
  registerJsFfi(vm);
  if (options.extensions) {
    for (const ext of options.extensions) {
      vm.extend(ext);
    }
  }
  return vm;
}

/**
 * Creates a bare, tree-shakeable BeamVM with zero pre-registered BIFs.
 * AOT-compiled modules register only the exact BIFs they statically use.
 */
export function createMinimalVM(options: CreateVMOptions = {}): BeamVM {
  const vm = new BeamVM();
  if (options.extensions) {
    for (const ext of options.extensions) {
      vm.extend(ext);
    }
  }
  return vm;
}

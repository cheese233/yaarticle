import { registerCoreBifs } from "./bifs.js";
import { registerJsFfi } from "./js_ffi.js";
import { BeamExtension, BeamVM } from "./vm.js";

export * from "./terms.js";
export * from "./scheduler.js";
export * from "./vm.js";
export { registerCoreBifs } from "./bifs.js";
export { registerJsFfi } from "./js_ffi.js";

export interface CreateVMOptions {
  extensions?: Array<BeamExtension | ((vm: BeamVM) => void)>;
}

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

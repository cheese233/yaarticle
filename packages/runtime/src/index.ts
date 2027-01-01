import { registerCoreBifs } from "./bifs.js";
import { BeamVM } from "./vm.js";

export * from "./terms.js";
export * from "./scheduler.js";
export * from "./vm.js";
export { registerCoreBifs } from "./bifs.js";
export { registerJsFfi } from "./js_ffi.js";

export function createVM(): BeamVM {
  const vm = new BeamVM();
  registerCoreBifs(vm);
  return vm;
}

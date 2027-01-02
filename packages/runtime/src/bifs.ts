// Pure barrel re-exporting all modular OTP 29 :erlang & stdlib BIFs.
// Preserves 100% tree-shakeability ("sideEffects": false).
export * from "./bifs/arithmetic.js";
export * from "./bifs/compare.js";
export * from "./bifs/guards.js";
export * from "./bifs/collections.js";
export * from "./bifs/binary.js";
export * from "./bifs/etf.js";
export * from "./bifs/hash.js";
export * from "./bifs/processes.js";
export * from "./bifs/time.js";
export * from "./bifs/control.js";
export * from "./bifs/system.js";
export * from "./bifs/stdlib.js";
export * from "./bifs/registry.js";

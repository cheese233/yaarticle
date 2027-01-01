import {
  ATOM_NIL,
  ATOM_OK,
  BeamTerm,
  atom,
  binaryFromString,
  binaryToString,
  formatTerm,
  fromJs,
  isAtom,
  isBinary,
  isJsRef,
  isPid,
  jsRef,
  listToArray,
  toJs,
  toNumber,
  tuple
} from "./terms.js";
import { BeamError, BeamFn, BeamVM } from "./vm.js";

function keyToString(k: BeamTerm): string {
  if (isBinary(k)) return binaryToString(k);
  if (isAtom(k)) return k.name;
  return formatTerm(k);
}

// ---- Individual tree-shakeable :beam_js_ffi BIF exports ----

export const bif_beam_js_ffi_global_0: BeamFn = () => jsRef(globalThis);

export const bif_beam_js_ffi_get_2: BeamFn = (_vm, _proc, [objTerm, keyTerm]) => {
  const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
  if (target == null) return ATOM_NIL;
  const prop = (target as Record<string, unknown>)[keyToString(keyTerm)];
  return fromJs(prop);
};

export const bif_beam_js_ffi_get_ref_2: BeamFn = (_vm, _proc, [objTerm, keyTerm]) => {
  const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
  if (target == null) return ATOM_NIL;
  const prop = (target as Record<string, unknown>)[keyToString(keyTerm)];
  return prop == null ? ATOM_NIL : jsRef(prop);
};

export const bif_beam_js_ffi_set_3: BeamFn = (_vm, _proc, [objTerm, keyTerm, valTerm]) => {
  const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
  if (target == null) throw new BeamError(atom("badarg"), "Cannot set property on nil");
  (target as Record<string, unknown>)[keyToString(keyTerm)] = toJs(valTerm);
  return ATOM_OK;
};

export const bif_beam_js_ffi_call_3: BeamFn = (_vm, _proc, [objTerm, methodTerm, argsList]) => {
  const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
  if (target == null) throw new BeamError(atom("badarg"), "Cannot call method on nil");
  const methodName = keyToString(methodTerm);
  const fn = (target as Record<string, unknown>)[methodName];
  if (typeof fn !== "function") {
    throw new BeamError(atom("undef"), `JS method not found: ${methodName}`);
  }
  const jsArgs = listToArray(argsList).map(toJs);
  const result = Reflect.apply(fn, target, jsArgs);
  return fromJs(result);
};

export const bif_beam_js_ffi_new_2: BeamFn = (_vm, _proc, [ctorTerm, argsList]) => {
  const ctor = isJsRef(ctorTerm) ? ctorTerm.value : toJs(ctorTerm);
  if (typeof ctor !== "function") {
    throw new BeamError(atom("badarg"), "Expected JS constructor");
  }
  const jsArgs = listToArray(argsList).map(toJs);
  const instance = Reflect.construct(ctor as new (...a: unknown[]) => unknown, jsArgs);
  return jsRef(instance);
};

export const bif_beam_js_ffi_await_1: BeamFn = async (_vm, _proc, [promiseTerm]) => {
  const raw = isJsRef(promiseTerm) ? promiseTerm.value : toJs(promiseTerm);
  const resolved = await Promise.resolve(raw);
  return fromJs(resolved);
};

export const bif_beam_js_ffi_add_event_listener_4: BeamFn = (
  vmInstance,
  _proc,
  [targetTerm, eventNameTerm, pidTerm, tagTerm]
) => {
  const target = isJsRef(targetTerm) ? targetTerm.value : toJs(targetTerm);
  if (
    !target ||
    typeof (target as EventTarget).addEventListener !== "function" ||
    !isPid(pidTerm)
  ) {
    throw new BeamError(atom("badarg"), "Invalid EventTarget or PID");
  }
  const eventName = keyToString(eventNameTerm);
  const listener = (ev: Event) => {
    vmInstance.scheduler.send(
      pidTerm,
      tuple(tagTerm, binaryFromString(eventName), jsRef(ev))
    );
  };
  (target as EventTarget).addEventListener(eventName, listener);
  return jsRef(() => {
    (target as EventTarget).removeEventListener(eventName, listener);
  });
};

export const bif_beam_js_ffi_send_after_3: BeamFn = (
  vmInstance,
  _proc,
  [pidTerm, msgTerm, msTerm]
) => {
  if (!isPid(pidTerm)) throw new BeamError(atom("badarg"));
  const ms = toNumber(msTerm as number);
  const handle = setTimeout(() => {
    vmInstance.scheduler.send(pidTerm, msgTerm);
  }, ms);
  return jsRef(handle);
};

export const bif_beam_js_ffi_to_string_1: BeamFn = (_vm, _proc, [term]) => {
  if (isBinary(term)) return term;
  return binaryFromString(formatTerm(term));
};

export const bif_beam_js_ffi_console_log_1: BeamFn = (_vm, _proc, [term]) => {
  console.log(formatTerm(term));
  return ATOM_OK;
};

export function registerJsFfi(vm: BeamVM): void {
  vm.registerModule("beam_js_ffi", {
    "global/0": bif_beam_js_ffi_global_0,
    "get/2": bif_beam_js_ffi_get_2,
    "get_ref/2": bif_beam_js_ffi_get_ref_2,
    "set/3": bif_beam_js_ffi_set_3,
    "call/3": bif_beam_js_ffi_call_3,
    "new/2": bif_beam_js_ffi_new_2,
    "await/1": bif_beam_js_ffi_await_1,
    "add_event_listener/4": bif_beam_js_ffi_add_event_listener_4,
    "send_after/3": bif_beam_js_ffi_send_after_3,
    "to_string/1": bif_beam_js_ffi_to_string_1,
    "console_log/1": bif_beam_js_ffi_console_log_1
  });
}

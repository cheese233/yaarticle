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
import { BeamError, BeamVM } from "./vm.js";

function keyToString(k: BeamTerm): string {
  if (isBinary(k)) return binaryToString(k);
  if (isAtom(k)) return k.name;
  return formatTerm(k);
}

export function registerJsFfi(vm: BeamVM): void {
  vm.registerModule("beam_js_ffi", {
    // Return globalThis as opaque JsRef
    "global/0": () => jsRef(globalThis),

    // Property get (converts JS primitives to BEAM terms, objects to JsRef)
    "get/2": (_vm, _proc, [objTerm, keyTerm]) => {
      const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
      if (target == null) return ATOM_NIL;
      const prop = (target as Record<string, unknown>)[keyToString(keyTerm)];
      return fromJs(prop);
    },

    // Property get keeping opaque JsRef (or :nil if null/undefined)
    "get_ref/2": (_vm, _proc, [objTerm, keyTerm]) => {
      const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
      if (target == null) return ATOM_NIL;
      const prop = (target as Record<string, unknown>)[keyToString(keyTerm)];
      return prop == null ? ATOM_NIL : jsRef(prop);
    },

    // Property set
    "set/3": (_vm, _proc, [objTerm, keyTerm, valTerm]) => {
      const target = isJsRef(objTerm) ? objTerm.value : toJs(objTerm);
      if (target == null) throw new BeamError(atom("badarg"), "Cannot set property on nil");
      (target as Record<string, unknown>)[keyToString(keyTerm)] = toJs(valTerm);
      return ATOM_OK;
    },

    // Method call on JS object: call(obj, method_name, args_list)
    "call/3": (_vm, _proc, [objTerm, methodTerm, argsList]) => {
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
    },

    // Construct JS object with `new`
    "new/2": (_vm, _proc, [ctorTerm, argsList]) => {
      const ctor = isJsRef(ctorTerm) ? ctorTerm.value : toJs(ctorTerm);
      if (typeof ctor !== "function") {
        throw new BeamError(atom("badarg"), "Expected JS constructor");
      }
      const jsArgs = listToArray(argsList).map(toJs);
      const instance = Reflect.construct(ctor as new (...a: unknown[]) => unknown, jsArgs);
      return jsRef(instance);
    },

    // Await a JS Promise (wrapped in JsRef) directly inside the BEAM process async runner
    "await/1": async (_vm, _proc, [promiseTerm]) => {
      const raw = isJsRef(promiseTerm) ? promiseTerm.value : toJs(promiseTerm);
      const resolved = await Promise.resolve(raw);
      return fromJs(resolved);
    },

    // Attach DOM EventListener that sends `{tag, eventName, jsRef(event)}` to `pid`
    "add_event_listener/4": (vmInstance, _proc, [targetTerm, eventNameTerm, pidTerm, tagTerm]) => {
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
    },

    // Send a message to a PID after `ms` milliseconds
    "send_after/3": (vmInstance, _proc, [pidTerm, msgTerm, msTerm]) => {
      if (!isPid(pidTerm)) throw new BeamError(atom("badarg"));
      const ms = toNumber(msTerm as number);
      const handle = setTimeout(() => {
        vmInstance.scheduler.send(pidTerm, msgTerm);
      }, ms);
      return jsRef(handle);
    },

    // Format any BEAM term to UTF-8 binary (backing BeamJS.Kernel.to_string/1)
    "to_string/1": (_vm, _proc, [term]) => {
      if (isBinary(term)) return term;
      return binaryFromString(formatTerm(term));
    },

    // Console log helper
    "console_log/1": (_vm, _proc, [term]) => {
      console.log(formatTerm(term));
      return ATOM_OK;
    }
  });
}

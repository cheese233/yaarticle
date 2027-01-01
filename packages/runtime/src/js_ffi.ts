import {
  ATOM_NIL,
  ATOM_OK,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  formatTerm,
  fromJs,
  isAtom,
  isBinary,
  isJsRef,
  isMap,
  isPid,
  jsRef,
  listToArray,
  mapGet,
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

// ---- LiveView-style Island event binding & fine-grained slot patcher ----

const slotPrevCache = /*#__PURE__*/ new WeakMap<Element, Map<string, string>>();

function lookupStateValue(stateTerm: BeamTerm, key: string): BeamTerm | undefined {
  if (!isMap(stateTerm)) return undefined;
  const byAtom = mapGet(stateTerm, atom(key));
  if (byAtom !== undefined) return byAtom;
  return mapGet(stateTerm, binaryFromString(key));
}

function termToSlotString(t: BeamTerm | undefined): string {
  if (t === undefined) return "";
  if (isBinary(t)) return binaryToString(t);
  if (isAtom(t) && t.name === "nil") return "";
  return formatTerm(t);
}

function isTruthyTerm(t: BeamTerm | undefined): boolean {
  if (t === undefined) return false;
  if (isAtom(t) && (t.name === "false" || t.name === "nil")) return false;
  return true;
}

export const bif_beam_js_ffi_bind_island_2: BeamFn = (
  vmInstance,
  _proc,
  [rootTerm, pidTerm]
) => {
  const root = (isJsRef(rootTerm) ? rootTerm.value : toJs(rootTerm)) as HTMLElement | null;
  if (!root || typeof root.addEventListener !== "function" || !isPid(pidTerm)) {
    throw new BeamError(atom("badarg"), "bind_island expects (element, pid)");
  }

  const buildPayload = (el: HTMLElement): BeamTerm => {
    const entries: Array<[BeamTerm, BeamTerm]> = [];
    if ("value" in el) {
      entries.push([atom("value"), fromJs((el as HTMLInputElement).value)]);
    }
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("beam-value-")) {
        const key = attr.name.slice("beam-value-".length);
        entries.push([atom(key), binaryFromString(attr.value)]);
      }
    }
    return beamMap(entries);
  };

  const makeHandler = (attrName: string, preventDefault = false) => (ev: Event) => {
    const target = ev.target as HTMLElement | null;
    const matched = target?.closest?.(`[${attrName}]`) as HTMLElement | null;
    if (!matched || !root.contains(matched)) return;
    const eventName = matched.getAttribute(attrName);
    if (!eventName) return;
    if (preventDefault) ev.preventDefault();
    vmInstance.scheduler.send(
      pidTerm,
      tuple(atom("beam_event"), binaryFromString(eventName), buildPayload(matched))
    );
  };

  const onClick = makeHandler("beam-click");
  const onInput = makeHandler("beam-input");
  const onChange = makeHandler("beam-change");
  const onSubmit = makeHandler("beam-submit", true);

  root.addEventListener("click", onClick);
  root.addEventListener("input", onInput);
  root.addEventListener("change", onChange);
  root.addEventListener("submit", onSubmit);

  return jsRef(() => {
    root.removeEventListener("click", onClick);
    root.removeEventListener("input", onInput);
    root.removeEventListener("change", onChange);
    root.removeEventListener("submit", onSubmit);
  });
};

export const bif_beam_js_ffi_patch_slots_2: BeamFn = (
  _vm,
  _proc,
  [rootTerm, stateTerm]
) => {
  const root = (isJsRef(rootTerm) ? rootTerm.value : toJs(rootTerm)) as HTMLElement | null;
  if (!root || typeof root.querySelectorAll !== "function") {
    throw new BeamError(atom("badarg"), "patch_slots expects (element, state_map)");
  }

  const getElCache = (el: Element): Map<string, string> => {
    let m = slotPrevCache.get(el);
    if (!m) {
      m = new Map();
      slotPrevCache.set(el, m);
    }
    return m;
  };

  const elements: Element[] = [
    root,
    ...Array.from(
      root.querySelectorAll("[beam-text],[beam-html],[beam-value],[beam-show],[beam-class]")
    )
  ];

  for (const el of elements) {
    const cache = getElCache(el);

    const textKey = el.getAttribute("beam-text");
    if (textKey) {
      const next = termToSlotString(lookupStateValue(stateTerm, textKey));
      if (cache.get("text") !== next) {
        el.textContent = next;
        cache.set("text", next);
      }
    }

    const htmlKey = el.getAttribute("beam-html");
    if (htmlKey) {
      const next = termToSlotString(lookupStateValue(stateTerm, htmlKey));
      if (cache.get("html") !== next) {
        el.innerHTML = next;
        cache.set("html", next);
      }
    }

    const valueKey = el.getAttribute("beam-value");
    if (valueKey && "value" in el) {
      const next = termToSlotString(lookupStateValue(stateTerm, valueKey));
      if ((el as HTMLInputElement).value !== next) {
        (el as HTMLInputElement).value = next;
        cache.set("value", next);
      }
    }

    const showKey = el.getAttribute("beam-show");
    if (showKey) {
      const visible = isTruthyTerm(lookupStateValue(stateTerm, showKey));
      const flag = visible ? "1" : "0";
      if (cache.get("show") !== flag) {
        (el as HTMLElement).style.display = visible ? "" : "none";
        cache.set("show", flag);
      }
    }

    const classKey = el.getAttribute("beam-class");
    if (classKey) {
      const next = termToSlotString(lookupStateValue(stateTerm, classKey));
      if (cache.get("class") !== next) {
        el.className = next;
        cache.set("class", next);
      }
    }
  }

  return ATOM_OK;
};

export const bif_beam_js_ffi_cleanup_1: BeamFn = (_vm, _proc, [handleTerm]) => {
  const fn = isJsRef(handleTerm) ? handleTerm.value : toJs(handleTerm);
  if (typeof fn === "function") {
    (fn as () => void)();
  }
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
    "console_log/1": bif_beam_js_ffi_console_log_1,
    "bind_island/2": bif_beam_js_ffi_bind_island_2,
    "patch_slots/2": bif_beam_js_ffi_patch_slots_2,
    "cleanup/1": bif_beam_js_ffi_cleanup_1
  });
}

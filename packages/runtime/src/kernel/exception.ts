import {
  ATOM_NIL,
  ATOM_TRUE,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  formatTerm,
  isAtom,
  isBinary,
  isCons,
  isMap,
  isNil,
  isTuple,
  listToArray,
  mapGet,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

function makeExStruct(modName: string, fields: Array<[string, BeamTerm]>): BeamTerm {
  return beamMap([
    [atom("__struct__"), atom(modName)],
    [atom("__exception__"), ATOM_TRUE],
    ...fields.map(([k, v]) => [atom(k), v] as const)
  ]);
}

function normalizeErrorReason(reason: BeamTerm, errMessage?: string): BeamTerm {
  if (isMap(reason) && mapGet(reason, atom("__exception__")) === ATOM_TRUE) {
    return reason;
  }
  if (isAtom(reason)) {
    switch (reason.name) {
      case "badarith":
        return makeExStruct("Elixir.ArithmeticError", [
          ["message", binaryFromString("bad argument in arithmetic expression")]
        ]);
      case "badarg": {
        const msg =
          errMessage && !errMessage.startsWith("BEAM ") ? errMessage : "argument error";
        return makeExStruct("Elixir.ArgumentError", [["message", binaryFromString(msg)]]);
      }
      case "function_clause": {
        const msg =
          errMessage && errMessage.includes("no function clause")
            ? errMessage
            : "no function clause matching";
        return makeExStruct("Elixir.FunctionClauseError", [
          ["module", ATOM_NIL],
          ["function", ATOM_NIL],
          ["arity", ATOM_NIL],
          ["kind", ATOM_NIL],
          ["args", ATOM_NIL],
          ["clauses", ATOM_NIL],
          ["message", binaryFromString(msg)]
        ]);
      }
      case "undef":
        return makeExStruct("Elixir.UndefinedFunctionError", [
          ["module", ATOM_NIL],
          ["function", ATOM_NIL],
          ["arity", ATOM_NIL],
          ["reason", ATOM_NIL],
          ["message", errMessage ? binaryFromString(errMessage) : ATOM_NIL]
        ]);
      case "cond_clause":
      case "if_clause":
        return makeExStruct("Elixir.CondClauseError", [
          ["message", binaryFromString("no cond clause evaluated to a truthy value")]
        ]);
      case "badmap":
        return makeExStruct("Elixir.BadMapError", [["term", ATOM_NIL]]);
      case "badstruct":
        return makeExStruct("Elixir.BadStructError", [
          ["struct", ATOM_NIL],
          ["term", ATOM_NIL]
        ]);
      case "noproc":
      case "timeout_value":
      default:
        return makeExStruct("Elixir.ErlangError", [["original", reason]]);
    }
  }
  if (isTuple(reason) && reason.elements.length >= 2 && isAtom(reason.elements[0])) {
    const tag = reason.elements[0].name;
    const val = reason.elements[1];
    switch (tag) {
      case "badmatch":
        return makeExStruct("Elixir.MatchError", [["term", val]]);
      case "case_clause":
        return makeExStruct("Elixir.CaseClauseError", [["term", val]]);
      case "try_clause":
        return makeExStruct("Elixir.TryClauseError", [["term", val]]);
      case "with_clause":
      case "else_clause":
        return makeExStruct("Elixir.WithClauseError", [["term", val]]);
      case "badkey":
        return makeExStruct("Elixir.KeyError", [
          ["key", val],
          ["term", reason.elements[2] ?? ATOM_NIL],
          ["message", ATOM_NIL]
        ]);
      case "badmap":
        return makeExStruct("Elixir.BadMapError", [["term", val]]);
      case "badfun":
        return makeExStruct("Elixir.BadFunctionError", [["term", val]]);
      case "badarity":
        return makeExStruct("Elixir.BadArityError", [
          ["function", val],
          ["args", ATOM_NIL]
        ]);
      case "badbool":
        return makeExStruct("Elixir.BadBooleanError", [
          ["operator", val],
          ["term", reason.elements[2] ?? ATOM_NIL]
        ]);
      case "badboolean":
        return makeExStruct("Elixir.BadBooleanError", [
          ["term", val],
          ["operator", reason.elements[2] ?? ATOM_NIL]
        ]);
      default:
        return makeExStruct("Elixir.ErlangError", [["original", reason]]);
    }
  }
  return makeExStruct("Elixir.ErlangError", [["original", reason]]);
}

function formatExceptionMessage(ex: BeamTerm): string {
  if (!isMap(ex)) return formatTerm(ex);
  const msg = mapGet(ex, atom("message"));
  if (msg && isBinary(msg)) return binaryToString(msg);
  const st = mapGet(ex, atom("__struct__"));
  if (!st || !isAtom(st)) return formatTerm(ex);
  switch (st.name) {
    case "Elixir.KeyError": {
      const k = mapGet(ex, atom("key"));
      const t = mapGet(ex, atom("term"));
      return `key ${k !== undefined ? formatTerm(k) : "nil"} not found in: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.BadMapError": {
      const t = mapGet(ex, atom("term"));
      return `expected a map, got: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.BadBooleanError": {
      const op = mapGet(ex, atom("operator"));
      const t = mapGet(ex, atom("term"));
      const opName = op && isAtom(op) ? op.name : "boolean";
      return `expected a boolean on left-side of "${opName}", got: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.MatchError": {
      const t = mapGet(ex, atom("term"));
      return `no match of right hand side value: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.CaseClauseError": {
      const t = mapGet(ex, atom("term"));
      return `no case clause matching: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.WithClauseError": {
      const t = mapGet(ex, atom("term"));
      return `no with clause matching:\n\n    ${t !== undefined ? formatTerm(t) : "nil"}\n`;
    }
    case "Elixir.TryClauseError": {
      const t = mapGet(ex, atom("term"));
      return `no try clause matching: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.BadFunctionError": {
      const t = mapGet(ex, atom("term"));
      return `expected a function, got: ${t !== undefined ? formatTerm(t) : "nil"}`;
    }
    case "Elixir.ErlangError": {
      const orig = mapGet(ex, atom("original"));
      return `Erlang error: ${orig !== undefined ? formatTerm(orig) : "unknown"}`;
    }
    default:
      return st.name;
  }
}

export const bif_beam_js_kernel_exception_build_2: BeamFn = (
  vm,
  proc,
  [modOrVal, attrs]
) => {
  if (isAtom(modOrVal)) {
    if (vm.hasFunction(modOrVal.name, "exception", 1)) {
      return vm.callMaybeAsync(proc, modOrVal.name, "exception", 1, [attrs]);
    }
    if (isBinary(attrs)) {
      return makeExStruct(modOrVal.name, [["message", attrs]]);
    }
    if (isCons(attrs) || isNil(attrs)) {
      const fields: Array<[string, BeamTerm]> = [];
      let hasMsg = false;
      try {
        for (const item of listToArray(attrs)) {
          if (isTuple(item) && item.elements.length === 2 && isAtom(item.elements[0])) {
            if (item.elements[0].name === "message") hasMsg = true;
            fields.push([item.elements[0].name, item.elements[1]]);
          }
        }
      } catch {
        // fallback below
      }
      if (!hasMsg) {
        fields.push(["message", binaryFromString(formatTerm(attrs))]);
      }
      return makeExStruct(modOrVal.name, fields);
    }
    return makeExStruct(modOrVal.name, [["message", binaryFromString(formatTerm(attrs))]]);
  }
  if (isBinary(modOrVal)) {
    return makeExStruct("Elixir.RuntimeError", [["message", modOrVal]]);
  }
  if (isMap(modOrVal) && mapGet(modOrVal, atom("__exception__")) === ATOM_TRUE) {
    return modOrVal;
  }
  throw new BeamError(atom("badarg"), `Cannot raise non-exception: ${formatTerm(modOrVal)}`);
};

export const bif_beam_js_kernel_exception_dbg_3: BeamFn = (_vm, _p, [val, label, _opts]) => {
  const lbl = isBinary(label) ? binaryToString(label) : formatTerm(label);
  console.log(`[dbg] ${lbl} => ${formatTerm(val)}`);
  return val;
};

export const bif_Elixir_Exception_normalize_3: BeamFn = (_vm, _p, [kind, reason, stack]) => {
  if (isAtom(kind) && kind.name === "error") {
    const errMsg = stack instanceof BeamError ? stack.message : undefined;
    return normalizeErrorReason(reason, errMsg);
  }
  return reason;
};

function buildBuiltinException(
  structName: string,
  defaultFields: Array<[string, BeamTerm]>,
  attrs: BeamTerm
): BeamTerm {
  if (isBinary(attrs)) {
    return makeExStruct(structName, [
      ...defaultFields.filter(([k]) => k !== "message"),
      ["message", attrs]
    ]);
  }
  const map = new Map<string, BeamTerm>(defaultFields);
  if (isCons(attrs) || isNil(attrs)) {
    for (const item of listToArray(attrs)) {
      if (isTuple(item) && item.elements.length === 2 && isAtom(item.elements[0])) {
        map.set(item.elements[0].name, item.elements[1]);
      }
    }
  } else {
    map.set("message", binaryFromString(formatTerm(attrs)));
  }
  return makeExStruct(structName, [...map.entries()]);
}

export const bif_Elixir_ArgumentError_exception_1: BeamFn = (_vm, _p, [attrs]) =>
  buildBuiltinException(
    "Elixir.ArgumentError",
    [["message", binaryFromString("argument error")]],
    attrs
  );

export const bif_Elixir_RuntimeError_exception_1: BeamFn = (_vm, _p, [attrs]) =>
  buildBuiltinException(
    "Elixir.RuntimeError",
    [["message", binaryFromString("runtime error")]],
    attrs
  );

export const bif_Elixir_KeyError_exception_1: BeamFn = (_vm, _p, [attrs]) =>
  buildBuiltinException(
    "Elixir.KeyError",
    [
      ["key", atom("nil")],
      ["term", atom("nil")],
      ["message", atom("nil")]
    ],
    attrs
  );

export const bif_Elixir_Exception_message_1: BeamFn = (vm, proc, [ex]) => {
  if (isMap(ex)) {
    const st = mapGet(ex, atom("__struct__"));
    if (st && isAtom(st) && vm.hasFunction(st.name, "message", 1)) {
      return vm.callMaybeAsync(proc, st.name, "message", 1, [ex]);
    }
  }
  return binaryFromString(formatExceptionMessage(ex));
};

export const bif_elixir_erl_pass_no_parens_remote_2: BeamFn = (vm, proc, [target, field]) => {
  if (isMap(target)) {
    const val = mapGet(target, field);
    if (val !== undefined) return tuple(atom("ok"), val);
    return tuple(atom("error"), tuple(atom("badkey"), field, target));
  }
  if (isAtom(target) && isAtom(field)) {
    try {
      const res = vm.callMaybeAsync(proc, target.name, field.name, 0, []);
      if (res instanceof Promise) {
        return res.then(
          (val) => tuple(atom("ok"), val),
          (e: any) => tuple(atom("error"), e instanceof BeamError ? e.reason : atom("undef"))
        );
      }
      return tuple(atom("ok"), res);
    } catch (e: any) {
      return tuple(atom("error"), e instanceof BeamError ? e.reason : atom("undef"));
    }
  }
  return tuple(atom("error"), tuple(atom("badmap"), target));
};

export const bif_elixir_erl_pass_parens_map_field_2: BeamFn = (_vm, _p, [_key, val]) => val;

export function createKernelExceptionExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-exception",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_exception", {
        "build/2": bif_beam_js_kernel_exception_build_2,
        "dbg/3": bif_beam_js_kernel_exception_dbg_3
      });
      vm.registerBifs("Elixir.Exception", {
        "normalize/3": bif_Elixir_Exception_normalize_3,
        "message/1": bif_Elixir_Exception_message_1
      });
      vm.registerBifs("Elixir.ArgumentError", {
        "exception/1": bif_Elixir_ArgumentError_exception_1
      });
      vm.registerBifs("Elixir.RuntimeError", {
        "exception/1": bif_Elixir_RuntimeError_exception_1
      });
      vm.registerBifs("Elixir.KeyError", {
        "exception/1": bif_Elixir_KeyError_exception_1
      });
      vm.registerBifs("elixir_erl_pass", {
        "no_parens_remote/2": bif_elixir_erl_pass_no_parens_remote_2,
        "parens_map_field/2": bif_elixir_erl_pass_parens_map_field_2
      });
    }
  };
}

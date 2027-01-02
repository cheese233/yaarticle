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
  isMap,
  isTuple,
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

function normalizeErrorReason(reason: BeamTerm): BeamTerm {
  if (isMap(reason) && mapGet(reason, atom("__exception__")) === ATOM_TRUE) {
    return reason;
  }
  if (isAtom(reason)) {
    switch (reason.name) {
      case "badarith":
        return makeExStruct("Elixir.ArithmeticError", [
          ["message", binaryFromString("bad argument in arithmetic expression")]
        ]);
      case "badarg":
        return makeExStruct("Elixir.ArgumentError", [
          ["message", binaryFromString("argument error")]
        ]);
      case "function_clause":
        return makeExStruct("Elixir.FunctionClauseError", [
          ["module", ATOM_NIL],
          ["function", ATOM_NIL],
          ["arity", ATOM_NIL],
          ["kind", ATOM_NIL],
          ["args", ATOM_NIL],
          ["clauses", ATOM_NIL]
        ]);
      case "undef":
        return makeExStruct("Elixir.UndefinedFunctionError", [
          ["module", ATOM_NIL],
          ["function", ATOM_NIL],
          ["arity", ATOM_NIL],
          ["reason", ATOM_NIL],
          ["message", ATOM_NIL]
        ]);
      case "cond_clause":
      case "if_clause":
        return makeExStruct("Elixir.CondClauseError", [
          ["message", binaryFromString("no cond clause evaluated to a truthy value")]
        ]);
      case "badmap":
        return makeExStruct("Elixir.BadMapError", [["term", ATOM_NIL]]);
      case "badstruct":
        return makeExStruct("Elixir.BadStructError", [["struct", ATOM_NIL], ["term", ATOM_NIL]]);
      case "noproc":
        return makeExStruct("Elixir.ErlangError", [["original", reason]]);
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
        return makeExStruct("Elixir.BadArityError", [["function", val], ["args", ATOM_NIL]]);
      case "badboolean":
        return makeExStruct("Elixir.BadBooleanError", [["term", val], ["operator", ATOM_NIL]]);
      default:
        return makeExStruct("Elixir.ErlangError", [["original", reason]]);
    }
  }
  return makeExStruct("Elixir.ErlangError", [["original", reason]]);
}

export const bif_beam_js_kernel_exception_build_2: BeamFn = async (
  vm,
  proc,
  [modOrVal, attrs]
) => {
  if (isAtom(modOrVal)) {
    if (vm.hasFunction(modOrVal.name, "exception", 1)) {
      return vm.call(proc, modOrVal.name, "exception", 1, [attrs]);
    }
    const msg = isBinary(attrs) ? attrs : binaryFromString(formatTerm(attrs));
    return makeExStruct(modOrVal.name, [["message", msg]]);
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

export const bif_Elixir_Exception_normalize_3: BeamFn = (_vm, _p, [kind, reason, _stack]) => {
  if (isAtom(kind) && kind.name === "error") {
    return normalizeErrorReason(reason);
  }
  return reason;
};

export const bif_Elixir_Exception_message_1: BeamFn = (_vm, _p, [ex]) => {
  if (isMap(ex)) {
    const msg = mapGet(ex, atom("message"));
    if (msg && isBinary(msg)) return msg;
    const st = mapGet(ex, atom("__struct__"));
    return binaryFromString(st && isAtom(st) ? st.name : formatTerm(ex));
  }
  return binaryFromString(formatTerm(ex));
};

export const bif_elixir_erl_pass_no_parens_remote_2: BeamFn = async (vm, proc, [target, field]) => {
  if (isMap(target)) {
    const val = mapGet(target, field);
    if (val !== undefined) return tuple(atom("ok"), val);
    return tuple(atom("error"), tuple(atom("badkey"), field, target));
  }
  if (isAtom(target) && isAtom(field)) {
    try {
      const res = await vm.call(proc, target.name, field.name, 0, []);
      return tuple(atom("ok"), res);
    } catch (e: any) {
      return tuple(atom("error"), e instanceof BeamError ? e.reason : atom("undef"));
    }
  }
  return tuple(atom("error"), tuple(atom("badmap"), target));
};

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
      vm.registerBifs("elixir_erl_pass", {
        "no_parens_remote/2": bif_elixir_erl_pass_no_parens_remote_2
      });
    }
  };
}

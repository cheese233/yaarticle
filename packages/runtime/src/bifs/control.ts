import {
  ATOM_TRUE,
  BeamTerm,
  atom,
  binaryToString,
  formatTerm,
  isAtom,
  isBinary,
  isFun,
  isPid,
  listToArray
} from "../terms.js";
import { BeamError, BeamErrorKind, BeamFn } from "../vm.js";

export const bif_erlang_apply_2: BeamFn = (vm, proc, [fun, argsList]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  let args: BeamTerm[];
  try {
    args = listToArray(argsList);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  return vm.callFunMaybeAsync(proc, fun, args);
};

export const bif_erlang_apply_3: BeamFn = (vm, proc, [mod, fn, argsList]) => {
  if (!isAtom(mod) || !isAtom(fn)) throw new BeamError(atom("badarg"));
  let args: BeamTerm[];
  try {
    args = listToArray(argsList);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  return vm.callMaybeAsync(proc, mod.name, fn.name, args.length, args);
};

export const bif_erlang_error_1: BeamFn = (_vm, _p, [reason]) => {
  throw new BeamError(reason, `BEAM error: ${formatTerm(reason)}`, "error");
};

export const bif_erlang_error_2: BeamFn = (_vm, _p, [reason, args]) => {
  throw new BeamError(reason, `BEAM error: ${formatTerm(reason)} with ${formatTerm(args)}`, "error");
};

export const bif_erlang_error_3: BeamFn = (_vm, _p, [reason, args, _opts]) => {
  throw new BeamError(reason, `BEAM error: ${formatTerm(reason)} with ${formatTerm(args)}`, "error");
};

export const bif_erlang_throw_1: BeamFn = (_vm, _p, [val]) => {
  throw new BeamError(val, `BEAM throw: ${formatTerm(val)}`, "throw");
};

export const bif_erlang_exit_1: BeamFn = (_vm, _p, [reason]) => {
  throw new BeamError(reason, `BEAM exit: ${formatTerm(reason)}`, "exit");
};

export const bif_erlang_exit_2: BeamFn = (vm, proc, [pid, reason]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  vm.scheduler.sendExitSignal(proc.pid, pid, reason);
  return ATOM_TRUE;
};

export const bif_erlang_exit_3: BeamFn = (vm, proc, [pid, reason, _opts]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  vm.scheduler.sendExitSignal(proc.pid, pid, reason);
  return ATOM_TRUE;
};

export const bif_erlang_exit_signal_2: BeamFn = bif_erlang_exit_2;
export const bif_erlang_exit_signal_3: BeamFn = bif_erlang_exit_3;

export const bif_erlang_raise_2: BeamFn = (_vm, _p, [stack, reason]) => {
  if (stack instanceof BeamError) {
    throw new BeamError(reason, stack.message, stack.kind, stack.stacktrace);
  }
  throw new BeamError(reason, `BEAM raise: ${formatTerm(reason)}`, "error", stack);
};

export const bif_erlang_raise_3: BeamFn = (_vm, _p, [cls, reason, stack]) => {
  if (!isAtom(cls)) throw new BeamError(atom("badarg"));
  const kind: BeamErrorKind =
    cls.name === "throw" ? "throw" : cls.name === "exit" ? "exit" : "error";
  throw new BeamError(reason, `BEAM ${kind}: ${formatTerm(reason)}`, kind, stack);
};

export const bif_erlang_nif_error_1: BeamFn = (_vm, _p, [reason]) => {
  throw new BeamError(reason, `NIF error: ${formatTerm(reason)}`, "error");
};

export const bif_erlang_nif_error_2: BeamFn = (_vm, _p, [reason, args]) => {
  throw new BeamError(reason, `NIF error: ${formatTerm(reason)} with ${formatTerm(args)}`, "error");
};

export const bif_erlang_halt_0: BeamFn = () => {
  throw new BeamError(atom("halt"), "VM halted", "exit");
};

export const bif_erlang_halt_1: BeamFn = (_vm, _p, [status]) => {
  throw new BeamError(status, `VM halted with status ${formatTerm(status)}`, "exit");
};

export const bif_erlang_halt_2: BeamFn = (_vm, _p, [status, _opts]) => {
  throw new BeamError(status, `VM halted with status ${formatTerm(status)}`, "exit");
};

export const bif_erlang_display_1: BeamFn = (_vm, _p, [term]) => {
  console.log(formatTerm(term));
  return ATOM_TRUE;
};

export const bif_erlang_display_string_1: BeamFn = (_vm, _p, [str]) => {
  const text = isBinary(str) ? binaryToString(str) : formatTerm(str);
  console.log(text);
  return ATOM_TRUE;
};

export const bif_erlang_display_string_2: BeamFn = (_vm, _p, [_dev, str]) => {
  const text = isBinary(str) ? binaryToString(str) : formatTerm(str);
  console.log(text);
  return ATOM_TRUE;
};

export const bif_erlang_delay_trap_2: BeamFn = async (_vm, _p, [res, ms]) => {
  const delay = typeof ms === "number" ? ms : Number(ms);
  await new Promise((r) => setTimeout(r, Math.max(0, delay)));
  return res;
};

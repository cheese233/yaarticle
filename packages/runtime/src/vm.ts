import { BeamProcess, Scheduler } from "./scheduler.js";
import {
  BeamFun,
  BeamTerm,
  NIL,
  atom,
  isAtom,
  list,
  listToArray,
  tuple
} from "./terms.js";

export type DirectBeamFn = (
  vm: BeamVM,
  proc: BeamProcess,
  ...args: BeamTerm[]
) => Promise<BeamTerm | TailCall> | BeamTerm | TailCall;

export interface TailCall {
  readonly __tailCall: true;
  readonly __sentinel: boolean;
  readonly module: string;
  readonly fn: string;
  readonly arity: number;
  readonly args: BeamTerm[];
  readonly directFn: DirectBeamFn | null;
}

export type BeamFn = (
  vm: BeamVM,
  proc: BeamProcess,
  args: BeamTerm[]
) => Promise<BeamTerm | TailCall> | BeamTerm | TailCall;

export interface BeamExtension {
  readonly name: string;
  setup(vm: BeamVM): void;
}

export const TAIL_CALL: TailCall = /*#__PURE__*/ Object.freeze({
  __tailCall: true as const,
  __sentinel: true,
  module: "",
  fn: "",
  arity: 0,
  args: [],
  directFn: null
});

export function tailCall(
  module: string,
  fn: string,
  arity: number,
  args: BeamTerm[],
  directFn: DirectBeamFn | null = null
): TailCall {
  return { __tailCall: true, __sentinel: false, module, fn, arity, args, directFn };
}

export function tailCall0(proc: BeamProcess, fn: DirectBeamFn): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 0;
  return TAIL_CALL;
}

export function tailCall1(proc: BeamProcess, fn: DirectBeamFn, a0: BeamTerm): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 1;
  proc.tc0 = a0;
  return TAIL_CALL;
}

export function tailCall2(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 2;
  proc.tc0 = a0;
  proc.tc1 = a1;
  return TAIL_CALL;
}

export function tailCall3(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm,
  a2: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 3;
  proc.tc0 = a0;
  proc.tc1 = a1;
  proc.tc2 = a2;
  return TAIL_CALL;
}

export function tailCall4(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm,
  a2: BeamTerm,
  a3: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 4;
  proc.tc0 = a0;
  proc.tc1 = a1;
  proc.tc2 = a2;
  proc.tc3 = a3;
  return TAIL_CALL;
}

export function tailCall5(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm,
  a2: BeamTerm,
  a3: BeamTerm,
  a4: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 5;
  proc.tc0 = a0;
  proc.tc1 = a1;
  proc.tc2 = a2;
  proc.tc3 = a3;
  proc.tc4 = a4;
  return TAIL_CALL;
}

export function tailCall6(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm,
  a2: BeamTerm,
  a3: BeamTerm,
  a4: BeamTerm,
  a5: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 6;
  proc.tc0 = a0;
  proc.tc1 = a1;
  proc.tc2 = a2;
  proc.tc3 = a3;
  proc.tc4 = a4;
  proc.tc5 = a5;
  return TAIL_CALL;
}

export function tailCall7(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm,
  a2: BeamTerm,
  a3: BeamTerm,
  a4: BeamTerm,
  a5: BeamTerm,
  a6: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 7;
  proc.tc0 = a0;
  proc.tc1 = a1;
  proc.tc2 = a2;
  proc.tc3 = a3;
  proc.tc4 = a4;
  proc.tc5 = a5;
  proc.tc6 = a6;
  return TAIL_CALL;
}

export function tailCall8(
  proc: BeamProcess,
  fn: DirectBeamFn,
  a0: BeamTerm,
  a1: BeamTerm,
  a2: BeamTerm,
  a3: BeamTerm,
  a4: BeamTerm,
  a5: BeamTerm,
  a6: BeamTerm,
  a7: BeamTerm
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = 8;
  proc.tc0 = a0;
  proc.tc1 = a1;
  proc.tc2 = a2;
  proc.tc3 = a3;
  proc.tc4 = a4;
  proc.tc5 = a5;
  proc.tc6 = a6;
  proc.tc7 = a7;
  return TAIL_CALL;
}

export function tailCallN(
  proc: BeamProcess,
  fn: DirectBeamFn,
  args: BeamTerm[]
): TailCall {
  proc.tcFn = fn;
  proc.tcArity = args.length;
  proc.tcExtra = args;
  return TAIL_CALL;
}

export function isTailCall(val: unknown): val is TailCall {
  return (
    typeof val === "object" &&
    val !== null &&
    (val as TailCall).__tailCall === true
  );
}

function invokeDirect(
  fn: DirectBeamFn,
  vm: BeamVM,
  proc: BeamProcess,
  args: BeamTerm[]
): Promise<BeamTerm | TailCall> | BeamTerm | TailCall {
  switch (args.length) {
    case 0:
      return fn(vm, proc);
    case 1:
      return fn(vm, proc, args[0]);
    case 2:
      return fn(vm, proc, args[0], args[1]);
    case 3:
      return fn(vm, proc, args[0], args[1], args[2]);
    case 4:
      return fn(vm, proc, args[0], args[1], args[2], args[3]);
    case 5:
      return fn(vm, proc, args[0], args[1], args[2], args[3], args[4]);
    case 6:
      return fn(vm, proc, args[0], args[1], args[2], args[3], args[4], args[5]);
    default:
      return fn(vm, proc, ...args);
  }
}

function dispatchTailCall(
  vm: BeamVM,
  proc: BeamProcess,
  tc: TailCall
): Promise<BeamTerm | TailCall> | BeamTerm | TailCall {
  if (tc.__sentinel) {
    const fn = proc.tcFn as DirectBeamFn | null;
    const arity = proc.tcArity;
    proc.tcFn = null;
    if (fn !== null) {
      switch (arity) {
        case 0:
          return fn(vm, proc);
        case 1:
          return fn(vm, proc, proc.tc0);
        case 2:
          return fn(vm, proc, proc.tc0, proc.tc1);
        case 3:
          return fn(vm, proc, proc.tc0, proc.tc1, proc.tc2);
        case 4:
          return fn(vm, proc, proc.tc0, proc.tc1, proc.tc2, proc.tc3);
        case 5:
          return fn(vm, proc, proc.tc0, proc.tc1, proc.tc2, proc.tc3, proc.tc4);
        case 6:
          return fn(vm, proc, proc.tc0, proc.tc1, proc.tc2, proc.tc3, proc.tc4, proc.tc5);
        case 7:
          return fn(
            vm,
            proc,
            proc.tc0,
            proc.tc1,
            proc.tc2,
            proc.tc3,
            proc.tc4,
            proc.tc5,
            proc.tc6
          );
        case 8:
          return fn(
            vm,
            proc,
            proc.tc0,
            proc.tc1,
            proc.tc2,
            proc.tc3,
            proc.tc4,
            proc.tc5,
            proc.tc6,
            proc.tc7
          );
        default: {
          const extra = proc.tcExtra!;
          proc.tcExtra = null;
          return fn(vm, proc, ...extra);
        }
      }
    }
    const mod = proc.tcMod;
    const name = proc.tcName;
    const extra = proc.tcExtra!;
    proc.tcExtra = null;
    return vm.invokeOne(proc, mod, name, arity, extra);
  }
  const fn = tc.directFn;
  if (fn !== null && fn !== undefined) {
    return invokeDirect(fn, vm, proc, tc.args);
  }
  return vm.invokeOne(proc, tc.module, tc.fn, tc.arity, tc.args);
}

export function runSync(
  vm: BeamVM,
  proc: BeamProcess,
  res: BeamTerm | TailCall
): BeamTerm {
  let cur: BeamTerm | TailCall = res;
  while (isTailCall(cur)) {
    cur = dispatchTailCall(vm, proc, cur) as BeamTerm | TailCall;
  }
  return cur;
}

export function runMaybeAsync(
  vm: BeamVM,
  proc: BeamProcess,
  res: Promise<BeamTerm | TailCall> | BeamTerm | TailCall
): Promise<BeamTerm> | BeamTerm {
  let cur = res;
  while (true) {
    if (cur instanceof Promise) {
      return runAsync(vm, proc, cur);
    }
    if (!isTailCall(cur)) {
      return cur;
    }
    cur = dispatchTailCall(vm, proc, cur);
  }
}

export async function runAsync(
  vm: BeamVM,
  proc: BeamProcess,
  res: Promise<BeamTerm | TailCall> | BeamTerm | TailCall
): Promise<BeamTerm> {
  let cur = res instanceof Promise ? await res : res;
  while (isTailCall(cur)) {
    if (--proc.reductions <= 0 || proc.suspended) {
      await vm.scheduler.maybeYield(proc);
    }
    const next = dispatchTailCall(vm, proc, cur);
    cur = next instanceof Promise ? await next : next;
  }
  return cur;
}

export type BeamErrorKind = "error" | "throw" | "exit";

export class BeamError extends Error {
  readonly kind: BeamErrorKind;
  readonly reason: BeamTerm;
  readonly stacktrace: BeamTerm;

  constructor(
    reason: BeamTerm,
    message?: string,
    kind: BeamErrorKind = "error",
    stacktrace: BeamTerm = NIL
  ) {
    super(message ?? `BEAM ${kind}`);
    this.name = "BeamError";
    this.kind = kind;
    this.reason = reason;
    this.stacktrace = stacktrace;
  }
}

export class BeamVM {
  readonly scheduler = new Scheduler();
  private readonly modules = new Map<string, Map<string, BeamFn>>();
  private readonly moduleExports = new Map<string, Set<string>>();
  private readonly extensions = new Set<string>();

  registerModule(
    moduleName: string,
    functions: Record<string, BeamFn>,
    exportedKeys?: string[]
  ): this {
    let mod = this.modules.get(moduleName);
    if (!mod) {
      mod = new Map();
      this.modules.set(moduleName, mod);
    }
    let exp = this.moduleExports.get(moduleName);
    if (!exp) {
      exp = new Set();
      this.moduleExports.set(moduleName, exp);
    }
    for (const [key, fn] of Object.entries(functions)) {
      mod.set(key, fn);
      if (!exportedKeys) {
        exp.add(key);
      }
    }
    if (exportedKeys) {
      for (const key of exportedKeys) {
        exp.add(key);
      }
    }
    return this;
  }

  registerBif(
    moduleName: string,
    fnName: string,
    arity: number,
    fn: BeamFn
  ): this {
    return this.registerModule(moduleName, { [`${fnName}/${arity}`]: fn });
  }

  registerBifs(moduleName: string, functions: Record<string, BeamFn>): this {
    return this.registerModule(moduleName, functions);
  }

  getBif(moduleName: string, fnName: string, arity: number): BeamFn | undefined {
    return this.modules.get(moduleName)?.get(`${fnName}/${arity}`);
  }

  extend(extension: BeamExtension | ((vm: BeamVM) => void)): this {
    if (typeof extension === "function") {
      extension(this);
    } else {
      extension.setup(this);
      this.extensions.add(extension.name);
    }
    return this;
  }

  hasExtension(name: string): boolean {
    return this.extensions.has(name);
  }

  private resolveModuleName(moduleName: string): string {
    if (
      moduleName === "Elixir.Kernel" &&
      !this.modules.has("Elixir.Kernel") &&
      this.modules.has("Elixir.BeamJS.Kernel")
    ) {
      return "Elixir.BeamJS.Kernel";
    }
    return moduleName;
  }

  hasFunction(moduleName: string, fnName: string, arity: number): boolean {
    const resolved = this.resolveModuleName(moduleName);
    const mod = this.modules.get(resolved);
    return mod ? mod.has(`${fnName}/${arity}`) : false;
  }

  hasExportedFunction(moduleName: string, fnName: string, arity: number): boolean {
    const resolved = this.resolveModuleName(moduleName);
    const exp = this.moduleExports.get(resolved);
    if (exp) return exp.has(`${fnName}/${arity}`);
    return this.hasFunction(resolved, fnName, arity);
  }

  hasModule(moduleName: string): boolean {
    return this.modules.has(this.resolveModuleName(moduleName));
  }

  loadedModules(): string[] {
    return [...this.modules.keys()];
  }

  getModuleFunctions(moduleName: string): Array<[string, number]> {
    const mod = this.modules.get(moduleName);
    if (!mod) return [];
    const out: Array<[string, number]> = [];
    for (const key of mod.keys()) {
      const idx = key.lastIndexOf("/");
      if (idx > 0) {
        out.push([key.slice(0, idx), Number(key.slice(idx + 1))]);
      }
    }
    return out;
  }

  deleteModule(moduleName: string): boolean {
    this.moduleExports.delete(moduleName);
    return this.modules.delete(moduleName);
  }

  private lookup(moduleName: string, fnName: string, arity: number): BeamFn {
    const resolved = this.resolveModuleName(moduleName);
    const mod = this.modules.get(resolved);
    const key = `${fnName}/${arity}`;
    const fn = mod?.get(key);
    if (!fn) {
      if (mod && (fnName === "__info__" || fnName === "module_info")) {
        const exp = this.moduleExports.get(resolved);
        const keys = exp ? [...exp] : [...mod.keys()];
        const toFAs = (listKeys: string[], stripPrefix = 0, arityDelta = 0) =>
          list(
            ...listKeys.map((k) => {
              const idx = k.lastIndexOf("/");
              return tuple(atom(k.slice(stripPrefix, idx)), Number(k.slice(idx + 1)) + arityDelta);
            })
          );
        if (fnName === "__info__" && arity === 1) {
          return (_v, _p, [what]) => {
            if (!isAtom(what)) throw new BeamError(atom("badarg"));
            switch (what.name) {
              case "module": return atom(moduleName);
              case "functions": return toFAs(keys.filter((k) => !k.startsWith("MACRO-") && k !== "__info__/1"));
              case "macros": return toFAs(keys.filter((k) => k.startsWith("MACRO-")), 6, -1);
              case "compile":
              case "attributes": return NIL;
              case "struct": return atom("nil");
              default: throw new BeamError(atom("badarg"));
            }
          };
        }
        if (fnName === "module_info" && (arity === 0 || arity === 1)) {
          return (_v, _p, args) => {
            const exports = toFAs(keys);
            if (arity === 0) {
              return list(
                tuple(atom("module"), atom(moduleName)),
                tuple(atom("exports"), exports),
                tuple(atom("attributes"), NIL),
                tuple(atom("compile"), NIL)
              );
            }
            const what = args[0];
            if (!isAtom(what)) throw new BeamError(atom("badarg"));
            switch (what.name) {
              case "module": return atom(moduleName);
              case "exports": return exports;
              case "attributes":
              case "compile": return NIL;
              case "native": return atom("false");
              default: throw new BeamError(atom("badarg"));
            }
          };
        }
      }
      throw new BeamError(
        atom("undef"),
        `Undefined BEAM function: ${moduleName}.${key}`
      );
    }
    return fn;
  }

  invokeOne(
    proc: BeamProcess,
    moduleName: string,
    fnName: string,
    arity: number,
    args: BeamTerm[]
  ): Promise<BeamTerm | TailCall> | BeamTerm | TailCall {
    return this.lookup(moduleName, fnName, arity)(this, proc, args);
  }

  invokeSync(
    proc: BeamProcess,
    moduleName: string,
    fnName: string,
    arity: number,
    args: BeamTerm[]
  ): BeamTerm | TailCall {
    return this.lookup(moduleName, fnName, arity)(this, proc, args) as BeamTerm | TailCall;
  }

  callMaybeAsync(
    proc: BeamProcess,
    moduleName: string,
    fnName: string,
    arity: number,
    args: BeamTerm[]
  ): Promise<BeamTerm> | BeamTerm {
    const impl = this.lookup(moduleName, fnName, arity);
    return runMaybeAsync(this, proc, impl(this, proc, args));
  }

  callFunMaybeAsync(
    proc: BeamProcess,
    fun: BeamFun,
    args: BeamTerm[]
  ): Promise<BeamTerm> | BeamTerm {
    if (args.length !== fun.arity) {
      throw new BeamError(
        { tag: "tuple", elements: [atom("badarity"), { tag: "tuple", elements: [fun, NIL] }] },
        `Bad arity: expected ${fun.arity}, got ${args.length}`
      );
    }
    const fullArgs = fun.env.length > 0 ? [...args, ...fun.env] : args;
    const impl = this.lookup(fun.module, fun.name, fullArgs.length);
    return runMaybeAsync(this, proc, impl(this, proc, fullArgs));
  }

  async call(
    proc: BeamProcess,
    moduleName: string,
    fnName: string,
    arity: number,
    args: BeamTerm[]
  ): Promise<BeamTerm> {
    if (--proc.reductions <= 0 || proc.suspended) {
      await this.scheduler.maybeYield(proc);
    }
    const impl = this.lookup(moduleName, fnName, arity);
    const first = impl(this, proc, args);
    const res = runMaybeAsync(this, proc, first);
    return res instanceof Promise ? await res : res;
  }

  async callFun(
    proc: BeamProcess,
    fun: BeamFun,
    args: BeamTerm[]
  ): Promise<BeamTerm> {
    const res = this.callFunMaybeAsync(proc, fun, args);
    return res instanceof Promise ? await res : res;
  }

  async apply(
    proc: BeamProcess,
    moduleName: string,
    fnName: string,
    argsList: BeamTerm
  ): Promise<BeamTerm> {
    const args = listToArray(argsList);
    return this.call(proc, moduleName, fnName, args.length, args);
  }

  async run(
    moduleName: string,
    fnName: string,
    args: BeamTerm[] = []
  ): Promise<BeamTerm> {
    return this.scheduler.runAndAwait((proc) =>
      this.call(proc, moduleName, fnName, args.length, args)
    );
  }
}

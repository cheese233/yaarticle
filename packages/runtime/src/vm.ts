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

export function tailCall(
  module: string,
  fn: string,
  arity: number,
  args: BeamTerm[],
  directFn: DirectBeamFn | null = null
): TailCall {
  return { __tailCall: true, module, fn, arity, args, directFn };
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

export function runSync(
  vm: BeamVM,
  proc: BeamProcess,
  res: BeamTerm | TailCall
): BeamTerm {
  let cur: BeamTerm | TailCall = res;
  while (isTailCall(cur)) {
    const fn = cur.directFn;
    if (fn !== null && fn !== undefined) {
      cur = invokeDirect(fn, vm, proc, cur.args) as BeamTerm | TailCall;
    } else {
      cur = vm.invokeSync(proc, cur.module, cur.fn, cur.arity, cur.args);
    }
  }
  return cur;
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
    const fn = cur.directFn;
    let next: Promise<BeamTerm | TailCall> | BeamTerm | TailCall;
    if (fn !== null && fn !== undefined) {
      next = invokeDirect(fn, vm, proc, cur.args);
    } else {
      next = vm.invokeOne(proc, cur.module, cur.fn, cur.arity, cur.args);
    }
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

  async call(
    proc: BeamProcess,
    moduleName: string,
    fnName: string,
    arity: number,
    args: BeamTerm[]
  ): Promise<BeamTerm> {
    let curMod = moduleName;
    let curFn = fnName;
    let curArity = arity;
    let curArgs = args;
    let directFn: DirectBeamFn | null | undefined = null;

    while (true) {
      if (--proc.reductions <= 0 || proc.suspended) {
        await this.scheduler.maybeYield(proc);
      }
      let res: Promise<BeamTerm | TailCall> | BeamTerm | TailCall;
      if (directFn) {
        res = invokeDirect(directFn, this, proc, curArgs);
      } else {
        const impl = this.lookup(curMod, curFn, curArity);
        res = impl(this, proc, curArgs);
      }
      if (res instanceof Promise) {
        res = await res;
      }
      if (isTailCall(res)) {
        curMod = res.module;
        curFn = res.fn;
        curArity = res.arity;
        curArgs = res.args;
        directFn = res.directFn;
        continue;
      }
      return res;
    }
  }

  async callFun(
    proc: BeamProcess,
    fun: BeamFun,
    args: BeamTerm[]
  ): Promise<BeamTerm> {
    if (args.length !== fun.arity) {
      throw new BeamError(
        { tag: "tuple", elements: [atom("badarity"), { tag: "tuple", elements: [fun, NIL] }] },
        `Bad arity: expected ${fun.arity}, got ${args.length}`
      );
    }
    const fullArgs = fun.env.length > 0 ? [...args, ...fun.env] : args;
    return this.call(proc, fun.module, fun.name, fullArgs.length, fullArgs);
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

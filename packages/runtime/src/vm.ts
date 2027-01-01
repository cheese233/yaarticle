import { BeamProcess, Scheduler } from "./scheduler.js";
import {
  BeamBinary,
  BeamFun,
  BeamTerm,
  binary,
  binaryFromString,
  isBinary,
  isInteger,
  listToArray,
  toNumber
} from "./terms.js";

export interface TailCall {
  readonly __tailCall: true;
  readonly module: string;
  readonly fn: string;
  readonly arity: number;
  readonly args: BeamTerm[];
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
  args: BeamTerm[]
): TailCall {
  return { __tailCall: true, module, fn, arity, args };
}

export function isTailCall(val: unknown): val is TailCall {
  return (
    typeof val === "object" &&
    val !== null &&
    (val as TailCall).__tailCall === true
  );
}

export class BeamError extends Error {
  readonly reason: BeamTerm;
  constructor(reason: BeamTerm, message?: string) {
    super(message ?? `BEAM error`);
    this.name = "BeamError";
    this.reason = reason;
  }
}

export type BsCreateSegment =
  | { type: "string"; value: string }
  | { type: "binary"; value: BeamTerm }
  | { type: "utf8"; value: BeamTerm }
  | { type: "integer"; value: BeamTerm; size: number }
  | { type: "append"; value: BeamTerm };

export class BeamVM {
  readonly scheduler = new Scheduler();
  private readonly modules = new Map<string, Map<string, BeamFn>>();
  private readonly extensions = new Set<string>();

  registerModule(moduleName: string, functions: Record<string, BeamFn>): this {
    let mod = this.modules.get(moduleName);
    if (!mod) {
      mod = new Map();
      this.modules.set(moduleName, mod);
    }
    for (const [key, fn] of Object.entries(functions)) {
      mod.set(key, fn);
    }
    return this;
  }

  /**
   * Registers or overrides a single BIF on any existing or new module.
   */
  registerBif(
    moduleName: string,
    fnName: string,
    arity: number,
    fn: BeamFn
  ): this {
    return this.registerModule(moduleName, { [`${fnName}/${arity}`]: fn });
  }

  /**
   * Merges a set of BIFs into an existing or new module (preserving existing functions).
   */
  registerBifs(moduleName: string, functions: Record<string, BeamFn>): this {
    return this.registerModule(moduleName, functions);
  }

  /**
   * Retrieves an existing BIF implementation (useful for extensions wrapping existing BIFs).
   */
  getBif(moduleName: string, fnName: string, arity: number): BeamFn | undefined {
    return this.modules.get(moduleName)?.get(`${fnName}/${arity}`);
  }

  /**
   * Applies a BeamExtension or setup callback to extend existing or new BIFs on this VM.
   */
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

  hasFunction(moduleName: string, fnName: string, arity: number): boolean {
    const mod = this.modules.get(moduleName);
    return mod ? mod.has(`${fnName}/${arity}`) : false;
  }

  private lookup(moduleName: string, fnName: string, arity: number): BeamFn {
    const mod = this.modules.get(moduleName);
    const key = `${fnName}/${arity}`;
    const fn = mod?.get(key);
    if (!fn) {
      throw new Error(`Undefined BEAM function: ${moduleName}.${key}`);
    }
    return fn;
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

    while (true) {
      await this.scheduler.maybeYield(proc);
      const impl = this.lookup(curMod, curFn, curArity);
      const res = await impl(this, proc, curArgs);
      if (isTailCall(res)) {
        curMod = res.module;
        curFn = res.fn;
        curArity = res.arity;
        curArgs = res.args;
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
    // OTP make_fun3 convention: local function arity = args.length + env.length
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

  bsCreateBin(segments: BsCreateSegment[]): BeamBinary {
    const chunks: Uint8Array[] = [];
    let totalLen = 0;

    for (const seg of segments) {
      let chunk: Uint8Array;
      switch (seg.type) {
        case "string":
          chunk = binaryFromString(seg.value).bytes;
          break;
        case "binary":
        case "append":
          if (!isBinary(seg.value)) {
            throw new Error("badarg: expected binary in bs_create_bin");
          }
          chunk = seg.value.bytes;
          break;
        case "utf8": {
          if (!isInteger(seg.value)) {
            throw new Error("badarg: expected integer codepoint for utf8");
          }
          const cp = toNumber(seg.value);
          chunk = binaryFromString(String.fromCodePoint(cp)).bytes;
          break;
        }
        case "integer": {
          if (!isInteger(seg.value)) {
            throw new Error("badarg: expected integer in bs_create_bin");
          }
          const byteCount = Math.max(1, Math.floor(seg.size / 8));
          const arr = new Uint8Array(byteCount);
          let v = BigInt(seg.value);
          for (let i = byteCount - 1; i >= 0; i--) {
            arr[i] = Number(v & 0xffn);
            v >>= 8n;
          }
          chunk = arr;
          break;
        }
      }
      chunks.push(chunk);
      totalLen += chunk.length;
    }

    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return binary(out);
  }
}

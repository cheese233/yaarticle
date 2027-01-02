import { BeamProcess, Scheduler } from "./scheduler.js";
import {
  BeamBinary,
  BeamFun,
  BeamTerm,
  NIL,
  atom,
  binary,
  binaryFromString,
  bitSize,
  bitstring,
  isBitstring,
  isInteger,
  isNumber,
  listToArray,
  numberToFloat16,
  toBigInt,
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

export type BsCreateSegment =
  | { type: "string"; value: string }
  | { type: "bytes"; value: number[] }
  | { type: "binary"; value: BeamTerm; size?: number | "all" }
  | { type: "append"; value: BeamTerm }
  | { type: "utf8"; value: BeamTerm }
  | { type: "utf16"; value: BeamTerm; little?: boolean }
  | { type: "utf32"; value: BeamTerm; little?: boolean }
  | { type: "integer"; value: BeamTerm; size: number; signed?: boolean; little?: boolean }
  | { type: "float"; value: BeamTerm; size: number; little?: boolean };

class BitBuilder {
  private bytes: number[] = [];
  private bitLen = 0;

  pushBit(bit: number): void {
    const byteIdx = this.bitLen >> 3;
    if (byteIdx >= this.bytes.length) {
      this.bytes.push(0);
    }
    if (bit & 1) {
      this.bytes[byteIdx] |= 1 << (7 - (this.bitLen & 7));
    }
    this.bitLen++;
  }

  pushByte(b: number): void {
    const v = b & 0xff;
    if ((this.bitLen & 7) === 0) {
      this.bytes.push(v);
      this.bitLen += 8;
    } else {
      for (let k = 7; k >= 0; k--) {
        this.pushBit((v >> k) & 1);
      }
    }
  }

  pushBytes(arr: Uint8Array | number[]): void {
    if ((this.bitLen & 7) === 0) {
      for (let i = 0; i < arr.length; i++) {
        this.bytes.push(arr[i] & 0xff);
      }
      this.bitLen += arr.length * 8;
    } else {
      for (let i = 0; i < arr.length; i++) {
        this.pushByte(arr[i]);
      }
    }
  }

  pushBitsFromBinary(bin: BeamBinary, bitsToTake: number): void {
    const avail = bitSize(bin);
    if (bitsToTake > avail) {
      throw new BeamError(atom("badarg"), "binary segment shorter than requested size");
    }
    if ((this.bitLen & 7) === 0 && (bitsToTake & 7) === 0) {
      const byteCount = bitsToTake >> 3;
      for (let i = 0; i < byteCount; i++) {
        this.bytes.push(bin.bytes[i]);
      }
      this.bitLen += bitsToTake;
      return;
    }
    for (let i = 0; i < bitsToTake; i++) {
      const bit = (bin.bytes[i >> 3] >> (7 - (i & 7))) & 1;
      this.pushBit(bit);
    }
  }

  pushInt(val: bigint, bits: number, little: boolean): void {
    if (bits < 0) throw new BeamError(atom("badarg"), "negative bit size");
    if (bits === 0) return;
    if (little && bits >= 8 && (bits & 7) === 0) {
      const numBytes = bits >> 3;
      let v = val;
      for (let i = 0; i < numBytes; i++) {
        this.pushByte(Number(v & 0xffn));
        v >>= 8n;
      }
    } else if (little && bits > 8) {
      const fullBytes = bits >> 3;
      const remBits = bits & 7;
      let v = val;
      for (let i = 0; i < fullBytes; i++) {
        this.pushByte(Number(v & 0xffn));
        v >>= 8n;
      }
      for (let k = remBits - 1; k >= 0; k--) {
        this.pushBit(Number((v >> BigInt(k)) & 1n));
      }
    } else {
      for (let k = bits - 1; k >= 0; k--) {
        this.pushBit(Number((val >> BigInt(k)) & 1n));
      }
    }
  }

  finish(): BeamBinary {
    const out = new Uint8Array(this.bytes);
    if ((this.bitLen & 7) === 0) {
      return binary(out);
    }
    return bitstring(out, this.bitLen);
  }
}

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

  hasFunction(moduleName: string, fnName: string, arity: number): boolean {
    const mod = this.modules.get(moduleName);
    return mod ? mod.has(`${fnName}/${arity}`) : false;
  }

  hasModule(moduleName: string): boolean {
    return this.modules.has(moduleName);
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
    return this.modules.delete(moduleName);
  }

  private lookup(moduleName: string, fnName: string, arity: number): BeamFn {
    const mod = this.modules.get(moduleName);
    const key = `${fnName}/${arity}`;
    const fn = mod?.get(key);
    if (!fn) {
      throw new BeamError(
        atom("undef"),
        `Undefined BEAM function: ${moduleName}.${key}`
      );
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
    if (args.length !== fun.arity) {
      throw new BeamError(
        { tag: "tuple", elements: [atom("badarity"), { tag: "tuple", elements: [fun, NIL] }] },
        `Bad arity: expected ${fun.arity}, got ${args.length}`
      );
    }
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
    const builder = new BitBuilder();

    for (const seg of segments) {
      switch (seg.type) {
        case "string":
          builder.pushBytes(binaryFromString(seg.value).bytes);
          break;
        case "bytes":
          builder.pushBytes(seg.value);
          break;
        case "binary":
        case "append": {
          if (!isBitstring(seg.value)) {
            throw new BeamError(atom("badarg"), "expected bitstring in bs_create_bin");
          }
          const avail = bitSize(seg.value);
          const wanted =
            seg.type === "binary" && typeof seg.size === "number" ? seg.size : avail;
          if (wanted < 0 || wanted > avail) {
            throw new BeamError(atom("badarg"), "invalid binary segment size");
          }
          builder.pushBitsFromBinary(seg.value, wanted);
          break;
        }
        case "utf8": {
          if (!isInteger(seg.value)) {
            throw new BeamError(atom("badarg"), "expected integer codepoint for utf8");
          }
          const cp = toNumber(seg.value);
          if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
            throw new BeamError(atom("badarg"), "invalid unicode codepoint");
          }
          builder.pushBytes(binaryFromString(String.fromCodePoint(cp)).bytes);
          break;
        }
        case "utf16": {
          if (!isInteger(seg.value)) {
            throw new BeamError(atom("badarg"), "expected integer codepoint for utf16");
          }
          const cp = toNumber(seg.value);
          if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
            throw new BeamError(atom("badarg"), "invalid unicode codepoint");
          }
          const little = Boolean(seg.little);
          if (cp < 0x10000) {
            const buf = new Uint8Array(2);
            new DataView(buf.buffer).setUint16(0, cp, little);
            builder.pushBytes(buf);
          } else {
            const u = cp - 0x10000;
            const hi = 0xd800 + (u >> 10);
            const lo = 0xdc00 + (u & 0x3ff);
            const buf = new Uint8Array(4);
            const dv = new DataView(buf.buffer);
            dv.setUint16(0, hi, little);
            dv.setUint16(2, lo, little);
            builder.pushBytes(buf);
          }
          break;
        }
        case "utf32": {
          if (!isInteger(seg.value)) {
            throw new BeamError(atom("badarg"), "expected integer codepoint for utf32");
          }
          const cp = toNumber(seg.value);
          if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
            throw new BeamError(atom("badarg"), "invalid unicode codepoint");
          }
          const buf = new Uint8Array(4);
          new DataView(buf.buffer).setUint32(0, cp, Boolean(seg.little));
          builder.pushBytes(buf);
          break;
        }
        case "integer": {
          if (!isInteger(seg.value)) {
            throw new BeamError(atom("badarg"), "expected integer in bs_create_bin");
          }
          builder.pushInt(toBigInt(seg.value), seg.size, Boolean(seg.little));
          break;
        }
        case "float": {
          if (!isNumber(seg.value)) {
            throw new BeamError(atom("badarg"), "expected number for float segment");
          }
          const num = toNumber(seg.value);
          const little = Boolean(seg.little);
          if (seg.size === 16) {
            const buf = new Uint8Array(2);
            new DataView(buf.buffer).setUint16(0, numberToFloat16(num), little);
            builder.pushBytes(buf);
          } else if (seg.size === 32) {
            const buf = new Uint8Array(4);
            new DataView(buf.buffer).setFloat32(0, num, little);
            builder.pushBytes(buf);
          } else if (seg.size === 64) {
            const buf = new Uint8Array(8);
            new DataView(buf.buffer).setFloat64(0, num, little);
            builder.pushBytes(buf);
          } else {
            throw new BeamError(atom("badarg"), `invalid float size: ${seg.size}`);
          }
          break;
        }
      }
    }

    return builder.finish();
  }
}

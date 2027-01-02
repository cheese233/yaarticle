// BEAM Term representation in pure ESNext TypeScript

export interface BeamAtom {
  readonly tag: "atom";
  readonly name: string;
}

export interface BeamFloat {
  readonly tag: "float";
  readonly value: number;
}

export interface BeamTuple {
  readonly tag: "tuple";
  readonly elements: readonly BeamTerm[];
}

export interface BeamNil {
  readonly tag: "nil";
}

export interface BeamCons {
  readonly tag: "cons";
  readonly head: BeamTerm;
  readonly tail: BeamTerm;
}

export interface BeamBinary {
  readonly tag: "binary";
  readonly bytes: Uint8Array;
  /** Total number of bits (always present for monomorphic V8 Hidden Class). */
  readonly bitLength: number;
}

export interface BeamMap {
  readonly tag: "map";
  readonly entries: readonly (readonly [BeamTerm, BeamTerm])[];
}

export interface BeamPid {
  readonly tag: "pid";
  readonly id: number;
}

export interface BeamPort {
  readonly tag: "port";
  readonly id: number;
}

export interface BeamRef {
  readonly tag: "ref";
  readonly id: number;
}

export interface BeamFun {
  readonly tag: "fun";
  readonly module: string;
  readonly name: string;
  readonly arity: number;
  readonly env: readonly BeamTerm[];
  readonly external: boolean;
}

export interface BeamJsRef {
  readonly tag: "js_ref";
  readonly value: unknown;
}

export type BeamInteger = number | bigint;

export type BeamTerm =
  | BeamInteger
  | BeamFloat
  | BeamAtom
  | BeamTuple
  | BeamNil
  | BeamCons
  | BeamBinary
  | BeamMap
  | BeamPid
  | BeamPort
  | BeamRef
  | BeamFun
  | BeamJsRef;

// Interned atoms for O(1) identity checks
const atomCache = /*#__PURE__*/ new Map<string, BeamAtom>();

export function atom(name: string): BeamAtom {
  let a = atomCache.get(name);
  if (!a) {
    a = Object.freeze({ tag: "atom", name });
    atomCache.set(name, a);
  }
  return a;
}

export function existingAtom(name: string): BeamAtom | undefined {
  return atomCache.get(name);
}

export const ATOM_TRUE = /*#__PURE__*/ atom("true");
export const ATOM_FALSE = /*#__PURE__*/ atom("false");
export const ATOM_NIL = /*#__PURE__*/ atom("nil");
export const ATOM_OK = /*#__PURE__*/ atom("ok");
export const ATOM_ERROR = /*#__PURE__*/ atom("error");
export const ATOM_UNDEFINED = /*#__PURE__*/ atom("undefined");

export const NIL: BeamNil = /*#__PURE__*/ Object.freeze({ tag: "nil" });

const textEncoder = /*#__PURE__*/ new TextEncoder();
const textDecoder = /*#__PURE__*/ new TextDecoder("utf-8", { fatal: false });

export function float(value: number): BeamFloat {
  return { tag: "float", value };
}

export function tuple(...elements: BeamTerm[]): BeamTuple {
  return { tag: "tuple", elements };
}

export function cons(head: BeamTerm, tail: BeamTerm): BeamCons {
  return { tag: "cons", head, tail };
}

export function list(...items: BeamTerm[]): BeamNil | BeamCons {
  let acc: BeamNil | BeamCons = NIL;
  for (let i = items.length - 1; i >= 0; i--) {
    acc = cons(items[i], acc);
  }
  return acc;
}

export function listToArray(term: BeamTerm): BeamTerm[] {
  const out: BeamTerm[] = [];
  let cur: BeamTerm = term;
  while (isCons(cur)) {
    out.push(cur.head);
    cur = cur.tail;
  }
  if (!isNil(cur)) {
    throw new Error("Expected proper list");
  }
  return out;
}

export function bitSize(bin: BeamBinary): number {
  return bin.bitLength;
}

export function binary(bytes: Uint8Array | number[]): BeamBinary {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return { tag: "binary", bytes: arr, bitLength: arr.length * 8 };
}

export function bitstring(bytes: Uint8Array | number[], bitLength: number): BeamBinary {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const totalBytes = Math.ceil(bitLength / 8);
  const remBits = bitLength & 7;
  // When masking trailing bits, ALWAYS copy so we never mutate a shared ArrayBuffer
  if (remBits !== 0 && totalBytes > 0) {
    const copy = arr.slice(0, totalBytes);
    const mask = (0xff << (8 - remBits)) & 0xff;
    copy[copy.length - 1] &= mask;
    return { tag: "binary", bytes: copy, bitLength };
  }
  const trimmed = arr.length === totalBytes ? arr : arr.subarray(0, totalBytes);
  return { tag: "binary", bytes: trimmed, bitLength };
}

export function binaryFromString(str: string): BeamBinary {
  const bytes = textEncoder.encode(str);
  return { tag: "binary", bytes, bitLength: bytes.length * 8 };
}

export function binaryFromBase64(b64: string): BeamBinary {
  const raw = atob(b64);
  const len = raw.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return { tag: "binary", bytes, bitLength: len * 8 };
}

export function binaryToString(bin: BeamBinary): string {
  return textDecoder.decode(bin.bytes);
}

export function port(id: number): BeamPort {
  return Object.freeze({ tag: "port", id });
}

export interface BsMatchState {
  readonly bytes: Uint8Array;
  readonly bitLength: number;
  bitPos: number;
}

export function bsStartMatch(term: BeamTerm | BsMatchState): BsMatchState | null {
  if (typeof term === "object" && term !== null && "bitPos" in term) {
    return term as BsMatchState;
  }
  if (!isBitstring(term as BeamTerm)) return null;
  const bin = term as BeamBinary;
  return { bytes: bin.bytes, bitLength: bitSize(bin), bitPos: 0 };
}

function getBit(bytes: Uint8Array, bitIndex: number): number {
  return (bytes[bitIndex >> 3] >> (7 - (bitIndex & 7))) & 1;
}

export function bsReadInt(
  ctx: BsMatchState,
  bits: number,
  signed = false,
  little = false
): BeamInteger | null {
  if (bits < 0 || ctx.bitPos + bits > ctx.bitLength) return null;
  if (bits === 0) return 0;

  // Ultra-hot byte-aligned single-byte Smi fast path (Jason, Makeup, HPAX)
  if (bits === 8 && (ctx.bitPos & 7) === 0) {
    const b = ctx.bytes[ctx.bitPos >> 3];
    ctx.bitPos += 8;
    return signed && b >= 128 ? b - 256 : b;
  }

  // Zero-BigInt 32-bit fast path (byte-aligned 16/24/32-bit & big-endian unaligned 1..32-bit)
  if (bits <= 32) {
    const bytes = ctx.bytes;
    if ((ctx.bitPos & 7) === 0 && (bits & 7) === 0) {
      const bytePos = ctx.bitPos >> 3;
      let u: number;
      if (little) {
        if (bits === 16) {
          u = bytes[bytePos] | (bytes[bytePos + 1] << 8);
        } else if (bits === 24) {
          u = bytes[bytePos] | (bytes[bytePos + 1] << 8) | (bytes[bytePos + 2] << 16);
        } else {
          u =
            (bytes[bytePos] |
              (bytes[bytePos + 1] << 8) |
              (bytes[bytePos + 2] << 16) |
              (bytes[bytePos + 3] << 24)) >>>
            0;
        }
      } else {
        if (bits === 16) {
          u = (bytes[bytePos] << 8) | bytes[bytePos + 1];
        } else if (bits === 24) {
          u = (bytes[bytePos] << 16) | (bytes[bytePos + 1] << 8) | bytes[bytePos + 2];
        } else {
          u =
            ((bytes[bytePos] << 24) |
              (bytes[bytePos + 1] << 16) |
              (bytes[bytePos + 2] << 8) |
              bytes[bytePos + 3]) >>>
            0;
        }
      }
      ctx.bitPos += bits;
      if (signed) {
        const shift = 32 - bits;
        return (u << shift) >> shift;
      }
      return u;
    }

    if (!little || bits <= 8) {
      const startBit = ctx.bitPos;
      let u = 0;
      for (let i = 0; i < bits; i++) {
        const bi = startBit + i;
        u = (u << 1) | ((bytes[bi >> 3] >> (7 - (bi & 7))) & 1);
      }
      ctx.bitPos = startBit + bits;
      if (signed) {
        const shift = 32 - bits;
        return (u << shift) >> shift;
      }
      return u >>> 0;
    }
  }

  let val = 0n;
  if (little && bits >= 8 && (bits & 7) === 0) {
    const numBytes = bits >> 3;
    const raw = new Uint8Array(numBytes);
    if ((ctx.bitPos & 7) === 0) {
      const bytePos = ctx.bitPos >> 3;
      raw.set(ctx.bytes.subarray(bytePos, bytePos + numBytes));
    } else {
      for (let b = 0; b < numBytes; b++) {
        let byteVal = 0;
        for (let k = 0; k < 8; k++) {
          byteVal = (byteVal << 1) | getBit(ctx.bytes, ctx.bitPos + b * 8 + k);
        }
        raw[b] = byteVal;
      }
    }
    for (let b = numBytes - 1; b >= 0; b--) {
      val = (val << 8n) | BigInt(raw[b]);
    }
  } else if (little && bits > 8) {
    // Unaligned little-endian: whole bytes reversed + trailing partial byte in MSB
    const fullBytes = bits >> 3;
    const remBits = bits & 7;
    const parts: bigint[] = [];
    for (let b = 0; b < fullBytes; b++) {
      let byteVal = 0n;
      for (let k = 0; k < 8; k++) {
        byteVal = (byteVal << 1n) | BigInt(getBit(ctx.bytes, ctx.bitPos + b * 8 + k));
      }
      parts.push(byteVal);
    }
    let tailVal = 0n;
    for (let k = 0; k < remBits; k++) {
      tailVal = (tailVal << 1n) | BigInt(getBit(ctx.bytes, ctx.bitPos + fullBytes * 8 + k));
    }
    val = tailVal;
    for (let b = fullBytes - 1; b >= 0; b--) {
      val = (val << 8n) | parts[b];
    }
  } else {
    for (let i = 0; i < bits; i++) {
      val = (val << 1n) | BigInt(getBit(ctx.bytes, ctx.bitPos + i));
    }
  }

  ctx.bitPos += bits;
  if (signed && bits > 0) {
    const signBit = 1n << BigInt(bits - 1);
    if ((val & signBit) !== 0n) {
      val -= 1n << BigInt(bits);
    }
  }
  return normalizeInt(val);
}

function float16ToNumber(u16: number): number {
  const sign = (u16 & 0x8000) !== 0 ? -1 : 1;
  const exp = (u16 >> 10) & 0x1f;
  const frac = u16 & 0x3ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (frac / 1024);
  if (exp === 31) return frac === 0 ? sign * Infinity : NaN;
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

export function numberToFloat16(val: number): number {
  const buf = new ArrayBuffer(4);
  const dv = new DataView(buf);
  dv.setFloat32(0, val, false);
  const bits = dv.getUint32(0, false);
  const sign = (bits >> 16) & 0x8000;
  let exp = ((bits >> 23) & 0xff) - 127 + 15;
  let mant = bits & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

export function bsReadFloat(
  ctx: BsMatchState,
  bits: number,
  little = false
): BeamFloat | null {
  if ((bits !== 16 && bits !== 32 && bits !== 64) || ctx.bitPos + bits > ctx.bitLength) {
    return null;
  }
  const numBytes = bits >> 3;
  const buf = new Uint8Array(numBytes);
  if ((ctx.bitPos & 7) === 0) {
    const bytePos = ctx.bitPos >> 3;
    buf.set(ctx.bytes.subarray(bytePos, bytePos + numBytes));
  } else {
    for (let b = 0; b < numBytes; b++) {
      let byteVal = 0;
      for (let k = 0; k < 8; k++) {
        byteVal = (byteVal << 1) | getBit(ctx.bytes, ctx.bitPos + b * 8 + k);
      }
      buf[b] = byteVal;
    }
  }
  const dv = new DataView(buf.buffer);
  let num: number;
  if (bits === 16) {
    num = float16ToNumber(dv.getUint16(0, little));
  } else if (bits === 32) {
    num = dv.getFloat32(0, little);
  } else {
    num = dv.getFloat64(0, little);
  }
  if (!Number.isFinite(num)) return null;
  ctx.bitPos += bits;
  return float(num);
}

export function bsReadBinary(ctx: BsMatchState, bits: number): BeamBinary | null {
  if (bits < 0 || ctx.bitPos + bits > ctx.bitLength) return null;
  if (bits === 0) return binary(new Uint8Array(0));
  if ((ctx.bitPos & 7) === 0 && (bits & 7) === 0) {
    const start = ctx.bitPos >> 3;
    const len = bits >> 3;
    ctx.bitPos += bits;
    return binary(ctx.bytes.subarray(start, start + len));
  }
  const outBytes = new Uint8Array(Math.ceil(bits / 8));
  for (let i = 0; i < bits; i++) {
    const bit = getBit(ctx.bytes, ctx.bitPos + i);
    if (bit) {
      outBytes[i >> 3] |= 1 << (7 - (i & 7));
    }
  }
  ctx.bitPos += bits;
  return bitstring(outBytes, bits);
}

export function bsGetTail(ctx: BsMatchState): BeamBinary {
  const remBits = ctx.bitLength - ctx.bitPos;
  if (remBits <= 0) return binary(new Uint8Array(0));
  if ((ctx.bitPos & 7) === 0 && (remBits & 7) === 0) {
    return binary(ctx.bytes.subarray(ctx.bitPos >> 3, ctx.bitLength >> 3));
  }
  const outBytes = new Uint8Array(Math.ceil(remBits / 8));
  for (let i = 0; i < remBits; i++) {
    const bit = getBit(ctx.bytes, ctx.bitPos + i);
    if (bit) {
      outBytes[i >> 3] |= 1 << (7 - (i & 7));
    }
  }
  return bitstring(outBytes, remBits);
}

export function bsReadUtf8(ctx: BsMatchState): BeamInteger | null {
  if (ctx.bitPos + 8 > ctx.bitLength) return null;
  const saved = ctx.bitPos;
  const b0 = Number(bsReadInt(ctx, 8, false, false)!);
  if (b0 < 0x80) return b0;

  let cp = 0;
  let extra = 0;
  let minCp = 0;
  if ((b0 & 0xe0) === 0xc0) {
    cp = b0 & 0x1f;
    extra = 1;
    minCp = 0x80;
  } else if ((b0 & 0xf0) === 0xe0) {
    cp = b0 & 0x0f;
    extra = 2;
    minCp = 0x800;
  } else if ((b0 & 0xf8) === 0xf0) {
    cp = b0 & 0x07;
    extra = 3;
    minCp = 0x10000;
  } else {
    ctx.bitPos = saved;
    return null;
  }

  if (ctx.bitPos + extra * 8 > ctx.bitLength) {
    ctx.bitPos = saved;
    return null;
  }
  for (let i = 0; i < extra; i++) {
    const bi = Number(bsReadInt(ctx, 8, false, false)!);
    if ((bi & 0xc0) !== 0x80) {
      ctx.bitPos = saved;
      return null;
    }
    cp = (cp << 6) | (bi & 0x3f);
  }
  if (cp < minCp || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    ctx.bitPos = saved;
    return null;
  }
  return cp;
}

export function bsReadUtf16(ctx: BsMatchState, little = false): BeamInteger | null {
  if (ctx.bitPos + 16 > ctx.bitLength) return null;
  const saved = ctx.bitPos;
  const u1 = Number(bsReadInt(ctx, 16, false, little)!);
  if (u1 < 0xd800 || u1 > 0xdfff) return u1;
  if (u1 > 0xdbff || ctx.bitPos + 16 > ctx.bitLength) {
    ctx.bitPos = saved;
    return null;
  }
  const u2 = Number(bsReadInt(ctx, 16, false, little)!);
  if (u2 < 0xdc00 || u2 > 0xdfff) {
    ctx.bitPos = saved;
    return null;
  }
  return 0x10000 + ((u1 - 0xd800) << 10) + (u2 - 0xdc00);
}

export function bsReadUtf32(ctx: BsMatchState, little = false): BeamInteger | null {
  if (ctx.bitPos + 32 > ctx.bitLength) return null;
  const saved = ctx.bitPos;
  const cp = Number(bsReadInt(ctx, 32, false, little)!);
  if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    ctx.bitPos = saved;
    return null;
  }
  return cp;
}

export function bsMatchEq(ctx: BsMatchState, bits: number, expected: BeamInteger): boolean {
  if (bits < 0 || ctx.bitPos + bits > ctx.bitLength) return false;
  if (typeof expected === "number" && bits <= 32) {
    if (bits === 8 && (ctx.bitPos & 7) === 0) {
      if (ctx.bytes[ctx.bitPos >> 3] !== expected) return false;
      ctx.bitPos += 8;
      return true;
    }
    const saved = ctx.bitPos;
    const val = bsReadInt(ctx, bits, false, false);
    if (val !== expected) {
      ctx.bitPos = saved;
      return false;
    }
    return true;
  }
  const saved = ctx.bitPos;
  const val = bsReadInt(ctx, bits);
  if (val === null || toBigInt(val) !== toBigInt(expected)) {
    ctx.bitPos = saved;
    return false;
  }
  return true;
}

export function bsMatchString(ctx: BsMatchState, expected: string): boolean {
  const expectedBytes = textEncoder.encode(expected);
  const bits = expectedBytes.length * 8;
  if (ctx.bitPos + bits > ctx.bitLength) return false;
  if ((ctx.bitPos & 7) === 0) {
    const bytePos = ctx.bitPos >> 3;
    for (let i = 0; i < expectedBytes.length; i++) {
      if (ctx.bytes[bytePos + i] !== expectedBytes[i]) return false;
    }
    ctx.bitPos += bits;
    return true;
  }
  for (let i = 0; i < expectedBytes.length; i++) {
    let byteVal = 0;
    for (let k = 0; k < 8; k++) {
      byteVal = (byteVal << 1) | getBit(ctx.bytes, ctx.bitPos + i * 8 + k);
    }
    if (byteVal !== expectedBytes[i]) return false;
  }
  ctx.bitPos += bits;
  return true;
}

export function bsMatchBytes(
  ctx: BsMatchState,
  expectedBytes: number[] | Uint8Array,
  bitLen: number = expectedBytes.length * 8
): boolean {
  if (bitLen < 0 || ctx.bitPos + bitLen > ctx.bitLength) return false;
  if (bitLen === 0) return true;
  if ((ctx.bitPos & 7) === 0 && (bitLen & 7) === 0) {
    const bytePos = ctx.bitPos >> 3;
    const numBytes = bitLen >> 3;
    for (let i = 0; i < numBytes; i++) {
      if (ctx.bytes[bytePos + i] !== expectedBytes[i]) return false;
    }
    ctx.bitPos += bitLen;
    return true;
  }
  const fullBytes = bitLen >> 3;
  for (let i = 0; i < fullBytes; i++) {
    let byteVal = 0;
    for (let k = 0; k < 8; k++) {
      byteVal = (byteVal << 1) | getBit(ctx.bytes, ctx.bitPos + i * 8 + k);
    }
    if (byteVal !== expectedBytes[i]) return false;
  }
  const remBits = bitLen & 7;
  for (let k = 0; k < remBits; k++) {
    const gotBit = getBit(ctx.bytes, ctx.bitPos + fullBytes * 8 + k);
    const expBit = (expectedBytes[fullBytes] >> (7 - k)) & 1;
    if (gotBit !== expBit) return false;
  }
  ctx.bitPos += bitLen;
  return true;
}

export function bsSkipBits(ctx: BsMatchState, bits: number): boolean {
  if (bits < 0 || ctx.bitPos + bits > ctx.bitLength) return false;
  ctx.bitPos += bits;
  return true;
}

// Adaptive O(1) V8 Map index for BeamMap with >= 8 entries.
// Stored via WeakMap with a lazy `.find(key)` handle attached by beamMap/mapPut/mapRemove,
// so programs that never construct maps tree-shake 100% of the hashing/indexing code.
const MAP_INDEX_THRESHOLD = 8;

interface BeamMapIndex {
  find(key: BeamTerm): number;
}

interface BuiltMapIndex {
  readonly prim: Map<string, number>;
  readonly compound: Map<number, number[]> | null;
}

const mapIndexCache = /*#__PURE__*/ new WeakMap<BeamMap, BeamMapIndex>();

function primKey(k: BeamTerm): string | null {
  if (typeof k === "number") return k === 0 ? "i0" : `i${k}`;
  if (typeof k === "bigint") return `i${k}`;
  switch (k.tag) {
    case "atom": return `a${k.name}`;
    case "float": return Object.is(k.value, -0) ? "f-0" : `f${k.value}`;
    case "binary":
      if ((k.bitLength & 7) === 0 && k.bytes.length <= 256) {
        let s = "b";
        for (let i = 0; i < k.bytes.length; i++) s += String.fromCharCode(k.bytes[i]);
        return s;
      }
      return null;
    case "nil": return "n";
    case "pid": return `p${k.id}`;
    case "port": return `o${k.id}`;
    case "ref": return `r${k.id}`;
    default: return null;
  }
}

function hashKey(t: BeamTerm, d = 0): number {
  let h = 0x811c9dc5;
  const mix = (v: number) => { h = Math.imul(h ^ v, 0x01000193) >>> 0; };
  if (d > 6) return h;
  const pk = primKey(t);
  if (pk !== null) {
    for (let i = 0; i < pk.length; i++) mix(pk.charCodeAt(i));
    return h;
  }
  const o = t as Exclude<BeamTerm, BeamInteger>;
  if (o.tag === "tuple") {
    mix(9);
    mix(o.elements.length);
    for (let i = 0; i < o.elements.length; i++) mix(hashKey(o.elements[i], d + 1));
  } else if (o.tag === "cons") {
    mix(10);
    let c: BeamTerm = o;
    for (let n = 0; isCons(c) && n < 16; n++, c = c.tail) mix(hashKey(c.head, d + 1));
    mix(hashKey(c, d + 1));
  } else if (o.tag === "binary") {
    mix(8);
    mix(o.bitLength);
    for (let i = 0, lim = Math.min(o.bytes.length, 32); i < lim; i++) mix(o.bytes[i]);
  } else if (o.tag === "map") {
    mix(11);
    mix(o.entries.length);
    let x = 0;
    for (const [k, v] of o.entries) x ^= hashKey(k, d + 1) ^ hashKey(v, d + 1);
    mix(x >>> 0);
  }
  return h;
}

function buildMapIndex(entries: readonly (readonly [BeamTerm, BeamTerm])[]): BuiltMapIndex {
  const prim = new Map<string, number>();
  let compound: Map<number, number[]> | null = null;
  for (let i = 0; i < entries.length; i++) {
    const k = entries[i][0];
    const pk = primKey(k);
    if (pk !== null) {
      prim.set(pk, i);
    } else {
      const h = hashKey(k);
      const b = (compound ??= new Map()).get(h);
      if (b) b.push(i);
      else compound.set(h, [i]);
    }
  }
  return { prim, compound };
}

function lookupBuiltIndex(
  idx: BuiltMapIndex,
  entries: readonly (readonly [BeamTerm, BeamTerm])[],
  key: BeamTerm
): number {
  const pk = primKey(key);
  if (pk !== null) return idx.prim.get(pk) ?? -1;
  const b = idx.compound?.get(hashKey(key));
  if (!b) return -1;
  for (let i = 0; i < b.length; i++) {
    if (eqExact(entries[b[i]][0], key)) return b[i];
  }
  return -1;
}

function attachLazyIndex(m: BeamMap, prebuilt?: BuiltMapIndex): void {
  if (m.entries.length < MAP_INDEX_THRESHOLD) return;
  let built: BuiltMapIndex | null = prebuilt ?? null;
  mapIndexCache.set(m, {
    find(key: BeamTerm): number {
      if (!built) built = buildMapIndex(m.entries);
      return lookupBuiltIndex(built, m.entries, key);
    }
  });
}

function findEntryIndex(m: BeamMap, key: BeamTerm): number {
  const idx = mapIndexCache.get(m);
  if (idx) return idx.find(key);
  const entries = m.entries;
  for (let i = 0; i < entries.length; i++) {
    if (eqExact(entries[i][0], key)) return i;
  }
  return -1;
}

export function beamMap(
  entries: readonly (readonly [BeamTerm, BeamTerm])[] = []
): BeamMap {
  // Deduplicate keys keeping last value (Erlang map literal semantics)
  const out: [BeamTerm, BeamTerm][] = [];
  if (entries.length < MAP_INDEX_THRESHOLD) {
    for (const [k, v] of entries) {
      const i = out.findIndex(([ek]) => eqExact(ek, k));
      if (i >= 0) out[i] = [k, v];
      else out.push([k, v]);
    }
    return { tag: "map", entries: out };
  }
  const prim = new Map<string, number>();
  let compound: Map<number, number[]> | null = null;
  for (const [k, v] of entries) {
    const pk = primKey(k);
    if (pk !== null) {
      const existing = prim.get(pk);
      if (existing !== undefined) out[existing] = [k, v];
      else {
        prim.set(pk, out.length);
        out.push([k, v]);
      }
    } else {
      const h = hashKey(k);
      const b = (compound ??= new Map()).get(h);
      const existing = b?.find((idx: number) => eqExact(out[idx][0], k));
      if (existing !== undefined) {
        out[existing] = [k, v];
      } else {
        if (b) b.push(out.length);
        else compound.set(h, [out.length]);
        out.push([k, v]);
      }
    }
  }
  const m: BeamMap = { tag: "map", entries: out };
  attachLazyIndex(m, { prim, compound });
  return m;
}

export function mapGet(m: BeamMap, key: BeamTerm): BeamTerm | undefined {
  const i = findEntryIndex(m, key);
  return i >= 0 ? m.entries[i][1] : undefined;
}

export function mapHasKey(m: BeamMap, key: BeamTerm): boolean {
  return findEntryIndex(m, key) >= 0;
}

export function mapPut(m: BeamMap, key: BeamTerm, val: BeamTerm): BeamMap {
  const i = findEntryIndex(m, key);
  const next = m.entries.slice() as [BeamTerm, BeamTerm][];
  if (i >= 0) {
    next[i] = [key, val];
  } else {
    next.push([key, val]);
  }
  const out: BeamMap = { tag: "map", entries: next };
  attachLazyIndex(out);
  return out;
}

export function mapRemove(m: BeamMap, key: BeamTerm): BeamMap {
  const i = findEntryIndex(m, key);
  if (i < 0) return m;
  const next = m.entries.slice() as [BeamTerm, BeamTerm][];
  next.splice(i, 1);
  const out: BeamMap = { tag: "map", entries: next };
  attachLazyIndex(out);
  return out;
}

export function makeFun(
  module: string,
  name: string,
  arity: number,
  env: readonly BeamTerm[] = [],
  external = false
): BeamFun {
  return { tag: "fun", module, name, arity, env, external };
}

export function jsRef(value: unknown): BeamJsRef {
  return { tag: "js_ref", value };
}

// Type guards
export function isInteger(t: BeamTerm): t is BeamInteger {
  return typeof t === "number" || typeof t === "bigint";
}

export function isFloat(t: BeamTerm): t is BeamFloat {
  return typeof t === "object" && t !== null && t.tag === "float";
}

export function isNumber(t: BeamTerm): t is BeamInteger | BeamFloat {
  return isInteger(t) || isFloat(t);
}

export function isAtom(t: BeamTerm): t is BeamAtom {
  return typeof t === "object" && t !== null && t.tag === "atom";
}

export function isBoolean(t: BeamTerm): t is BeamAtom {
  return t === ATOM_TRUE || t === ATOM_FALSE;
}

export function isTuple(t: BeamTerm): t is BeamTuple {
  return typeof t === "object" && t !== null && t.tag === "tuple";
}

export function isNil(t: BeamTerm): t is BeamNil {
  return t === NIL || (typeof t === "object" && t !== null && t.tag === "nil");
}

export function isCons(t: BeamTerm): t is BeamCons {
  return typeof t === "object" && t !== null && t.tag === "cons";
}

export function isList(t: BeamTerm): t is BeamNil | BeamCons {
  return isNil(t) || isCons(t);
}

export function isBitstring(t: BeamTerm): t is BeamBinary {
  return typeof t === "object" && t !== null && t.tag === "binary";
}

export function isBinary(t: BeamTerm): t is BeamBinary {
  return isBitstring(t) && (bitSize(t) & 7) === 0;
}

export function isMap(t: BeamTerm): t is BeamMap {
  return typeof t === "object" && t !== null && t.tag === "map";
}

export function isPid(t: BeamTerm): t is BeamPid {
  return typeof t === "object" && t !== null && t.tag === "pid";
}

export function isPort(t: BeamTerm): t is BeamPort {
  return typeof t === "object" && t !== null && t.tag === "port";
}

export function isRef(t: BeamTerm): t is BeamRef {
  return typeof t === "object" && t !== null && t.tag === "ref";
}

export function isFun(t: BeamTerm): t is BeamFun {
  return typeof t === "object" && t !== null && t.tag === "fun";
}

export function isJsRef(t: BeamTerm): t is BeamJsRef {
  return typeof t === "object" && t !== null && t.tag === "js_ref";
}

export function toNumber(t: BeamInteger | BeamFloat): number {
  if (typeof t === "number") return t;
  if (typeof t === "bigint") return Number(t);
  return t.value;
}

export function toBigInt(t: BeamInteger): bigint {
  return typeof t === "bigint" ? t : BigInt(t);
}

export function normalizeInt(n: bigint): BeamInteger {
  if (n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(n);
  }
  return n;
}

function compareBigIntAndFloat(bi: bigint, fl: number): number {
  if (!Number.isFinite(fl)) return fl > 0 ? -1 : 1;
  if (Number.isInteger(fl)) {
    const fb = BigInt(fl);
    return bi < fb ? -1 : bi > fb ? 1 : 0;
  }
  const floorBi = BigInt(Math.floor(fl));
  return bi <= floorBi ? -1 : 1;
}

export function compareNumbers(
  a: BeamInteger | BeamFloat,
  b: BeamInteger | BeamFloat
): number {
  if (isInteger(a) && isInteger(b)) {
    const ba = toBigInt(a);
    const bb = toBigInt(b);
    return ba < bb ? -1 : ba > bb ? 1 : 0;
  }
  if (isInteger(a) && isFloat(b)) {
    return compareBigIntAndFloat(toBigInt(a), b.value);
  }
  if (isFloat(a) && isInteger(b)) {
    return -compareBigIntAndFloat(toBigInt(b), a.value);
  }
  const na = (a as BeamFloat).value;
  const nb = (b as BeamFloat).value;
  return na < nb ? -1 : na > nb ? 1 : 0;
}

// Exact equality (=:=) — OTP 29 semantics (0.0 =:= -0.0 is false)
export function eqExact(a: BeamTerm, b: BeamTerm): boolean {
  if (isInteger(a) && isInteger(b)) {
    return toBigInt(a) === toBigInt(b);
  }
  if (isFloat(a) && isFloat(b)) {
    return Object.is(a.value, b.value);
  }
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if (a.tag !== b.tag) return false;
  switch (a.tag) {
    case "atom":
      return a.name === (b as BeamAtom).name;
    case "nil":
      return true;
    case "pid":
      return a.id === (b as BeamPid).id;
    case "port":
      return a.id === (b as BeamPort).id;
    case "ref":
      return a.id === (b as BeamRef).id;
    case "js_ref":
      return a.value === (b as BeamJsRef).value;
    case "binary": {
      const bb = b as BeamBinary;
      const aBits = bitSize(a);
      const bBits = bitSize(bb);
      if (aBits !== bBits) return false;
      const fullBytes = aBits >> 3;
      for (let i = 0; i < fullBytes; i++) {
        if (a.bytes[i] !== bb.bytes[i]) return false;
      }
      const rem = aBits & 7;
      if (rem !== 0) {
        const mask = (0xff << (8 - rem)) & 0xff;
        if ((a.bytes[fullBytes] & mask) !== (bb.bytes[fullBytes] & mask)) return false;
      }
      return true;
    }
    case "tuple": {
      const bt = b as BeamTuple;
      if (a.elements.length !== bt.elements.length) return false;
      for (let i = 0; i < a.elements.length; i++) {
        if (!eqExact(a.elements[i], bt.elements[i])) return false;
      }
      return true;
    }
    case "cons": {
      const bc = b as BeamCons;
      return eqExact(a.head, bc.head) && eqExact(a.tail, bc.tail);
    }
    case "map": {
      const bm = b as BeamMap;
      if (a.entries.length !== bm.entries.length) return false;
      for (const [k, v] of a.entries) {
        const bv = mapGet(bm, k);
        if (bv === undefined || !eqExact(v, bv)) return false;
      }
      return true;
    }
    case "fun": {
      const bf = b as BeamFun;
      if (
        a.module !== bf.module ||
        a.name !== bf.name ||
        a.arity !== bf.arity ||
        a.env.length !== bf.env.length
      ) {
        return false;
      }
      for (let i = 0; i < a.env.length; i++) {
        if (!eqExact(a.env[i], bf.env[i])) return false;
      }
      return true;
    }
    default:
      return false;
  }
}

// Arithmetic equality (==)
export function eq(a: BeamTerm, b: BeamTerm): boolean {
  if (isNumber(a) && isNumber(b)) {
    return compareNumbers(a, b) === 0;
  }
  if (isTuple(a) && isTuple(b)) {
    if (a.elements.length !== b.elements.length) return false;
    for (let i = 0; i < a.elements.length; i++) {
      if (!eq(a.elements[i], b.elements[i])) return false;
    }
    return true;
  }
  if (isCons(a) && isCons(b)) {
    return eq(a.head, b.head) && eq(a.tail, b.tail);
  }
  if (isMap(a) && isMap(b)) {
    if (a.entries.length !== b.entries.length) return false;
    // Map keys in BEAM use exact matching (=:=), values use ==
    for (const [k, v] of a.entries) {
      const bv = mapGet(b, k);
      if (bv === undefined || !eq(v, bv)) return false;
    }
    return true;
  }
  return eqExact(a, b);
}

// Erlang term ordering:
// number < atom < ref < fun < port < pid < tuple < map < nil < list < bitstring < js_ref
function typeRank(t: BeamTerm): number {
  if (isNumber(t)) return 0;
  switch (t.tag) {
    case "atom":
      return 1;
    case "ref":
      return 2;
    case "fun":
      return 3;
    case "port":
      return 4;
    case "pid":
      return 5;
    case "tuple":
      return 6;
    case "map":
      return 7;
    case "nil":
      return 8;
    case "cons":
      return 9;
    case "binary":
      return 10;
    case "js_ref":
      return 11;
    default:
      return 12;
  }
}

// Exact BEAM map-key ordering (OTP 29):
// integer < float ALWAYS (including nested inside compound keys), and -0.0 < +0.0.
function mapKeyTypeRank(t: BeamTerm): number {
  if (isInteger(t)) return 0;
  if (isFloat(t)) return 1;
  return typeRank(t) + 1;
}

export function compareMapKey(a: BeamTerm, b: BeamTerm): number {
  const ra = mapKeyTypeRank(a);
  const rb = mapKeyTypeRank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;

  if (isInteger(a) && isInteger(b)) {
    const ba = toBigInt(a);
    const bb = toBigInt(b);
    return ba < bb ? -1 : ba > bb ? 1 : 0;
  }
  if (isFloat(a) && isFloat(b)) {
    if (a.value < b.value) return -1;
    if (a.value > b.value) return 1;
    // -0.0 < +0.0 in OTP 29 exact map key order
    const negA = Object.is(a.value, -0);
    const negB = Object.is(b.value, -0);
    if (negA !== negB) return negA ? -1 : 1;
    return 0;
  }

  const oa = a as Exclude<BeamTerm, BeamInteger | BeamFloat>;
  const ob = b as Exclude<BeamTerm, BeamInteger | BeamFloat>;
  switch (oa.tag) {
    case "tuple": {
      const bt = ob as BeamTuple;
      if (oa.elements.length !== bt.elements.length) {
        return oa.elements.length - bt.elements.length;
      }
      for (let i = 0; i < oa.elements.length; i++) {
        const c = compareMapKey(oa.elements[i], bt.elements[i]);
        if (c !== 0) return c;
      }
      return 0;
    }
    case "cons": {
      const bc = ob as BeamCons;
      const ch = compareMapKey(oa.head, bc.head);
      if (ch !== 0) return ch;
      return compareMapKey(oa.tail, bc.tail);
    }
    case "map": {
      const bm = ob as BeamMap;
      if (oa.entries.length !== bm.entries.length) {
        return oa.entries.length - bm.entries.length;
      }
      const sa = oa.entries.toSorted(([ka], [kb]) => compareMapKey(ka, kb));
      const sb = bm.entries.toSorted(([ka], [kb]) => compareMapKey(ka, kb));
      for (let i = 0; i < sa.length; i++) {
        const ck = compareMapKey(sa[i][0], sb[i][0]);
        if (ck !== 0) return ck;
      }
      for (let i = 0; i < sa.length; i++) {
        const cv = compareMapKey(sa[i][1], sb[i][1]);
        if (cv !== 0) return cv;
      }
      return 0;
    }
    default:
      return compareTerm(a, b);
  }
}

export function compareTerm(a: BeamTerm, b: BeamTerm): number {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;

  if (isNumber(a) && isNumber(b)) {
    return compareNumbers(a, b);
  }

  const oa = a as Exclude<BeamTerm, BeamInteger>;
  const ob = b as Exclude<BeamTerm, BeamInteger>;
  switch (oa.tag) {
    case "atom":
      return oa.name < (ob as BeamAtom).name
        ? -1
        : oa.name > (ob as BeamAtom).name
          ? 1
          : 0;
    case "ref":
      return oa.id - (ob as BeamRef).id;
    case "port":
      return oa.id - (ob as BeamPort).id;
    case "pid":
      return oa.id - (ob as BeamPid).id;
    case "fun": {
      const bf = ob as BeamFun;
      if (oa.module !== bf.module) return oa.module < bf.module ? -1 : 1;
      if (oa.name !== bf.name) return oa.name < bf.name ? -1 : 1;
      if (oa.arity !== bf.arity) return oa.arity - bf.arity;
      if (oa.env.length !== bf.env.length) return oa.env.length - bf.env.length;
      for (let i = 0; i < oa.env.length; i++) {
        const c = compareTerm(oa.env[i], bf.env[i]);
        if (c !== 0) return c;
      }
      return 0;
    }
    case "nil":
      return 0;
    case "tuple": {
      const bt = ob as BeamTuple;
      if (oa.elements.length !== bt.elements.length) {
        return oa.elements.length - bt.elements.length;
      }
      for (let i = 0; i < oa.elements.length; i++) {
        const c = compareTerm(oa.elements[i], bt.elements[i]);
        if (c !== 0) return c;
      }
      return 0;
    }
    case "cons": {
      const bc = ob as BeamCons;
      const ch = compareTerm(oa.head, bc.head);
      if (ch !== 0) return ch;
      return compareTerm(oa.tail, bc.tail);
    }
    case "binary": {
      const bb = ob as BeamBinary;
      const aBits = bitSize(oa);
      const bBits = bitSize(bb);
      const minBits = Math.min(aBits, bBits);
      const minFullBytes = minBits >> 3;
      for (let i = 0; i < minFullBytes; i++) {
        if (oa.bytes[i] !== bb.bytes[i]) {
          return oa.bytes[i] - bb.bytes[i];
        }
      }
      for (let bit = minFullBytes * 8; bit < minBits; bit++) {
        const ba = getBit(oa.bytes, bit);
        const bv = getBit(bb.bytes, bit);
        if (ba !== bv) return ba - bv;
      }
      return aBits - bBits;
    }
    case "map": {
      const bm = ob as BeamMap;
      if (oa.entries.length !== bm.entries.length) {
        return oa.entries.length - bm.entries.length;
      }
      const sa = oa.entries.toSorted(([ka], [kb]) => compareMapKey(ka, kb));
      const sb = bm.entries.toSorted(([ka], [kb]) => compareMapKey(ka, kb));
      for (let i = 0; i < sa.length; i++) {
        const ck = compareMapKey(sa[i][0], sb[i][0]);
        if (ck !== 0) return ck;
      }
      for (let i = 0; i < sa.length; i++) {
        const cv = compareTerm(sa[i][1], sb[i][1]);
        if (cv !== 0) return cv;
      }
      return 0;
    }
    default:
      return 0;
  }
}

export function formatTerm(t: BeamTerm): string {
  if (typeof t === "number" || typeof t === "bigint") return String(t);
  switch (t.tag) {
    case "float":
      return Object.is(t.value, -0) ? "-0.0" : Number.isInteger(t.value) ? `${t.value}.0` : String(t.value);
    case "atom":
      if (t.name === "true" || t.name === "false" || t.name === "nil") {
        return t.name;
      }
      return `:${t.name}`;
    case "nil":
      return "[]";
    case "binary":
      return binaryToString(t);
    case "tuple":
      return `{${t.elements.map(formatTerm).join(", ")}}`;
    case "cons": {
      const parts: string[] = [];
      let cur: BeamTerm = t;
      while (isCons(cur)) {
        parts.push(formatTerm(cur.head));
        cur = cur.tail;
      }
      if (isNil(cur)) {
        return `[${parts.join(", ")}]`;
      }
      return `[${parts.join(", ")} | ${formatTerm(cur)}]`;
    }
    case "map":
      return `%{${t.entries.map(([k, v]) => `${formatTerm(k)} => ${formatTerm(v)}`).join(", ")}}`;
    case "pid":
      return `#PID<0.${t.id}.0>`;
    case "port":
      return `#Port<0.${t.id}>`;
    case "ref":
      return `#Reference<0.0.0.${t.id}>`;
    case "fun":
      return `#Function<${t.module}.${t.name}/${t.arity}>`;
    case "js_ref":
      return `#JsRef<${String(t.value)}>`;
  }
}

// JS interop conversions
export function toJs(t: BeamTerm): unknown {
  if (typeof t === "number" || typeof t === "bigint") return t;
  switch (t.tag) {
    case "float":
      return t.value;
    case "atom":
      if (t.name === "true") return true;
      if (t.name === "false") return false;
      if (t.name === "nil") return null;
      if (t.name === "undefined") return undefined;
      return t.name;
    case "binary":
      return binaryToString(t);
    case "nil":
      return [];
    case "cons":
      return listToArray(t).map(toJs);
    case "tuple":
      return t.elements.map(toJs);
    case "map": {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of t.entries) {
        const keyStr = isAtom(k) ? k.name : isBinary(k) ? binaryToString(k) : formatTerm(k);
        obj[keyStr] = toJs(v);
      }
      return obj;
    }
    case "js_ref":
      return t.value;
    default:
      return t;
  }
}

export function fromJs(v: unknown): BeamTerm {
  if (v === null || v === undefined) return ATOM_NIL;
  if (typeof v === "boolean") return v ? ATOM_TRUE : ATOM_FALSE;
  if (typeof v === "number") {
    return Number.isInteger(v) ? v : float(v);
  }
  if (typeof v === "bigint") return normalizeInt(v);
  if (typeof v === "string") return binaryFromString(v);
  if (v instanceof Uint8Array) return binary(v);
  if (Array.isArray(v)) return list(...v.map(fromJs));
  if (
    typeof v === "object" &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)
  ) {
    const entries = Object.entries(v as Record<string, unknown>).map(
      ([k, val]) => [atom(k), fromJs(val)] as const
    );
    return beamMap(entries);
  }
  return jsRef(v);
}

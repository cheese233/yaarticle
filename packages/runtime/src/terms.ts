// BEAM Term representation in pure JS/TS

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
}

export interface BeamMap {
  readonly tag: "map";
  readonly entries: readonly (readonly [BeamTerm, BeamTerm])[];
}

export interface BeamPid {
  readonly tag: "pid";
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

export function binary(bytes: Uint8Array | number[]): BeamBinary {
  return {
    tag: "binary",
    bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  };
}

export function binaryFromString(str: string): BeamBinary {
  return { tag: "binary", bytes: textEncoder.encode(str) };
}

export function binaryToString(bin: BeamBinary): string {
  return textDecoder.decode(bin.bytes);
}

export interface BsMatchState {
  readonly bytes: Uint8Array;
  bitPos: number;
}

export function bsStartMatch(term: BeamTerm): BsMatchState | null {
  if (!isBinary(term)) return null;
  return { bytes: term.bytes, bitPos: 0 };
}

export function bsReadInt(ctx: BsMatchState, bits: number): BeamInteger | null {
  if (ctx.bitPos + bits > ctx.bytes.length * 8) return null;
  let val = 0n;
  for (let i = 0; i < bits; i++) {
    const bp = ctx.bitPos + i;
    const bit = (ctx.bytes[bp >> 3] >> (7 - (bp & 7))) & 1;
    val = (val << 1n) | BigInt(bit);
  }
  ctx.bitPos += bits;
  return normalizeInt(val);
}

export function bsMatchEq(ctx: BsMatchState, bits: number, expected: BeamInteger): boolean {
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
  const bytePos = ctx.bitPos >> 3;
  if ((ctx.bitPos & 7) !== 0 || bytePos + expectedBytes.length > ctx.bytes.length) {
    return false;
  }
  for (let i = 0; i < expectedBytes.length; i++) {
    if (ctx.bytes[bytePos + i] !== expectedBytes[i]) return false;
  }
  ctx.bitPos += expectedBytes.length * 8;
  return true;
}

export function beamMap(
  entries: readonly (readonly [BeamTerm, BeamTerm])[] = []
): BeamMap {
  // Deduplicate keys keeping last value (Erlang map literal semantics)
  const out: [BeamTerm, BeamTerm][] = [];
  for (const [k, v] of entries) {
    const idx = out.findIndex(([ek]) => eqExact(ek, k));
    if (idx >= 0) {
      out[idx] = [k, v];
    } else {
      out.push([k, v]);
    }
  }
  return { tag: "map", entries: out };
}

export function mapGet(m: BeamMap, key: BeamTerm): BeamTerm | undefined {
  for (const [k, v] of m.entries) {
    if (eqExact(k, key)) return v;
  }
  return undefined;
}

export function mapHasKey(m: BeamMap, key: BeamTerm): boolean {
  for (const [k] of m.entries) {
    if (eqExact(k, key)) return true;
  }
  return false;
}

export function mapPut(m: BeamMap, key: BeamTerm, val: BeamTerm): BeamMap {
  const next: [BeamTerm, BeamTerm][] = [];
  let found = false;
  for (const [k, v] of m.entries) {
    if (eqExact(k, key)) {
      next.push([key, val]);
      found = true;
    } else {
      next.push([k, v]);
    }
  }
  if (!found) {
    next.push([key, val]);
  }
  return { tag: "map", entries: next };
}

export function mapRemove(m: BeamMap, key: BeamTerm): BeamMap {
  return {
    tag: "map",
    entries: m.entries.filter(([k]) => !eqExact(k, key))
  };
}

export function makeFun(
  module: string,
  name: string,
  arity: number,
  env: readonly BeamTerm[] = []
): BeamFun {
  return { tag: "fun", module, name, arity, env };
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

export function isBinary(t: BeamTerm): t is BeamBinary {
  return typeof t === "object" && t !== null && t.tag === "binary";
}

export function isMap(t: BeamTerm): t is BeamMap {
  return typeof t === "object" && t !== null && t.tag === "map";
}

export function isPid(t: BeamTerm): t is BeamPid {
  return typeof t === "object" && t !== null && t.tag === "pid";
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

// Exact equality (=:=)
export function eqExact(a: BeamTerm, b: BeamTerm): boolean {
  if (a === b) return true;
  if (isInteger(a) && isInteger(b)) {
    return toBigInt(a) === toBigInt(b);
  }
  if (isFloat(a) && isFloat(b)) {
    return a.value === b.value;
  }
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
    case "ref":
      return a.id === (b as BeamRef).id;
    case "js_ref":
      return a.value === (b as BeamJsRef).value;
    case "binary": {
      const bb = b as BeamBinary;
      if (a.bytes.length !== bb.bytes.length) return false;
      for (let i = 0; i < a.bytes.length; i++) {
        if (a.bytes[i] !== bb.bytes[i]) return false;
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
    if (isInteger(a) && isInteger(b)) return toBigInt(a) === toBigInt(b);
    return toNumber(a) === toNumber(b);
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
    for (const [k, v] of a.entries) {
      const bv = mapGet(b, k);
      if (bv === undefined || !eq(v, bv)) return false;
    }
    return true;
  }
  return eqExact(a, b);
}

// Erlang term ordering:
// number < atom < ref < fun < pid < tuple < map < nil < list < binary < js_ref
function typeRank(t: BeamTerm): number {
  if (isNumber(t)) return 0;
  switch (t.tag) {
    case "atom":
      return 1;
    case "ref":
      return 2;
    case "fun":
      return 3;
    case "pid":
      return 4;
    case "tuple":
      return 5;
    case "map":
      return 6;
    case "nil":
      return 7;
    case "cons":
      return 8;
    case "binary":
      return 9;
    case "js_ref":
      return 10;
    default:
      return 11;
  }
}

export function compareTerm(a: BeamTerm, b: BeamTerm): number {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;

  if (isNumber(a) && isNumber(b)) {
    if (isInteger(a) && isInteger(b)) {
      const ba = toBigInt(a);
      const bb = toBigInt(b);
      return ba < bb ? -1 : ba > bb ? 1 : 0;
    }
    const na = toNumber(a);
    const nb = toNumber(b);
    return na < nb ? -1 : na > nb ? 1 : 0;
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
    case "pid":
      return oa.id - (ob as BeamPid).id;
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
      const len = Math.min(oa.bytes.length, bb.bytes.length);
      for (let i = 0; i < len; i++) {
        if (oa.bytes[i] !== bb.bytes[i]) {
          return oa.bytes[i] - bb.bytes[i];
        }
      }
      return oa.bytes.length - bb.bytes.length;
    }
    case "map": {
      const bm = ob as BeamMap;
      if (oa.entries.length !== bm.entries.length) {
        return oa.entries.length - bm.entries.length;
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
      return String(t.value);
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
    case "ref":
      return `#Reference<0.${t.id}>`;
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

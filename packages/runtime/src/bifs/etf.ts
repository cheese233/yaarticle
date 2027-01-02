import {
  BeamBinary,
  BeamTerm,
  NIL,
  atom,
  beamMap,
  binary,
  bitSize,
  bitstring,
  compareMapKey,
  cons,
  existingAtom,
  float,
  isAtom,
  isBinary,
  isBitstring,
  isCons,
  isFloat,
  isInteger,
  isMap,
  isNil,
  isPid,
  isPort,
  isRef,
  isTuple,
  list,
  listToArray,
  normalizeInt,
  port,
  toBigInt,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";
import { zlibCompressBytes, zlibUncompressBytes } from "../stdlib/zlib.js";

// Erlang External Term Format (ETF v131) — lightweight ESNext encoder/decoder
const ETF_VERSION = 131;
const TAG_NEW_FLOAT_EXT = 70;
const TAG_BIT_BINARY_EXT = 77;
const TAG_COMPRESSED = 80;
const TAG_SMALL_INTEGER_EXT = 97;
const TAG_INTEGER_EXT = 98;
const TAG_FLOAT_EXT = 99;
const TAG_ATOM_EXT = 100;
const TAG_SMALL_TUPLE_EXT = 104;
const TAG_LARGE_TUPLE_EXT = 105;
const TAG_NIL_EXT = 106;
const TAG_STRING_EXT = 107;
const TAG_LIST_EXT = 108;
const TAG_BINARY_EXT = 109;
const TAG_SMALL_BIG_EXT = 110;
const TAG_LARGE_BIG_EXT = 111;
const TAG_SMALL_ATOM_EXT = 115;
const TAG_MAP_EXT = 116;
const TAG_ATOM_UTF8_EXT = 118;
const TAG_SMALL_ATOM_UTF8_EXT = 119;
const TAG_NEW_PID_EXT = 88;
const TAG_NEWER_REFERENCE_EXT = 90;
const TAG_V4_PORT_EXT = 120;

const enc = /*#__PURE__*/ new TextEncoder();
const dec = /*#__PURE__*/ new TextDecoder("utf-8", { fatal: true });

function pushU16(out: number[], v: number): void {
  out.push((v >>> 8) & 0xff, v & 0xff);
}

function pushU32(out: number[], v: number): void {
  out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function encodeTerm(term: BeamTerm, out: number[], deterministic = false): void {
  if (isInteger(term)) {
    const bi = toBigInt(term);
    if (bi >= 0n && bi <= 255n) {
      out.push(TAG_SMALL_INTEGER_EXT, Number(bi));
      return;
    }
    if (bi >= -2147483648n && bi <= 2147483647n) {
      out.push(TAG_INTEGER_EXT);
      pushU32(out, Number(bi) >>> 0);
      return;
    }
    const sign = bi < 0n ? 1 : 0;
    let abs = bi < 0n ? -bi : bi;
    const digits: number[] = [];
    while (abs > 0n) {
      digits.push(Number(abs & 0xffn));
      abs >>= 8n;
    }
    if (digits.length <= 255) {
      out.push(TAG_SMALL_BIG_EXT, digits.length, sign, ...digits);
    } else {
      out.push(TAG_LARGE_BIG_EXT);
      pushU32(out, digits.length);
      out.push(sign, ...digits);
    }
    return;
  }

  if (isFloat(term)) {
    out.push(TAG_NEW_FLOAT_EXT);
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, term.value, false);
    const view = new Uint8Array(buf);
    for (let i = 0; i < 8; i++) out.push(view[i]);
    return;
  }

  if (isAtom(term)) {
    const bytes = enc.encode(term.name);
    if (bytes.length <= 255) {
      out.push(TAG_SMALL_ATOM_UTF8_EXT, bytes.length);
    } else {
      out.push(TAG_ATOM_UTF8_EXT);
      pushU16(out, bytes.length);
    }
    for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
    return;
  }

  if (isNil(term)) {
    out.push(TAG_NIL_EXT);
    return;
  }

  if (isCons(term)) {
    // Check if byte string (STRING_EXT) optimization applies
    const items: BeamTerm[] = [];
    let cur: BeamTerm = term;
    let allBytes = true;
    while (isCons(cur)) {
      items.push(cur.head);
      if (allBytes) {
        if (!isInteger(cur.head)) {
          allBytes = false;
        } else {
          const n = Number(cur.head);
          if (n < 0 || n > 255) allBytes = false;
        }
      }
      cur = cur.tail;
    }
    if (allBytes && isNil(cur) && items.length <= 65535) {
      out.push(TAG_STRING_EXT);
      pushU16(out, items.length);
      for (const it of items) out.push(Number(it));
      return;
    }
    out.push(TAG_LIST_EXT);
    pushU32(out, items.length);
    for (const it of items) encodeTerm(it, out, deterministic);
    encodeTerm(cur, out, deterministic);
    return;
  }

  if (isTuple(term)) {
    const len = term.elements.length;
    if (len <= 255) {
      out.push(TAG_SMALL_TUPLE_EXT, len);
    } else {
      out.push(TAG_LARGE_TUPLE_EXT);
      pushU32(out, len);
    }
    for (const el of term.elements) encodeTerm(el, out, deterministic);
    return;
  }

  if (isMap(term)) {
    out.push(TAG_MAP_EXT);
    pushU32(out, term.entries.length);
    const entries = deterministic
      ? term.entries.toSorted((a, b) => compareMapKey(a[0], b[0]))
      : term.entries;
    for (const [k, v] of entries) {
      encodeTerm(k, out, deterministic);
      encodeTerm(v, out, deterministic);
    }
    return;
  }

  if (isBitstring(term)) {
    const bits = bitSize(term);
    if ((bits & 7) === 0) {
      out.push(TAG_BINARY_EXT);
      pushU32(out, term.bytes.length);
      for (let i = 0; i < term.bytes.length; i++) out.push(term.bytes[i]);
    } else {
      out.push(TAG_BIT_BINARY_EXT);
      pushU32(out, term.bytes.length);
      out.push(bits & 7);
      for (let i = 0; i < term.bytes.length; i++) out.push(term.bytes[i]);
    }
    return;
  }

  if (isPid(term)) {
    out.push(TAG_NEW_PID_EXT);
    encodeTerm(atom("nonode@nohost"), out);
    pushU32(out, term.id);
    pushU32(out, 0);
    pushU32(out, 0);
    return;
  }

  if (isRef(term)) {
    out.push(TAG_NEWER_REFERENCE_EXT);
    pushU16(out, 3);
    encodeTerm(atom("nonode@nohost"), out);
    pushU32(out, 0);
    pushU32(out, 0);
    pushU32(out, 0);
    pushU32(out, term.id);
    return;
  }

  if (isPort(term)) {
    out.push(TAG_V4_PORT_EXT);
    encodeTerm(atom("nonode@nohost"), out);
    pushU32(out, 0);
    pushU32(out, term.id);
    pushU32(out, 0);
    return;
  }

  throw new BeamError(atom("badarg"), "Unsupported term for term_to_binary");
}

interface DecodeCtx {
  readonly bytes: Uint8Array;
  readonly dv: DataView;
  offset: number;
  readonly safe: boolean;
}

function readU8(ctx: DecodeCtx): number {
  if (ctx.offset >= ctx.bytes.length) throw new BeamError(atom("badarg"));
  return ctx.bytes[ctx.offset++];
}

function readU16(ctx: DecodeCtx): number {
  if (ctx.offset + 2 > ctx.bytes.length) throw new BeamError(atom("badarg"));
  const v = ctx.dv.getUint16(ctx.offset, false);
  ctx.offset += 2;
  return v;
}

function readU32(ctx: DecodeCtx): number {
  if (ctx.offset + 4 > ctx.bytes.length) throw new BeamError(atom("badarg"));
  const v = ctx.dv.getUint32(ctx.offset, false);
  ctx.offset += 4;
  return v;
}

function readI32(ctx: DecodeCtx): number {
  if (ctx.offset + 4 > ctx.bytes.length) throw new BeamError(atom("badarg"));
  const v = ctx.dv.getInt32(ctx.offset, false);
  ctx.offset += 4;
  return v;
}

function decodeAtomStr(name: string, safe: boolean): BeamTerm {
  if (safe) {
    const found = existingAtom(name);
    if (!found) throw new BeamError(atom("badarg"));
    return found;
  }
  return atom(name);
}

function decodeTerm(ctx: DecodeCtx): BeamTerm {
  const tag = readU8(ctx);
  switch (tag) {
    case TAG_SMALL_INTEGER_EXT:
      return readU8(ctx);
    case TAG_INTEGER_EXT:
      return readI32(ctx);
    case TAG_NEW_FLOAT_EXT: {
      if (ctx.offset + 8 > ctx.bytes.length) throw new BeamError(atom("badarg"));
      const v = ctx.dv.getFloat64(ctx.offset, false);
      ctx.offset += 8;
      return float(v);
    }
    case TAG_FLOAT_EXT: {
      if (ctx.offset + 31 > ctx.bytes.length) throw new BeamError(atom("badarg"));
      const s = dec.decode(ctx.bytes.subarray(ctx.offset, ctx.offset + 31)).replace(/\0+$/, "");
      ctx.offset += 31;
      return float(Number(s));
    }
    case TAG_SMALL_ATOM_UTF8_EXT:
    case TAG_SMALL_ATOM_EXT: {
      const len = readU8(ctx);
      if (ctx.offset + len > ctx.bytes.length) throw new BeamError(atom("badarg"));
      const slice = ctx.bytes.subarray(ctx.offset, ctx.offset + len);
      ctx.offset += len;
      const str =
        tag === TAG_SMALL_ATOM_UTF8_EXT
          ? dec.decode(slice)
          : String.fromCharCode(...slice);
      return decodeAtomStr(str, ctx.safe);
    }
    case TAG_ATOM_UTF8_EXT:
    case TAG_ATOM_EXT: {
      const len = readU16(ctx);
      if (ctx.offset + len > ctx.bytes.length) throw new BeamError(atom("badarg"));
      const slice = ctx.bytes.subarray(ctx.offset, ctx.offset + len);
      ctx.offset += len;
      const str =
        tag === TAG_ATOM_UTF8_EXT
          ? dec.decode(slice)
          : String.fromCharCode(...slice);
      return decodeAtomStr(str, ctx.safe);
    }
    case TAG_NIL_EXT:
      return NIL;
    case TAG_STRING_EXT: {
      const len = readU16(ctx);
      if (ctx.offset + len > ctx.bytes.length) throw new BeamError(atom("badarg"));
      const nums: number[] = [];
      for (let i = 0; i < len; i++) nums.push(ctx.bytes[ctx.offset++]);
      return list(...nums);
    }
    case TAG_LIST_EXT: {
      const len = readU32(ctx);
      const elems: BeamTerm[] = [];
      for (let i = 0; i < len; i++) elems.push(decodeTerm(ctx));
      let acc = decodeTerm(ctx);
      for (let i = elems.length - 1; i >= 0; i--) {
        acc = cons(elems[i], acc);
      }
      return acc;
    }
    case TAG_SMALL_TUPLE_EXT:
    case TAG_LARGE_TUPLE_EXT: {
      const len = tag === TAG_SMALL_TUPLE_EXT ? readU8(ctx) : readU32(ctx);
      const elems: BeamTerm[] = [];
      for (let i = 0; i < len; i++) elems.push(decodeTerm(ctx));
      return tuple(...elems);
    }
    case TAG_MAP_EXT: {
      const len = readU32(ctx);
      const entries: Array<[BeamTerm, BeamTerm]> = [];
      for (let i = 0; i < len; i++) {
        const k = decodeTerm(ctx);
        const v = decodeTerm(ctx);
        entries.push([k, v]);
      }
      return beamMap(entries);
    }
    case TAG_BINARY_EXT: {
      const len = readU32(ctx);
      if (ctx.offset + len > ctx.bytes.length) throw new BeamError(atom("badarg"));
      const slice = ctx.bytes.subarray(ctx.offset, ctx.offset + len);
      ctx.offset += len;
      return binary(slice);
    }
    case TAG_BIT_BINARY_EXT: {
      const len = readU32(ctx);
      const tailBits = readU8(ctx);
      if (tailBits < 1 || tailBits > 8 || ctx.offset + len > ctx.bytes.length) {
        throw new BeamError(atom("badarg"));
      }
      const slice = ctx.bytes.subarray(ctx.offset, ctx.offset + len);
      ctx.offset += len;
      const totalBits = (len - 1) * 8 + tailBits;
      return bitstring(slice, totalBits);
    }
    case TAG_SMALL_BIG_EXT:
    case TAG_LARGE_BIG_EXT: {
      const len = tag === TAG_SMALL_BIG_EXT ? readU8(ctx) : readU32(ctx);
      const sign = readU8(ctx);
      if (ctx.offset + len > ctx.bytes.length) throw new BeamError(atom("badarg"));
      let acc = 0n;
      for (let i = len - 1; i >= 0; i--) {
        acc = (acc << 8n) | BigInt(ctx.bytes[ctx.offset + i]);
      }
      ctx.offset += len;
      return normalizeInt(sign ? -acc : acc);
    }
    case TAG_NEW_PID_EXT: {
      decodeTerm(ctx); // node atom
      const id = readU32(ctx);
      readU32(ctx); // serial
      readU32(ctx); // creation
      return Object.freeze({ tag: "pid" as const, id });
    }
    case TAG_NEWER_REFERENCE_EXT: {
      const len = readU16(ctx);
      decodeTerm(ctx); // node
      readU32(ctx); // creation
      let lastId = 0;
      for (let i = 0; i < len; i++) lastId = readU32(ctx);
      return Object.freeze({ tag: "ref" as const, id: lastId });
    }
    case TAG_V4_PORT_EXT: {
      decodeTerm(ctx); // node
      readU32(ctx); // id hi
      const idLo = readU32(ctx);
      readU32(ctx); // creation
      return port(idLo);
    }
    default:
      throw new BeamError(atom("badarg"), `Unsupported ETF tag: ${tag}`);
  }
}

function parseEncodeOpts(optsTerm: BeamTerm): { deterministic: boolean; compressed: number | null } {
  let deterministic = false;
  let compressed: number | null = null;
  try {
    const opts = listToArray(optsTerm);
    for (const o of opts) {
      if (isAtom(o)) {
        if (o.name === "deterministic") deterministic = true;
        else if (o.name === "compressed") compressed = 6;
      } else if (
        isTuple(o) &&
        o.elements.length === 2 &&
        isAtom(o.elements[0]) &&
        o.elements[0].name === "compressed" &&
        isInteger(o.elements[1])
      ) {
        const lvl = Number(o.elements[1]);
        if (lvl < 0 || lvl > 9) throw new BeamError(atom("badarg"));
        compressed = lvl;
      }
    }
  } catch (e) {
    if (e instanceof BeamError) throw e;
    throw new BeamError(atom("badarg"));
  }
  return { deterministic, compressed };
}

export function encodeEtf(
  term: BeamTerm,
  deterministic = false,
  compressed: number | null = null
): Uint8Array {
  if (compressed !== null && compressed > 0) {
    const payload: number[] = [];
    encodeTerm(term, payload, deterministic);
    const raw = new Uint8Array(payload);
    const comp = zlibCompressBytes(raw, compressed);
    if (comp.length + 5 < raw.length) {
      const out = new Uint8Array(6 + comp.length);
      out[0] = ETF_VERSION;
      out[1] = TAG_COMPRESSED;
      new DataView(out.buffer).setUint32(2, raw.length >>> 0, false);
      out.set(comp, 6);
      return out;
    }
    const out = new Uint8Array(1 + raw.length);
    out[0] = ETF_VERSION;
    out.set(raw, 1);
    return out;
  }
  const out: number[] = [ETF_VERSION];
  encodeTerm(term, out, deterministic);
  return new Uint8Array(out);
}

export const bif_erlang_term_to_binary_1: BeamFn = (_vm, _p, [term]) => {
  return binary(encodeEtf(term, false));
};

export const bif_erlang_term_to_binary_2: BeamFn = (_vm, _p, [term, opts]) => {
  const { deterministic, compressed } = parseEncodeOpts(opts);
  return binary(encodeEtf(term, deterministic, compressed));
};

export const bif_erlang_term_to_iovec_1: BeamFn = (_vm, _p, [term]) => {
  return list(binary(encodeEtf(term, false)));
};

export const bif_erlang_term_to_iovec_2: BeamFn = (_vm, _p, [term, opts]) => {
  const { deterministic, compressed } = parseEncodeOpts(opts);
  return list(binary(encodeEtf(term, deterministic, compressed)));
};

export const bif_erlang_external_size_1: BeamFn = (_vm, _p, [term]) => {
  return encodeEtf(term, false).length;
};

export const bif_erlang_external_size_2: BeamFn = (_vm, _p, [term, opts]) => {
  const { deterministic, compressed } = parseEncodeOpts(opts);
  return encodeEtf(term, deterministic, compressed).length;
};

export const bif_erlang_binary_to_term_1: BeamFn = (_vm, _p, [bin]) => {
  return bif_erlang_binary_to_term_2(_vm, _p, [bin, NIL]);
};

export const bif_erlang_binary_to_term_2: BeamFn = (_vm, _p, [bin, optsTerm]) => {
  if (!isBinary(bin) || bin.bytes.length < 2 || bin.bytes[0] !== ETF_VERSION) {
    throw new BeamError(atom("badarg"));
  }
  let safe = false;
  let used = false;
  try {
    const opts = listToArray(optsTerm);
    for (const o of opts) {
      if (isAtom(o) && o.name === "safe") safe = true;
      else if (isAtom(o) && o.name === "used") used = true;
      else throw new BeamError(atom("badarg"));
    }
  } catch (e) {
    if (e instanceof BeamError) throw e;
    throw new BeamError(atom("badarg"));
  }

  // Handle compressed ETF (tag 80: <<131, 80, uncompressed_size::32, zlib_payload::binary>>)
  if (bin.bytes[1] === TAG_COMPRESSED) {
    if (bin.bytes.length < 7) throw new BeamError(atom("badarg"));
    const expectedLen = new DataView(
      bin.bytes.buffer,
      bin.bytes.byteOffset + 2,
      4
    ).getUint32(0, false);
    let inflated: Uint8Array;
    try {
      inflated = zlibUncompressBytes(bin.bytes.subarray(6));
    } catch {
      throw new BeamError(atom("badarg"));
    }
    if (inflated.length !== expectedLen) {
      throw new BeamError(atom("badarg"));
    }
    const innerCtx: DecodeCtx = {
      bytes: inflated,
      dv: new DataView(inflated.buffer, inflated.byteOffset, inflated.byteLength),
      offset: 0,
      safe
    };
    const decoded = decodeTerm(innerCtx);
    return used ? tuple(decoded, bin.bytes.length) : decoded;
  }

  const ctx: DecodeCtx = {
    bytes: bin.bytes,
    dv: new DataView(bin.bytes.buffer, bin.bytes.byteOffset, bin.bytes.byteLength),
    offset: 1,
    safe
  };
  const decoded = decodeTerm(ctx);
  if (used) {
    return tuple(decoded, ctx.offset);
  }
  return decoded;
};

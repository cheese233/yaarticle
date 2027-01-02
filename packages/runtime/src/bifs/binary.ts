import {
  BeamBinary,
  BeamTerm,
  NIL,
  atom,
  binary,
  binaryFromString,
  binaryToString,
  bitSize,
  bitstring,
  cons,
  existingAtom,
  float,
  isAtom,
  isBinary,
  isBitstring,
  isCons,
  isFloat,
  isInteger,
  isNil,
  isTuple,
  list,
  listToArray,
  normalizeInt,
  toBigInt,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

const fatalUtf8Decoder = /*#__PURE__*/ new TextDecoder("utf-8", { fatal: true });

// Pass 1: measure total byte length of an iolist (iterative along cons tails)
export function measureIolist(term: BeamTerm): number {
  let total = 0;
  let cur: BeamTerm = term;
  while (true) {
    if (isBinary(cur)) {
      return total + cur.bytes.length;
    }
    if (isNil(cur)) {
      return total;
    }
    if (isInteger(cur)) {
      const n = Number(cur);
      if (n < 0 || n > 255) throw new BeamError(atom("badarg"));
      return total + 1;
    }
    if (isCons(cur)) {
      const head = cur.head;
      if (isBinary(head)) {
        total += head.bytes.length;
      } else if (isInteger(head)) {
        const n = Number(head);
        if (n < 0 || n > 255) throw new BeamError(atom("badarg"));
        total += 1;
      } else if (!isNil(head)) {
        total += measureIolist(head);
      }
      const tail = cur.tail;
      if (isNil(tail)) return total;
      if (isBinary(tail)) return total + tail.bytes.length;
      if (isCons(tail)) {
        cur = tail;
        continue;
      }
      throw new BeamError(atom("badarg"));
    }
    throw new BeamError(atom("badarg"));
  }
}

// Pass 2: copy iolist bytes into preallocated Uint8Array via C++ memcpy (Uint8Array.set)
function writeIolist(term: BeamTerm, out: Uint8Array, offset: number): number {
  let cur: BeamTerm = term;
  while (true) {
    if (isBinary(cur)) {
      out.set(cur.bytes, offset);
      return offset + cur.bytes.length;
    }
    if (isNil(cur)) {
      return offset;
    }
    if (isInteger(cur)) {
      out[offset] = Number(cur);
      return offset + 1;
    }
    if (isCons(cur)) {
      const head = cur.head;
      if (isBinary(head)) {
        out.set(head.bytes, offset);
        offset += head.bytes.length;
      } else if (isInteger(head)) {
        out[offset++] = Number(head);
      } else if (!isNil(head)) {
        offset = writeIolist(head, out, offset);
      }
      const tail = cur.tail;
      if (isNil(tail)) return offset;
      if (isBinary(tail)) {
        out.set(tail.bytes, offset);
        return offset + tail.bytes.length;
      }
      cur = tail;
      continue;
    }
    return offset;
  }
}

export function iolistToUint8Array(term: BeamTerm): Uint8Array {
  if (isBinary(term)) return term.bytes;
  if (isNil(term)) return new Uint8Array(0);
  const total = measureIolist(term);
  if (total === 0) return new Uint8Array(0);
  const out = new Uint8Array(total);
  writeIolist(term, out, 0);
  return out;
}

export function flattenIolistBytes(term: BeamTerm, out: number[]): void {
  const bytes = iolistToUint8Array(term);
  for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
}

function flattenBitstringList(term: BeamTerm, chunks: BeamBinary[]): void {
  if (isInteger(term)) {
    const n = Number(term);
    if (n < 0 || n > 255) throw new BeamError(atom("badarg"));
    chunks.push(binary([n]));
    return;
  }
  if (isBitstring(term)) {
    chunks.push(term);
    return;
  }
  if (isNil(term)) return;
  if (isCons(term)) {
    flattenBitstringList(term.head, chunks);
    if (isNil(term.tail)) return;
    if (isCons(term.tail) || isBitstring(term.tail)) {
      flattenBitstringList(term.tail, chunks);
      return;
    }
    throw new BeamError(atom("badarg"));
  }
  throw new BeamError(atom("badarg"));
}

function charlistToString(term: BeamTerm, encoding: "utf8" | "latin1" = "utf8"): string {
  let items: BeamTerm[];
  try {
    items = listToArray(term);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  let out = "";
  for (const item of items) {
    if (!isInteger(item)) throw new BeamError(atom("badarg"));
    const cp = Number(item);
    if (encoding === "latin1") {
      if (cp < 0 || cp > 255) throw new BeamError(atom("badarg"));
      out += String.fromCharCode(cp);
    } else {
      if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        throw new BeamError(atom("badarg"));
      }
      out += String.fromCodePoint(cp);
    }
  }
  return out;
}

function parseIntRadix(s: string, base: number): bigint {
  if (base < 2 || base > 36) throw new BeamError(atom("badarg"));
  if (s.length === 0) throw new BeamError(atom("badarg"));
  let sign = 1n;
  let start = 0;
  if (s[0] === "-") {
    sign = -1n;
    start = 1;
  } else if (s[0] === "+") {
    start = 1;
  }
  if (start >= s.length) throw new BeamError(atom("badarg"));
  const b = BigInt(base);
  let acc = 0n;
  for (let i = start; i < s.length; i++) {
    const code = s.charCodeAt(i);
    let digit = -1;
    if (code >= 48 && code <= 57) digit = code - 48;
    else if (code >= 65 && code <= 90) digit = code - 55;
    else if (code >= 97 && code <= 122) digit = code - 87;
    if (digit < 0 || digit >= base) throw new BeamError(atom("badarg"));
    acc = acc * b + BigInt(digit);
  }
  return sign * acc;
}

function formatFloat(val: number, optsTerm?: BeamTerm): string {
  if (!optsTerm || isNil(optsTerm)) {
    // Erlang default float_to_binary/1 uses scientific notation (20 digits) or short;
    // keep shortest exact representation with decimal point when no options are given,
    // or respect :short, {:decimals, N}, {:scientific, N}, :compact
    return formatFloatShort(val);
  }
  let opts: BeamTerm[];
  try {
    opts = listToArray(optsTerm);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  let decimals: number | null = null;
  let scientific: number | null = null;
  let compact = false;
  let short = false;

  for (const opt of opts) {
    if (isAtom(opt)) {
      if (opt.name === "short") short = true;
      else if (opt.name === "compact") compact = true;
      else throw new BeamError(atom("badarg"));
    } else if (isTuple(opt) && opt.elements.length === 2 && isAtom(opt.elements[0])) {
      const k = opt.elements[0].name;
      const v = opt.elements[1];
      if (!isInteger(v)) throw new BeamError(atom("badarg"));
      const n = Number(v);
      if (k === "decimals") {
        if (n < 0 || n > 253) throw new BeamError(atom("badarg"));
        decimals = n;
      } else if (k === "scientific") {
        if (n < 0 || n > 249) throw new BeamError(atom("badarg"));
        scientific = n;
      } else {
        throw new BeamError(atom("badarg"));
      }
    } else {
      throw new BeamError(atom("badarg"));
    }
  }

  if (short) return formatFloatShort(val);
  if (decimals !== null) {
    let s = val.toFixed(Math.min(decimals, 100));
    if (compact && s.includes(".")) {
      s = s.replace(/0+$/, "");
      if (s.endsWith(".")) s += "0";
    }
    return s;
  }
  if (scientific !== null) {
    const expStr = val.toExponential(Math.min(scientific, 100));
    return expStr.replace(/e([+-])(\d)$/, "e$10$2");
  }
  return formatFloatShort(val);
}

function formatFloatShort(val: number): string {
  if (Object.is(val, -0)) return "-0.0";
  const s = String(val);
  if (!s.includes(".") && !s.includes("e") && !s.includes("E")) {
    return `${s}.0`;
  }
  return s;
}

export function p_erlang_byte_size_1(b: BeamTerm): BeamTerm {
  if (!isBitstring(b)) throw new BeamError(atom("badarg"));
  return Math.ceil(bitSize(b) / 8);
}

export function p_erlang_bit_size_1(b: BeamTerm): BeamTerm {
  if (!isBitstring(b)) throw new BeamError(atom("badarg"));
  return bitSize(b);
}

export function p_erlang_binary_part_2(b: BeamTerm, posLen: BeamTerm): BeamTerm {
  if (!isBinary(b) || !isTuple(posLen) || posLen.elements.length !== 2) {
    throw new BeamError(atom("badarg"));
  }
  return p_erlang_binary_part_3(b, posLen.elements[0], posLen.elements[1]);
}

export function p_erlang_binary_part_3(b: BeamTerm, pos: BeamTerm, len: BeamTerm): BeamTerm {
  if (!isBinary(b) || !isInteger(pos) || !isInteger(len)) {
    throw new BeamError(atom("badarg"));
  }
  const p = Number(pos);
  const l = Number(len);
  const total = b.bytes.length;
  const start = l >= 0 ? p : p + l;
  const end = l >= 0 ? p + l : p;
  if (start < 0 || end < 0 || start > total || end > total || start > end) {
    throw new BeamError(atom("badarg"));
  }
  return binary(b.bytes.subarray(start, end));
}

export function p_erlang_split_binary_2(b: BeamTerm, pos: BeamTerm): BeamTerm {
  if (!isBinary(b) || !isInteger(pos)) throw new BeamError(atom("badarg"));
  const p = Number(pos);
  if (p < 0 || p > b.bytes.length) throw new BeamError(atom("badarg"));
  return tuple(binary(b.bytes.subarray(0, p)), binary(b.bytes.subarray(p)));
}

export function p_erlang_iolist_size_1(io: BeamTerm): BeamTerm {
  if (isBinary(io)) return io.bytes.length;
  return measureIolist(io);
}

export function p_erlang_iolist_to_binary_1(io: BeamTerm): BeamTerm {
  if (isBinary(io)) return io;
  return binary(iolistToUint8Array(io));
}

export function p_erlang_iolist_to_iovec_1(io: BeamTerm): BeamTerm {
  if (isBinary(io)) return io.bytes.length === 0 ? NIL : list(io);
  const bin = p_erlang_iolist_to_binary_1(io) as BeamBinary;
  return bin.bytes.length === 0 ? NIL : list(bin);
}

export function p_erlang_list_to_binary_1(l: BeamTerm): BeamTerm {
  if (!isCons(l) && !isNil(l)) throw new BeamError(atom("badarg"));
  return binary(iolistToUint8Array(l));
}

export function p_erlang_list_to_bitstring_1(l: BeamTerm): BeamTerm {
  if (!isCons(l) && !isNil(l)) throw new BeamError(atom("badarg"));
  const chunks: BeamBinary[] = [];
  flattenBitstringList(l, chunks);
  let totalBits = 0;
  for (const c of chunks) totalBits += bitSize(c);
  const outBytes = new Uint8Array(Math.ceil(totalBits / 8));
  let pos = 0;
  for (const c of chunks) {
    const cBits = bitSize(c);
    if ((pos & 7) === 0 && (cBits & 7) === 0) {
      outBytes.set(c.bytes.subarray(0, cBits >> 3), pos >> 3);
      pos += cBits;
    } else {
      for (let i = 0; i < cBits; i++) {
        const bit = (c.bytes[i >> 3] >> (7 - (i & 7))) & 1;
        if (bit) outBytes[pos >> 3] |= 1 << (7 - (pos & 7));
        pos++;
      }
    }
  }
  return bitstring(outBytes, totalBits);
}

export function p_erlang_binary_to_list_1(b: BeamTerm): BeamTerm {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return list(...Array.from(b.bytes));
}

export function p_erlang_binary_to_list_3(b: BeamTerm, start: BeamTerm, stop: BeamTerm): BeamTerm {
  if (!isBinary(b) || !isInteger(start) || !isInteger(stop)) {
    throw new BeamError(atom("badarg"));
  }
  const s = Number(start);
  const e = Number(stop);
  if (s < 1 || e < 1 || s > b.bytes.length || e > b.bytes.length || s > e) {
    throw new BeamError(atom("badarg"));
  }
  return list(...Array.from(b.bytes.subarray(s - 1, e)));
}

export function p_erlang_bitstring_to_list_1(b: BeamTerm): BeamTerm {
  if (!isBitstring(b)) throw new BeamError(atom("badarg"));
  const bits = bitSize(b);
  const fullBytes = bits >> 3;
  const rem = bits & 7;
  const items: BeamTerm[] = [];
  for (let i = 0; i < fullBytes; i++) items.push(b.bytes[i]);
  if (rem !== 0) {
    const lastByte = b.bytes[fullBytes] & ((0xff << (8 - rem)) & 0xff);
    items.push(bitstring(new Uint8Array([lastByte]), rem));
  }
  return list(...items);
}

export const bif_erlang_byte_size_1: BeamFn = (_vm, _p, [b]) => p_erlang_byte_size_1(b);
export const bif_erlang_bit_size_1: BeamFn = (_vm, _p, [b]) => p_erlang_bit_size_1(b);
export const bif_erlang_binary_part_2: BeamFn = (_vm, _p, [b, pl]) => p_erlang_binary_part_2(b, pl);
export const bif_erlang_binary_part_3: BeamFn = (_vm, _p, [b, pos, len]) =>
  p_erlang_binary_part_3(b, pos, len);
export const bif_erlang_split_binary_2: BeamFn = (_vm, _p, [b, pos]) =>
  p_erlang_split_binary_2(b, pos);
export const bif_erlang_iolist_size_1: BeamFn = (_vm, _p, [io]) => p_erlang_iolist_size_1(io);
export const bif_erlang_iolist_to_binary_1: BeamFn = (_vm, _p, [io]) =>
  p_erlang_iolist_to_binary_1(io);
export const bif_erlang_iolist_to_iovec_1: BeamFn = (_vm, _p, [io]) =>
  p_erlang_iolist_to_iovec_1(io);
export const bif_erlang_list_to_binary_1: BeamFn = (_vm, _p, [l]) => p_erlang_list_to_binary_1(l);
export const bif_erlang_list_to_bitstring_1: BeamFn = (_vm, _p, [l]) =>
  p_erlang_list_to_bitstring_1(l);
export const bif_erlang_binary_to_list_1: BeamFn = (_vm, _p, [b]) => p_erlang_binary_to_list_1(b);
export const bif_erlang_binary_to_list_3: BeamFn = (_vm, _p, [b, s, e]) =>
  p_erlang_binary_to_list_3(b, s, e);
export const bif_erlang_bitstring_to_list_1: BeamFn = (_vm, _p, [b]) =>
  p_erlang_bitstring_to_list_1(b);

export const bif_erlang_atom_to_binary_1: BeamFn = (_vm, _p, [a]) => {
  if (!isAtom(a)) throw new BeamError(atom("badarg"));
  return binaryFromString(a.name);
};

export const bif_erlang_atom_to_binary_2: BeamFn = (_vm, _p, [a, enc]) => {
  if (!isAtom(a) || !isAtom(enc)) throw new BeamError(atom("badarg"));
  if (enc.name === "utf8" || enc.name === "unicode") {
    return binaryFromString(a.name);
  }
  if (enc.name === "latin1") {
    const arr = new Uint8Array(a.name.length);
    for (let i = 0; i < a.name.length; i++) {
      const code = a.name.charCodeAt(i);
      if (code > 255) throw new BeamError(atom("badarg"));
      arr[i] = code;
    }
    return binary(arr);
  }
  throw new BeamError(atom("badarg"));
};

export const bif_erlang_atom_to_list_1: BeamFn = (_vm, _p, [a]) => {
  if (!isAtom(a)) throw new BeamError(atom("badarg"));
  const cps: number[] = [];
  for (const ch of a.name) cps.push(ch.codePointAt(0)!);
  return list(...cps);
};

function decodeBinaryWithEncoding(b: BeamBinary, encName: string): string {
  if (encName === "utf8" || encName === "unicode") {
    try {
      return fatalUtf8Decoder.decode(b.bytes);
    } catch {
      throw new BeamError(atom("badarg"));
    }
  }
  if (encName === "latin1") {
    let s = "";
    for (let i = 0; i < b.bytes.length; i++) s += String.fromCharCode(b.bytes[i]);
    return s;
  }
  throw new BeamError(atom("badarg"));
}

export const bif_erlang_binary_to_atom_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return atom(decodeBinaryWithEncoding(b, "utf8"));
};

export const bif_erlang_binary_to_atom_2: BeamFn = (_vm, _p, [b, enc]) => {
  if (!isBinary(b) || !isAtom(enc)) throw new BeamError(atom("badarg"));
  return atom(decodeBinaryWithEncoding(b, enc.name));
};

export const bif_erlang_binary_to_existing_atom_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  const found = existingAtom(decodeBinaryWithEncoding(b, "utf8"));
  if (!found) throw new BeamError(atom("badarg"));
  return found;
};

export const bif_erlang_binary_to_existing_atom_2: BeamFn = (_vm, _p, [b, enc]) => {
  if (!isBinary(b) || !isAtom(enc)) throw new BeamError(atom("badarg"));
  const found = existingAtom(decodeBinaryWithEncoding(b, enc.name));
  if (!found) throw new BeamError(atom("badarg"));
  return found;
};

export const bif_erlang_list_to_atom_1: BeamFn = (_vm, _p, [l]) => {
  return atom(charlistToString(l, "utf8"));
};

export const bif_erlang_list_to_existing_atom_1: BeamFn = (_vm, _p, [l]) => {
  const found = existingAtom(charlistToString(l, "utf8"));
  if (!found) throw new BeamError(atom("badarg"));
  return found;
};

export const bif_erlang_integer_to_binary_1: BeamFn = (_vm, _p, [n]) => {
  if (!isInteger(n)) throw new BeamError(atom("badarg"));
  return binaryFromString(toBigInt(n).toString(10));
};

export const bif_erlang_integer_to_binary_2: BeamFn = (_vm, _p, [n, base]) => {
  if (!isInteger(n) || !isInteger(base)) throw new BeamError(atom("badarg"));
  const b = Number(base);
  if (b < 2 || b > 36) throw new BeamError(atom("badarg"));
  return binaryFromString(toBigInt(n).toString(b).toUpperCase());
};

export const bif_erlang_integer_to_list_1: BeamFn = (_vm, _p, [n]) => {
  if (!isInteger(n)) throw new BeamError(atom("badarg"));
  const s = toBigInt(n).toString(10);
  return list(...Array.from(s, (c) => c.charCodeAt(0)));
};

export const bif_erlang_integer_to_list_2: BeamFn = (_vm, _p, [n, base]) => {
  if (!isInteger(n) || !isInteger(base)) throw new BeamError(atom("badarg"));
  const b = Number(base);
  if (b < 2 || b > 36) throw new BeamError(atom("badarg"));
  const s = toBigInt(n).toString(b).toUpperCase();
  return list(...Array.from(s, (c) => c.charCodeAt(0)));
};

export const bif_erlang_binary_to_integer_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  return normalizeInt(parseIntRadix(binaryToString(b), 10));
};

export const bif_erlang_binary_to_integer_2: BeamFn = (_vm, _p, [b, base]) => {
  if (!isBinary(b) || !isInteger(base)) throw new BeamError(atom("badarg"));
  return normalizeInt(parseIntRadix(binaryToString(b), Number(base)));
};

export const bif_erlang_list_to_integer_1: BeamFn = (_vm, _p, [l]) => {
  return normalizeInt(parseIntRadix(charlistToString(l, "latin1"), 10));
};

export const bif_erlang_list_to_integer_2: BeamFn = (_vm, _p, [l, base]) => {
  if (!isInteger(base)) throw new BeamError(atom("badarg"));
  return normalizeInt(parseIntRadix(charlistToString(l, "latin1"), Number(base)));
};

export const bif_erlang_float_to_binary_1: BeamFn = (_vm, _p, [f]) => {
  if (!isFloat(f)) throw new BeamError(atom("badarg"));
  return binaryFromString(formatFloat(f.value));
};

export const bif_erlang_float_to_binary_2: BeamFn = (_vm, _p, [f, opts]) => {
  if (!isFloat(f)) throw new BeamError(atom("badarg"));
  return binaryFromString(formatFloat(f.value, opts));
};

export const bif_erlang_float_to_list_1: BeamFn = (_vm, _p, [f]) => {
  if (!isFloat(f)) throw new BeamError(atom("badarg"));
  const s = formatFloat(f.value);
  return list(...Array.from(s, (c) => c.charCodeAt(0)));
};

export const bif_erlang_float_to_list_2: BeamFn = (_vm, _p, [f, opts]) => {
  if (!isFloat(f)) throw new BeamError(atom("badarg"));
  const s = formatFloat(f.value, opts);
  return list(...Array.from(s, (c) => c.charCodeAt(0)));
};

const FLOAT_RE = /^[+-]?\d+\.\d+(?:[eE][+-]?\d+)?$/;

export const bif_erlang_binary_to_float_1: BeamFn = (_vm, _p, [b]) => {
  if (!isBinary(b)) throw new BeamError(atom("badarg"));
  const s = binaryToString(b);
  if (!FLOAT_RE.test(s)) throw new BeamError(atom("badarg"));
  const v = Number(s);
  if (!Number.isFinite(v)) throw new BeamError(atom("badarg"));
  return float(v);
};

export const bif_erlang_list_to_float_1: BeamFn = (_vm, _p, [l]) => {
  const s = charlistToString(l, "latin1");
  if (!FLOAT_RE.test(s)) throw new BeamError(atom("badarg"));
  const v = Number(s);
  if (!Number.isFinite(v)) throw new BeamError(atom("badarg"));
  return float(v);
};

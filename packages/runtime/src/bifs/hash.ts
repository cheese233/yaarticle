import {
  BeamTerm,
  atom,
  binary,
  isBinary,
  isInteger,
  toNumber
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";
import { flattenIolistBytes } from "./binary.js";
import { encodeEtf } from "./etf.js";

function iolistBytes(term: BeamTerm): Uint8Array {
  if (isBinary(term)) return term.bytes;
  const out: number[] = [];
  flattenIolistBytes(term, out);
  return new Uint8Array(out);
}

// ---- CRC32 (IEEE 802.3) ----
let crc32Table: Uint32Array | null = null;
function getCrc32Table(): Uint32Array {
  if (!crc32Table) {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[i] = c >>> 0;
    }
    crc32Table = t;
  }
  return crc32Table;
}

function updateCrc32(oldCrc: number, data: Uint8Array): number {
  const table = getCrc32Table();
  let c = (oldCrc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) {
    c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function gf2MatrixTimes(mat: Uint32Array, vec: number): number {
  let sum = 0;
  let i = 0;
  let v = vec >>> 0;
  while (v !== 0) {
    if ((v & 1) !== 0) sum ^= mat[i];
    v >>>= 1;
    i++;
  }
  return sum >>> 0;
}

function gf2MatrixSquare(square: Uint32Array, mat: Uint32Array): void {
  for (let n = 0; n < 32; n++) {
    square[n] = gf2MatrixTimes(mat, mat[n]);
  }
}

function combineCrc32(crc1: number, crc2: number, len2: number): number {
  if (len2 <= 0) return crc1 >>> 0;
  let odd = new Uint32Array(32);
  let even = new Uint32Array(32);
  odd[0] = 0xedb88320;
  let row = 1;
  for (let n = 1; n < 32; n++) {
    odd[n] = row;
    row <<= 1;
  }
  gf2MatrixSquare(even, odd);
  gf2MatrixSquare(odd, even);
  let c1 = crc1 >>> 0;
  let l = len2;
  while (l > 0) {
    gf2MatrixSquare(even, odd);
    if ((l & 1) !== 0) c1 = gf2MatrixTimes(even, c1);
    l = Math.floor(l / 2);
    if (l === 0) break;
    gf2MatrixSquare(odd, even);
    if ((l & 1) !== 0) c1 = gf2MatrixTimes(odd, c1);
    l = Math.floor(l / 2);
  }
  return (c1 ^ (crc2 >>> 0)) >>> 0;
}

export const bif_erlang_crc32_1: BeamFn = (_vm, _p, [data]) => {
  return updateCrc32(0, iolistBytes(data));
};

export const bif_erlang_crc32_2: BeamFn = (_vm, _p, [oldCrc, data]) => {
  if (!isInteger(oldCrc)) throw new BeamError(atom("badarg"));
  return updateCrc32(Number(oldCrc) >>> 0, iolistBytes(data));
};

export const bif_erlang_crc32_combine_3: BeamFn = (_vm, _p, [c1, c2, len2]) => {
  if (!isInteger(c1) || !isInteger(c2) || !isInteger(len2)) {
    throw new BeamError(atom("badarg"));
  }
  return combineCrc32(Number(c1), Number(c2), Number(len2));
};

// ---- Adler32 ----
const ADLER_MOD = 65521;

function updateAdler32(old: number, data: Uint8Array): number {
  let a = old & 0xffff;
  let b = (old >>> 16) & 0xffff;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % ADLER_MOD;
    b = (b + a) % ADLER_MOD;
  }
  return ((b << 16) | a) >>> 0;
}

export const bif_erlang_adler32_1: BeamFn = (_vm, _p, [data]) => {
  return updateAdler32(1, iolistBytes(data));
};

export const bif_erlang_adler32_2: BeamFn = (_vm, _p, [old, data]) => {
  if (!isInteger(old)) throw new BeamError(atom("badarg"));
  return updateAdler32(Number(old) >>> 0, iolistBytes(data));
};

export const bif_erlang_adler32_combine_3: BeamFn = (_vm, _p, [a1Term, a2Term, len2Term]) => {
  if (!isInteger(a1Term) || !isInteger(a2Term) || !isInteger(len2Term)) {
    throw new BeamError(atom("badarg"));
  }
  const a1 = Number(a1Term) >>> 0;
  const a2 = Number(a2Term) >>> 0;
  const rem = Number(len2Term) % ADLER_MOD;
  let sum1 = a1 & 0xffff;
  let sum2 = (rem * sum1) % ADLER_MOD;
  sum1 += (a2 & 0xffff) + ADLER_MOD - 1;
  sum2 += ((a1 >>> 16) & 0xffff) + ((a2 >>> 16) & 0xffff) + ADLER_MOD - rem;
  if (sum1 >= ADLER_MOD) sum1 -= ADLER_MOD;
  if (sum1 >= ADLER_MOD) sum1 -= ADLER_MOD;
  sum2 %= ADLER_MOD;
  return ((sum2 << 16) | sum1) >>> 0;
};

// ---- MD5 (RFC 1321) ----
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];
const MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391
];

function computeMd5(input: Uint8Array): Uint8Array {
  const bitLen = BigInt(input.length) * 8n;
  const padLen = ((56 - ((input.length + 1) % 64)) + 64) % 64;
  const padded = new Uint8Array(input.length + 1 + padLen + 8);
  padded.set(input);
  padded[input.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Number(bitLen & 0xffffffffn), true);
  dv.setUint32(padded.length - 4, Number((bitLen >> 32n) & 0xffffffffn), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const M = new Uint32Array(16);

  for (let off = 0; off < padded.length; off += 64) {
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) & 15;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) & 15;
      }
      const sum = (F + A + MD5_K[i] + M[g]) >>> 0;
      const rot = ((sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]))) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, a0, true);
  outDv.setUint32(4, b0, true);
  outDv.setUint32(8, c0, true);
  outDv.setUint32(12, d0, true);
  return out;
}

export const bif_erlang_md5_1: BeamFn = (_vm, _p, [data]) => {
  return binary(computeMd5(iolistBytes(data)));
};

// MD5 streaming context represented as accumulated bytes binary
export const bif_erlang_md5_init_0: BeamFn = () => binary(new Uint8Array(0));

export const bif_erlang_md5_update_2: BeamFn = (_vm, _p, [ctx, data]) => {
  if (!isBinary(ctx)) throw new BeamError(atom("badarg"));
  const chunk = iolistBytes(data);
  const next = new Uint8Array(ctx.bytes.length + chunk.length);
  next.set(ctx.bytes);
  next.set(chunk, ctx.bytes.length);
  return binary(next);
};

export const bif_erlang_md5_final_1: BeamFn = (_vm, _p, [ctx]) => {
  if (!isBinary(ctx)) throw new BeamError(atom("badarg"));
  return binary(computeMd5(ctx.bytes));
};

// ---- Portable Term Hashing (phash/2, phash2/1,2) ----
function fnv1a32(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export const bif_erlang_phash_2: BeamFn = (_vm, _p, [term, range]) => {
  if (!isInteger(range)) throw new BeamError(atom("badarg"));
  const r = toNumber(range);
  if (r < 1 || r > 0x100000000) throw new BeamError(atom("badarg"));
  const h = fnv1a32(encodeEtf(term));
  return (h % r) + 1;
};

export const bif_erlang_phash2_1: BeamFn = (_vm, _p, [term]) => {
  const h = fnv1a32(encodeEtf(term));
  return h & 0x7ffffff; // 2^27 range
};

export const bif_erlang_phash2_2: BeamFn = (_vm, _p, [term, range]) => {
  if (!isInteger(range)) throw new BeamError(atom("badarg"));
  const r = toNumber(range);
  if (r < 1 || r > 0x100000000) throw new BeamError(atom("badarg"));
  const h = fnv1a32(encodeEtf(term));
  return h % r;
};

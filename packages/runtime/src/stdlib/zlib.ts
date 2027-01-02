import { atom, binary } from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { iolistToUint8Array } from "../bifs/binary.js";

interface NodeZlibLike {
  deflateSync(buf: Uint8Array, opts?: { level?: number }): Uint8Array;
  inflateSync(buf: Uint8Array): Uint8Array;
  deflateRawSync(buf: Uint8Array, opts?: { level?: number }): Uint8Array;
  inflateRawSync(buf: Uint8Array): Uint8Array;
  gzipSync(buf: Uint8Array, opts?: { level?: number }): Uint8Array;
  gunzipSync(buf: Uint8Array): Uint8Array;
}

let cachedNodeZlib: NodeZlibLike | null | undefined;

function getNodeZlib(): NodeZlibLike | null {
  if (cachedNodeZlib !== undefined) return cachedNodeZlib;
  try {
    const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
    if (proc && typeof proc.getBuiltinModule === "function") {
      const mod = proc.getBuiltinModule("node:zlib") as NodeZlibLike | undefined;
      if (mod && typeof mod.deflateSync === "function") {
        cachedNodeZlib = mod;
        return mod;
      }
    }
  } catch {
    // Fallback to pure JS implementation
  }
  cachedNodeZlib = null;
  return null;
}

// ---- Pure JS RFC 1951 Deflate (stored blocks) + Full Inflate fallback for browser runtimes ----

function adler32Bytes(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function crc32Bytes(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function deflateRawFallback(input: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const numBlocks = Math.max(1, Math.ceil(input.length / maxBlock));
  const out = new Uint8Array(input.length + numBlocks * 5);
  let inOff = 0;
  let outOff = 0;
  for (let b = 0; b < numBlocks; b++) {
    const isLast = b === numBlocks - 1 ? 1 : 0;
    const len = Math.min(maxBlock, input.length - inOff);
    const nlen = ~len & 0xffff;
    out[outOff++] = isLast;
    out[outOff++] = len & 0xff;
    out[outOff++] = (len >>> 8) & 0xff;
    out[outOff++] = nlen & 0xff;
    out[outOff++] = (nlen >>> 8) & 0xff;
    out.set(input.subarray(inOff, inOff + len), outOff);
    inOff += len;
    outOff += len;
  }
  return out.subarray(0, outOff);
}

interface HuffTree {
  readonly counts: Int32Array;
  readonly symbols: Int32Array;
}

function buildHuffman(lengths: number[]): HuffTree {
  const counts = new Int32Array(16);
  for (const l of lengths) if (l > 0) counts[l]++;
  const offsets = new Int32Array(16);
  let total = 0;
  for (let i = 1; i < 16; i++) {
    offsets[i] = total;
    total += counts[i];
  }
  const symbols = new Int32Array(total);
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i];
    if (l > 0) symbols[offsets[l]++] = i;
  }
  return { counts, symbols };
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function inflateRawFallback(src: Uint8Array): Uint8Array {
  let bitPos = 0;
  const readBits = (n: number): number => {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const byteIdx = bitPos >> 3;
      if (byteIdx >= src.length) throw new BeamError(atom("data_error"));
      val |= ((src[byteIdx] >> (bitPos & 7)) & 1) << i;
      bitPos++;
    }
    return val;
  };
  const decodeSym = (tree: HuffTree): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= readBits(1);
      const count = tree.counts[len];
      if (code - count < first) return tree.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new BeamError(atom("data_error"));
  };

  const out: number[] = [];
  let bfinal = 0;
  while (!bfinal) {
    bfinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      bitPos = (bitPos + 7) & ~7;
      const bytePos = bitPos >> 3;
      if (bytePos + 4 > src.length) throw new BeamError(atom("data_error"));
      const len = src[bytePos] | (src[bytePos + 1] << 8);
      const start = bytePos + 4;
      if (start + len > src.length) throw new BeamError(atom("data_error"));
      for (let i = 0; i < len; i++) out.push(src[start + i]);
      bitPos = (start + len) * 8;
    } else if (btype === 1 || btype === 2) {
      let litTree: HuffTree;
      let distTree: HuffTree;
      if (btype === 1) {
        const litLens = new Array<number>(288);
        for (let i = 0; i <= 143; i++) litLens[i] = 8;
        for (let i = 144; i <= 255; i++) litLens[i] = 9;
        for (let i = 256; i <= 279; i++) litLens[i] = 7;
        for (let i = 280; i <= 287; i++) litLens[i] = 8;
        litTree = buildHuffman(litLens);
        distTree = buildHuffman(new Array<number>(32).fill(5));
      } else {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clLens = new Array<number>(19).fill(0);
        for (let i = 0; i < hclen; i++) clLens[CL_ORDER[i]] = readBits(3);
        const clTree = buildHuffman(clLens);
        const total = hlit + hdist;
        const lens = new Array<number>(total).fill(0);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSym(clTree);
          if (sym < 16) {
            lens[idx++] = sym;
          } else if (sym === 16) {
            const rep = readBits(2) + 3;
            const prev = lens[idx - 1];
            for (let k = 0; k < rep; k++) lens[idx++] = prev;
          } else if (sym === 17) {
            idx += readBits(3) + 3;
          } else {
            idx += readBits(7) + 11;
          }
        }
        litTree = buildHuffman(lens.slice(0, hlit));
        distTree = buildHuffman(lens.slice(hlit));
      }
      while (true) {
        const sym = decodeSym(litTree);
        if (sym < 256) {
          out.push(sym);
        } else if (sym === 256) {
          break;
        } else {
          const lIdx = sym - 257;
          const length = LEN_BASE[lIdx] + readBits(LEN_EXTRA[lIdx]);
          const dSym = decodeSym(distTree);
          const dist = DIST_BASE[dSym] + readBits(DIST_EXTRA[dSym]);
          for (let k = 0; k < length; k++) {
            out.push(out[out.length - dist]);
          }
        }
      }
    } else {
      throw new BeamError(atom("data_error"));
    }
  }
  return new Uint8Array(out);
}

export function zlibCompressBytes(input: Uint8Array, level = 6): Uint8Array {
  const nz = getNodeZlib();
  if (nz) {
    const res = nz.deflateSync(input, { level });
    return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
  }
  const body = deflateRawFallback(input);
  const out = new Uint8Array(2 + body.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  out.set(body, 2);
  const a = adler32Bytes(input);
  const off = 2 + body.length;
  out[off] = (a >>> 24) & 0xff;
  out[off + 1] = (a >>> 16) & 0xff;
  out[off + 2] = (a >>> 8) & 0xff;
  out[off + 3] = a & 0xff;
  return out;
}

export function zlibUncompressBytes(input: Uint8Array): Uint8Array {
  const nz = getNodeZlib();
  if (nz) {
    try {
      const res = nz.inflateSync(input);
      return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
    } catch {
      throw new BeamError(atom("data_error"));
    }
  }
  if (input.length < 6) throw new BeamError(atom("data_error"));
  const cmf = input[0];
  const flg = input[1];
  if ((cmf & 0x0f) !== 8 || ((cmf << 8) | flg) % 31 !== 0) {
    throw new BeamError(atom("data_error"));
  }
  const start = (flg & 0x20) !== 0 ? 6 : 2;
  return inflateRawFallback(input.subarray(start, input.length - 4));
}

export function zlibZipBytes(input: Uint8Array): Uint8Array {
  const nz = getNodeZlib();
  if (nz) {
    const res = nz.deflateRawSync(input);
    return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
  }
  return deflateRawFallback(input);
}

export function zlibUnzipBytes(input: Uint8Array): Uint8Array {
  const nz = getNodeZlib();
  if (nz) {
    try {
      const res = nz.inflateRawSync(input);
      return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
    } catch {
      throw new BeamError(atom("data_error"));
    }
  }
  return inflateRawFallback(input);
}

export function zlibGzipBytes(input: Uint8Array): Uint8Array {
  const nz = getNodeZlib();
  if (nz) {
    const res = nz.gzipSync(input);
    return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
  }
  const body = deflateRawFallback(input);
  const out = new Uint8Array(10 + body.length + 8);
  out[0] = 0x1f;
  out[1] = 0x8b;
  out[2] = 0x08;
  out[9] = 0xff;
  out.set(body, 10);
  const dv = new DataView(out.buffer);
  dv.setUint32(10 + body.length, crc32Bytes(input), true);
  dv.setUint32(10 + body.length + 4, input.length >>> 0, true);
  return out;
}

export function zlibGunzipBytes(input: Uint8Array): Uint8Array {
  const nz = getNodeZlib();
  if (nz) {
    try {
      const res = nz.gunzipSync(input);
      return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
    } catch {
      throw new BeamError(atom("data_error"));
    }
  }
  if (input.length < 18 || input[0] !== 0x1f || input[1] !== 0x8b || input[2] !== 8) {
    throw new BeamError(atom("data_error"));
  }
  const flg = input[3];
  let off = 10;
  if (flg & 0x04) {
    const xlen = input[off] | (input[off + 1] << 8);
    off += 2 + xlen;
  }
  if (flg & 0x08) {
    while (off < input.length && input[off] !== 0) off++;
    off++;
  }
  if (flg & 0x10) {
    while (off < input.length && input[off] !== 0) off++;
    off++;
  }
  if (flg & 0x02) off += 2;
  return inflateRawFallback(input.subarray(off, input.length - 8));
}

export const bif_zlib_compress_1: BeamFn = (_vm, _p, [data]) =>
  binary(zlibCompressBytes(iolistToUint8Array(data)));

export const bif_zlib_uncompress_1: BeamFn = (_vm, _p, [data]) =>
  binary(zlibUncompressBytes(iolistToUint8Array(data)));

export const bif_zlib_zip_1: BeamFn = (_vm, _p, [data]) =>
  binary(zlibZipBytes(iolistToUint8Array(data)));

export const bif_zlib_unzip_1: BeamFn = (_vm, _p, [data]) =>
  binary(zlibUnzipBytes(iolistToUint8Array(data)));

export const bif_zlib_gzip_1: BeamFn = (_vm, _p, [data]) =>
  binary(zlibGzipBytes(iolistToUint8Array(data)));

export const bif_zlib_gunzip_1: BeamFn = (_vm, _p, [data]) =>
  binary(zlibGunzipBytes(iolistToUint8Array(data)));

export function createStdlibZlibExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-zlib",
    setup(vm: BeamVM) {
      vm.registerBifs("zlib", {
        "compress/1": bif_zlib_compress_1,
        "uncompress/1": bif_zlib_uncompress_1,
        "zip/1": bif_zlib_zip_1,
        "unzip/1": bif_zlib_unzip_1,
        "gzip/1": bif_zlib_gzip_1,
        "gunzip/1": bif_zlib_gunzip_1
      });
    }
  };
}

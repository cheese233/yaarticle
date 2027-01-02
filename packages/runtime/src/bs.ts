import {
  BeamBinary,
  BeamTerm,
  atom,
  binary,
  binaryFromString,
  bitSize,
  bitstring,
  isBitstring,
  isInteger,
  isNumber,
  numberToFloat16,
  toBigInt,
  toNumber
} from "./terms.js";
import { BeamError } from "./vm.js";

export type BsCreateSegment =
  | { type: "string"; value: string }
  | { type: "bytes"; value: Uint8Array | number[] }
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

  pushInt32(val: number, bits: number, little: boolean): void {
    if (bits < 0) throw new BeamError(atom("badarg"), "negative bit size");
    if (bits === 0) return;
    if (bits === 8) {
      this.pushByte(val);
      return;
    }
    const v0 = val >>> 0;
    if (little && bits >= 8 && (bits & 7) === 0) {
      const numBytes = bits >> 3;
      let v = v0;
      for (let i = 0; i < numBytes; i++) {
        this.pushByte(v & 0xff);
        v >>>= 8;
      }
    } else if (little && bits > 8) {
      const fullBytes = bits >> 3;
      const remBits = bits & 7;
      let v = v0;
      for (let i = 0; i < fullBytes; i++) {
        this.pushByte(v & 0xff);
        v >>>= 8;
      }
      for (let k = remBits - 1; k >= 0; k--) {
        this.pushBit((v >>> k) & 1);
      }
    } else if ((this.bitLen & 7) === 0 && (bits & 7) === 0) {
      const numBytes = bits >> 3;
      for (let shift = (numBytes - 1) * 8; shift >= 0; shift -= 8) {
        this.bytes.push((v0 >>> shift) & 0xff);
      }
      this.bitLen += bits;
    } else {
      for (let k = bits - 1; k >= 0; k--) {
        this.pushBit((v0 >>> k) & 1);
      }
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

export function bsCreateBin(segments: BsCreateSegment[]): BeamBinary {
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
        if (
          typeof seg.value === "number" &&
          seg.size <= 32 &&
          seg.value >= -0x80000000 &&
          seg.value <= 0xffffffff
        ) {
          if (seg.size === 8) {
            builder.pushByte(seg.value);
          } else {
            builder.pushInt32(seg.value, seg.size, Boolean(seg.little));
          }
        } else {
          builder.pushInt(toBigInt(seg.value), seg.size, Boolean(seg.little));
        }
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

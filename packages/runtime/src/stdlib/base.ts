import {
  ATOM_ERROR,
  ATOM_FALSE,
  ATOM_OK,
  ATOM_TRUE,
  BeamTerm,
  NIL,
  atom,
  beamMap,
  binary,
  binaryFromString,
  binaryToString,
  isAtom,
  isBinary,
  isNil,
  isTuple,
  list,
  listToArray,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { iolistToUint8Array } from "../bifs/binary.js";

function parseBaseOpts(optsTerm?: BeamTerm): {
  padding: boolean;
  caseMode: "upper" | "lower" | "mixed";
  ignoreWhitespace: boolean;
} {
  let padding = true;
  let caseMode: "upper" | "lower" | "mixed" = "upper";
  let ignoreWhitespace = false;
  if (optsTerm && !isNil(optsTerm)) {
    for (const o of listToArray(optsTerm)) {
      if (isTuple(o) && o.elements.length === 2 && isAtom(o.elements[0])) {
        const k = o.elements[0].name;
        const v = o.elements[1];
        if (k === "padding") padding = v !== ATOM_FALSE;
        else if (k === "case" && isAtom(v)) {
          if (v.name === "upper" || v.name === "lower" || v.name === "mixed") {
            caseMode = v.name;
          } else {
            throw new BeamError(atom("badarg"));
          }
        } else if (k === "ignore" && isAtom(v) && v.name === "whitespace") {
          ignoreWhitespace = true;
        }
      }
    }
  }
  return { padding, caseMode, ignoreWhitespace };
}

function argumentError(msg: string): BeamError {
  return new BeamError(
    beamMap([
      [atom("__struct__"), atom("Elixir.ArgumentError")],
      [atom("__exception__"), ATOM_TRUE],
      [atom("message"), binaryFromString(msg)]
    ]),
    msg
  );
}

function encodeB64(bytes: Uint8Array, alphabet: "base64" | "base64url", padding: boolean): string {
  return bytes.toBase64({ alphabet, omitPadding: !padding });
}

function decodeB64(
  str: string,
  alphabet: "base64" | "base64url",
  padding: boolean,
  ignoreWhitespace: boolean
): Uint8Array {
  const input = ignoreWhitespace ? str.replace(/\s+/g, "") : str;
  if (padding && input.length % 4 !== 0) {
    throw new Error("non-alphabet digit or invalid padding");
  }
  if (!padding && input.includes("=")) {
    throw new Error("unexpected padding");
  }
  return Uint8Array.fromBase64(input, { alphabet, lastChunkHandling: "strict" });
}

// ---- Base32 (RFC 4648 & Extended Hex) ----

const B32_STD = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const B32_HEX = "0123456789ABCDEFGHIJKLMNOPQRSTUV";

function encodeBase32(bytes: Uint8Array, alphabet: string, lower: boolean, padding: boolean): string {
  const alpha = lower ? alphabet.toLowerCase() : alphabet;
  let out = "";
  let bits = 0;
  let val = 0;
  for (let i = 0; i < bytes.length; i++) {
    val = (val << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += alpha[(val >>> bits) & 31];
    }
  }
  if (bits > 0) {
    out += alpha[(val << (5 - bits)) & 31];
  }
  if (padding) {
    while (out.length % 8 !== 0) out += "=";
  }
  return out;
}

function decodeBase32(
  str: string,
  alphabet: string,
  caseMode: "upper" | "lower" | "mixed",
  padding: boolean
): Uint8Array {
  if (padding && str.length % 8 !== 0) throw new Error("invalid base32 length");
  let clean = str;
  if (padding) {
    clean = str.replace(/=+$/, "");
  } else if (str.includes("=")) {
    throw new Error("unexpected padding");
  }
  const upperAlpha = alphabet;
  const lowerAlpha = alphabet.toLowerCase();
  const out: number[] = [];
  let bits = 0;
  let val = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    let idx = -1;
    if (caseMode === "upper") idx = upperAlpha.indexOf(ch);
    else if (caseMode === "lower") idx = lowerAlpha.indexOf(ch);
    else {
      idx = upperAlpha.indexOf(ch);
      if (idx < 0) idx = lowerAlpha.indexOf(ch);
    }
    if (idx < 0) throw new Error(`invalid base32 char: ${ch}`);
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((val >>> bits) & 0xff);
    }
  }
  if (bits >= 5 || (bits > 0 && (val & ((1 << bits) - 1)) !== 0)) {
    throw new Error("non-zero trailing base32 bits");
  }
  return new Uint8Array(out);
}

// ---- Elixir `Base` exports ----

export const bif_Elixir_Base_encode64_1: BeamFn = (_vm, _p, [data]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  return binaryFromString(encodeB64(data.bytes, "base64", true));
};

export const bif_Elixir_Base_encode64_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding } = parseBaseOpts(opts);
  return binaryFromString(encodeB64(data.bytes, "base64", padding));
};

export const bif_Elixir_Base_decode64_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_decode64_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_decode64_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, ignoreWhitespace } = parseBaseOpts(opts);
  try {
    return tuple(ATOM_OK, binary(decodeB64(binaryToString(data), "base64", padding, ignoreWhitespace)));
  } catch {
    return ATOM_ERROR;
  }
};

export const bif_Elixir_Base_decode64_bang_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_decode64_bang_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_decode64_bang_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, ignoreWhitespace } = parseBaseOpts(opts);
  try {
    return binary(decodeB64(binaryToString(data), "base64", padding, ignoreWhitespace));
  } catch (e: any) {
    throw argumentError(`non-alphabet digit found: ${String(e?.message ?? e)}`);
  }
};

export const bif_Elixir_Base_url_encode64_1: BeamFn = (_vm, _p, [data]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  return binaryFromString(encodeB64(data.bytes, "base64url", true));
};

export const bif_Elixir_Base_url_encode64_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding } = parseBaseOpts(opts);
  return binaryFromString(encodeB64(data.bytes, "base64url", padding));
};

export const bif_Elixir_Base_url_decode64_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_url_decode64_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_url_decode64_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, ignoreWhitespace } = parseBaseOpts(opts);
  try {
    return tuple(ATOM_OK, binary(decodeB64(binaryToString(data), "base64url", padding, ignoreWhitespace)));
  } catch {
    return ATOM_ERROR;
  }
};

export const bif_Elixir_Base_url_decode64_bang_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_url_decode64_bang_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_url_decode64_bang_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, ignoreWhitespace } = parseBaseOpts(opts);
  try {
    return binary(decodeB64(binaryToString(data), "base64url", padding, ignoreWhitespace));
  } catch (e: any) {
    throw argumentError(`non-alphabet digit found: ${String(e?.message ?? e)}`);
  }
};

export const bif_Elixir_Base_encode16_1: BeamFn = (_vm, _p, [data]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  return binaryFromString(data.bytes.toHex().toUpperCase());
};

export const bif_Elixir_Base_encode16_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { caseMode } = parseBaseOpts(opts);
  const hex = data.bytes.toHex();
  return binaryFromString(caseMode === "lower" ? hex : hex.toUpperCase());
};

function decodeHexStrict(str: string, caseMode: "upper" | "lower" | "mixed"): Uint8Array {
  if (str.length % 2 !== 0) throw new Error("odd-length string");
  if (caseMode === "upper" && /[a-f]/.test(str)) throw new Error("lowercase digit in upper mode");
  if (caseMode === "lower" && /[A-F]/.test(str)) throw new Error("uppercase digit in lower mode");
  return Uint8Array.fromHex(str);
}

export const bif_Elixir_Base_decode16_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_decode16_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_decode16_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { caseMode } = parseBaseOpts(opts);
  try {
    return tuple(ATOM_OK, binary(decodeHexStrict(binaryToString(data), caseMode)));
  } catch {
    return ATOM_ERROR;
  }
};

export const bif_Elixir_Base_decode16_bang_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_decode16_bang_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_decode16_bang_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { caseMode } = parseBaseOpts(opts);
  try {
    return binary(decodeHexStrict(binaryToString(data), caseMode));
  } catch (e: any) {
    throw argumentError(String(e?.message ?? "invalid base16"));
  }
};

export const bif_Elixir_Base_encode32_1: BeamFn = (_vm, _p, [data]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  return binaryFromString(encodeBase32(data.bytes, B32_STD, false, true));
};

export const bif_Elixir_Base_encode32_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, caseMode } = parseBaseOpts(opts);
  return binaryFromString(encodeBase32(data.bytes, B32_STD, caseMode === "lower", padding));
};

export const bif_Elixir_Base_decode32_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_decode32_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_decode32_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, caseMode } = parseBaseOpts(opts);
  try {
    return tuple(ATOM_OK, binary(decodeBase32(binaryToString(data), B32_STD, caseMode, padding)));
  } catch {
    return ATOM_ERROR;
  }
};

export const bif_Elixir_Base_decode32_bang_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_decode32_bang_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_decode32_bang_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, caseMode } = parseBaseOpts(opts);
  try {
    return binary(decodeBase32(binaryToString(data), B32_STD, caseMode, padding));
  } catch (e: any) {
    throw argumentError(String(e?.message ?? "invalid base32"));
  }
};

export const bif_Elixir_Base_hex_encode32_1: BeamFn = (_vm, _p, [data]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  return binaryFromString(encodeBase32(data.bytes, B32_HEX, false, true));
};

export const bif_Elixir_Base_hex_encode32_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, caseMode } = parseBaseOpts(opts);
  return binaryFromString(encodeBase32(data.bytes, B32_HEX, caseMode === "lower", padding));
};

export const bif_Elixir_Base_hex_decode32_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_hex_decode32_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_hex_decode32_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, caseMode } = parseBaseOpts(opts);
  try {
    return tuple(ATOM_OK, binary(decodeBase32(binaryToString(data), B32_HEX, caseMode, padding)));
  } catch {
    return ATOM_ERROR;
  }
};

export const bif_Elixir_Base_hex_decode32_bang_1: BeamFn = (vm, p, [data]) =>
  bif_Elixir_Base_hex_decode32_bang_2(vm, p, [data, NIL]);

export const bif_Elixir_Base_hex_decode32_bang_2: BeamFn = (_vm, _p, [data, opts]) => {
  if (!isBinary(data)) throw new BeamError(atom("badarg"));
  const { padding, caseMode } = parseBaseOpts(opts);
  try {
    return binary(decodeBase32(binaryToString(data), B32_HEX, caseMode, padding));
  } catch (e: any) {
    throw argumentError(String(e?.message ?? "invalid hex base32"));
  }
};

// ---- Erlang `:base64` exports ----

export const bif_base64_encode_1: BeamFn = (_vm, _p, [data]) => {
  return binaryFromString(iolistToUint8Array(data).toBase64());
};

export const bif_base64_decode_1: BeamFn = (_vm, _p, [data]) => {
  const str = new TextDecoder("latin1").decode(iolistToUint8Array(data)).replace(/\s+/g, "");
  try {
    return binary(Uint8Array.fromBase64(str));
  } catch {
    throw new BeamError(atom("badarg"));
  }
};

export const bif_base64_mime_decode_1: BeamFn = (_vm, _p, [data]) => {
  const raw = new TextDecoder("latin1").decode(iolistToUint8Array(data));
  const clean = raw.replace(/[^A-Za-z0-9+/=]/g, "");
  try {
    return binary(Uint8Array.fromBase64(clean));
  } catch {
    throw new BeamError(atom("badarg"));
  }
};

export const bif_base64_encode_to_string_1: BeamFn = (_vm, _p, [data]) => {
  const s = iolistToUint8Array(data).toBase64();
  return list(...Array.from(s, (c) => c.charCodeAt(0)));
};

export const bif_base64_decode_to_string_1: BeamFn = (vm, p, [data]) => {
  const bin = bif_base64_decode_1(vm, p, [data]) as { bytes: Uint8Array };
  return list(...Array.from(bin.bytes));
};

export function createStdlibBaseExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-base",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.Base", {
        "encode64/1": bif_Elixir_Base_encode64_1,
        "encode64/2": bif_Elixir_Base_encode64_2,
        "decode64/1": bif_Elixir_Base_decode64_1,
        "decode64/2": bif_Elixir_Base_decode64_2,
        "decode64!/1": bif_Elixir_Base_decode64_bang_1,
        "decode64!/2": bif_Elixir_Base_decode64_bang_2,
        "url_encode64/1": bif_Elixir_Base_url_encode64_1,
        "url_encode64/2": bif_Elixir_Base_url_encode64_2,
        "url_decode64/1": bif_Elixir_Base_url_decode64_1,
        "url_decode64/2": bif_Elixir_Base_url_decode64_2,
        "url_decode64!/1": bif_Elixir_Base_url_decode64_bang_1,
        "url_decode64!/2": bif_Elixir_Base_url_decode64_bang_2,
        "encode16/1": bif_Elixir_Base_encode16_1,
        "encode16/2": bif_Elixir_Base_encode16_2,
        "decode16/1": bif_Elixir_Base_decode16_1,
        "decode16/2": bif_Elixir_Base_decode16_2,
        "decode16!/1": bif_Elixir_Base_decode16_bang_1,
        "decode16!/2": bif_Elixir_Base_decode16_bang_2,
        "encode32/1": bif_Elixir_Base_encode32_1,
        "encode32/2": bif_Elixir_Base_encode32_2,
        "decode32/1": bif_Elixir_Base_decode32_1,
        "decode32/2": bif_Elixir_Base_decode32_2,
        "decode32!/1": bif_Elixir_Base_decode32_bang_1,
        "decode32!/2": bif_Elixir_Base_decode32_bang_2,
        "hex_encode32/1": bif_Elixir_Base_hex_encode32_1,
        "hex_encode32/2": bif_Elixir_Base_hex_encode32_2,
        "hex_decode32/1": bif_Elixir_Base_hex_decode32_1,
        "hex_decode32/2": bif_Elixir_Base_hex_decode32_2,
        "hex_decode32!/1": bif_Elixir_Base_hex_decode32_bang_1,
        "hex_decode32!/2": bif_Elixir_Base_hex_decode32_bang_2
      });
      vm.registerBifs("base64", {
        "encode/1": bif_base64_encode_1,
        "decode/1": bif_base64_decode_1,
        "mime_decode/1": bif_base64_mime_decode_1,
        "encode_to_string/1": bif_base64_encode_to_string_1,
        "decode_to_string/1": bif_base64_decode_to_string_1
      });
    }
  };
}

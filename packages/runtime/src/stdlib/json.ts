import {
  ATOM_ERROR,
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_OK,
  ATOM_TRUE,
  BeamBinary,
  BeamMap,
  BeamTerm,
  NIL,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  float,
  isAtom,
  isBinary,
  isCons,
  isFloat,
  isFun,
  isInteger,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  normalizeInt,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { BeamProcess } from "../scheduler.js";

const utf8Fatal = /*#__PURE__*/ new TextDecoder("utf-8", { fatal: true });

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad4(n: number): string {
  return n < 0 ? `-${String(-n).padStart(4, "0")}` : String(n).padStart(4, "0");
}

function formatMicrosecond(usTerm: BeamTerm | undefined): string {
  if (!usTerm || !isTuple(usTerm) || usTerm.elements.length !== 2) return "";
  const val = Number(usTerm.elements[0]);
  const prec = Number(usTerm.elements[1]);
  if (!prec || prec <= 0) return "";
  return `.${String(val).padStart(6, "0").slice(0, prec)}`;
}

function formatDateStruct(m: BeamMap): string {
  const y = Number(mapGet(m, atom("year")) ?? 0);
  const mo = Number(mapGet(m, atom("month")) ?? 1);
  const d = Number(mapGet(m, atom("day")) ?? 1);
  return `${pad4(y)}-${pad2(mo)}-${pad2(d)}`;
}

function formatTimeStruct(m: BeamMap): string {
  const h = Number(mapGet(m, atom("hour")) ?? 0);
  const mi = Number(mapGet(m, atom("minute")) ?? 0);
  const s = Number(mapGet(m, atom("second")) ?? 0);
  return `${pad2(h)}:${pad2(mi)}:${pad2(s)}${formatMicrosecond(mapGet(m, atom("microsecond")))}`;
}

function formatDurationStruct(m: BeamMap): string {
  const y = Number(mapGet(m, atom("year")) ?? 0);
  const mo = Number(mapGet(m, atom("month")) ?? 0);
  const w = Number(mapGet(m, atom("week")) ?? 0);
  const d = Number(mapGet(m, atom("day")) ?? 0);
  const h = Number(mapGet(m, atom("hour")) ?? 0);
  const mi = Number(mapGet(m, atom("minute")) ?? 0);
  const s = Number(mapGet(m, atom("second")) ?? 0);
  const us = formatMicrosecond(mapGet(m, atom("microsecond")));
  let datePart = "";
  if (y) datePart += `${y}Y`;
  if (mo) datePart += `${mo}M`;
  if (w) datePart += `${w}W`;
  if (d) datePart += `${d}D`;
  let timePart = "";
  if (h) timePart += `${h}H`;
  if (mi) timePart += `${mi}M`;
  if (s || us || (!datePart && !timePart)) timePart += `${s}${us}S`;
  return `P${datePart}${timePart ? `T${timePart}` : ""}`;
}

function formatOffset(utcOff: number, stdOff: number, zoneAbbr: string): string {
  const total = utcOff + stdOff;
  if (total === 0 && (zoneAbbr === "UTC" || zoneAbbr === "Etc/UTC")) return "Z";
  const sign = total >= 0 ? "+" : "-";
  const abs = Math.abs(total);
  const hh = Math.floor(abs / 3600);
  const mm = Math.floor((abs % 3600) / 60);
  return `${sign}${pad2(hh)}:${pad2(mm)}`;
}

function encodeError(msg: string): BeamError {
  return new BeamError(
    beamMap([
      [atom("__struct__"), atom("Elixir.Protocol.UndefinedError")],
      [atom("__exception__"), ATOM_TRUE],
      [atom("message"), binaryFromString(msg)]
    ]),
    msg
  );
}

function decodeError(msg: string, pos = 0): BeamError {
  return new BeamError(
    beamMap([
      [atom("__struct__"), atom("Elixir.JSON.DecodeError")],
      [atom("__exception__"), ATOM_TRUE],
      [atom("position"), pos],
      [atom("data"), binaryFromString("")],
      [atom("message"), binaryFromString(msg)]
    ]),
    msg
  );
}

function keyToString(k: BeamTerm): string {
  if (isBinary(k)) {
    try {
      return utf8Fatal.decode(k.bytes);
    } catch {
      throw new BeamError(atom("badarg"), "invalid UTF-8 binary key");
    }
  }
  if (isAtom(k)) return k.name;
  if (isInteger(k)) return String(k);
  if (isFloat(k)) return Number.isInteger(k.value) ? `${k.value}.0` : String(k.value);
  throw encodeError("JSON object keys must be strings, atoms, or numbers");
}

function encodeBeamToJsonString(
  vm: BeamVM,
  proc: BeamProcess,
  term: BeamTerm,
  customEncoder?: BeamTerm
): string {
  if (customEncoder && isFun(customEncoder)) {
    const res = vm.callFunMaybeAsync(proc, customEncoder, [term, customEncoder]);
    if (res instanceof Promise) {
      throw new BeamError(atom("badarg"), "async custom JSON encoder not supported in sync path");
    }
    if (isBinary(res)) return binaryToString(res);
  }
  if (typeof term === "number") return String(term);
  if (typeof term === "bigint") return term.toString(10);
  switch (term.tag) {
    case "float": {
      const v = term.value;
      if (!Number.isFinite(v)) throw encodeError("cannot encode non-finite float");
      if (Object.is(v, -0)) return "-0.0";
      const s = String(v);
      return !s.includes(".") && !s.includes("e") && !s.includes("E") ? `${s}.0` : s;
    }
    case "atom":
      if (term === ATOM_TRUE) return "true";
      if (term === ATOM_FALSE) return "false";
      if (term === ATOM_NIL) return "null";
      return JSON.stringify(term.name);
    case "binary": {
      if ((term.bitLength & 7) !== 0) throw encodeError("cannot encode non-byte-aligned bitstring");
      let str: string;
      try {
        str = utf8Fatal.decode(term.bytes);
      } catch {
        throw encodeError("invalid UTF-8 binary");
      }
      return JSON.stringify(str);
    }
    case "nil":
      return "[]";
    case "cons": {
      const items = listToArray(term);
      const parts = new Array<string>(items.length);
      for (let i = 0; i < items.length; i++) {
        parts[i] = encodeBeamToJsonString(vm, proc, items[i], customEncoder);
      }
      return `[${parts.join(",")}]`;
    }
    case "map": {
      const st = mapGet(term, atom("__struct__"));
      if (st && isAtom(st)) {
        switch (st.name) {
          case "Elixir.Date":
            return JSON.stringify(formatDateStruct(term));
          case "Elixir.Time":
            return JSON.stringify(formatTimeStruct(term));
          case "Elixir.NaiveDateTime":
            return JSON.stringify(`${formatDateStruct(term)}T${formatTimeStruct(term)}`);
          case "Elixir.DateTime": {
            const utcOff = Number(mapGet(term, atom("utc_offset")) ?? 0);
            const stdOff = Number(mapGet(term, atom("std_offset")) ?? 0);
            const abbr = mapGet(term, atom("zone_abbr"));
            const abbrStr = abbr && isBinary(abbr) ? binaryToString(abbr) : "UTC";
            return JSON.stringify(
              `${formatDateStruct(term)}T${formatTimeStruct(term)}${formatOffset(utcOff, stdOff, abbrStr)}`
            );
          }
          case "Elixir.Duration":
            return JSON.stringify(formatDurationStruct(term));
          case "Elixir.MapSet": {
            const inner = mapGet(term, atom("map"));
            if (inner && isMap(inner)) {
              const parts = inner.entries.map(([k]) =>
                encodeBeamToJsonString(vm, proc, k, customEncoder)
              );
              return `[${parts.join(",")}]`;
            }
            return "[]";
          }
          default: {
            const implMod = `Elixir.JSON.Encoder.${st.name.replace(/^Elixir\./, "")}`;
            if (vm.hasFunction(implMod, "encode", 2)) {
              const res = vm.callMaybeAsync(proc, implMod, "encode", 2, [term, ATOM_NIL]);
              if (!(res instanceof Promise) && isBinary(res)) {
                return binaryToString(res);
              }
            }
            throw encodeError(`protocol JSON.Encoder not implemented for ${st.name}`);
          }
        }
      }
      const pairs = new Array<string>(term.entries.length);
      for (let i = 0; i < term.entries.length; i++) {
        const [k, v] = term.entries[i];
        pairs[i] = `${JSON.stringify(keyToString(k))}:${encodeBeamToJsonString(vm, proc, v, customEncoder)}`;
      }
      return `{${pairs.join(",")}}`;
    }
    default:
      throw encodeError(`cannot encode BEAM term of type ${term.tag} to JSON`);
  }
}

const SPECIAL_NUM_RE = /\.\d*(?:0)?(?:[eE][+-]?\d+)?(?=[,\s\]}]|$)|[eE][+-]?\d+|\d{16,}/;

// Sentinel wrapper to distinguish floats like 1.0 from integers 1 during reviver pass
class JsonFloatBox {
  constructor(readonly value: number) {}
}

function jsToBeamJson(val: unknown): BeamTerm {
  if (val === null) return ATOM_NIL;
  if (val === true) return ATOM_TRUE;
  if (val === false) return ATOM_FALSE;
  if (typeof val === "string") return binaryFromString(val);
  if (typeof val === "bigint") return normalizeInt(val);
  if (val instanceof JsonFloatBox) return float(val.value);
  if (typeof val === "number") {
    return Number.isInteger(val) && Number.isSafeInteger(val) ? val : float(val);
  }
  if (Array.isArray(val)) {
    const out = new Array<BeamTerm>(val.length);
    for (let i = 0; i < val.length; i++) out[i] = jsToBeamJson(val[i]);
    return list(...out);
  }
  if (typeof val === "object") {
    const keys = Object.keys(val as Record<string, unknown>);
    const entries = new Array<[BeamTerm, BeamTerm]>(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      entries[i] = [binaryFromString(k), jsToBeamJson((val as Record<string, unknown>)[k])];
    }
    return beamMap(entries);
  }
  return ATOM_NIL;
}

function decodeJsonBinary(bin: BeamBinary): BeamTerm {
  let str: string;
  try {
    str = utf8Fatal.decode(bin.bytes);
  } catch {
    throw decodeError("invalid UTF-8 in JSON input");
  }
  let parsed: unknown;
  try {
    if (SPECIAL_NUM_RE.test(str)) {
      parsed = (JSON.parse as any)(
        str,
        (_k: string, v: unknown, ctx?: { source?: string }) => {
          if (typeof v === "number" && ctx?.source) {
            const src = ctx.source;
            if (src.includes(".") || src.includes("e") || src.includes("E")) {
              return new JsonFloatBox(v);
            }
            if (src.length >= 16) {
              try {
                return BigInt(src);
              } catch {
                return new JsonFloatBox(v);
              }
            }
          }
          return v;
        }
      );
    } else {
      parsed = JSON.parse(str);
    }
  } catch (e: any) {
    throw decodeError(String(e?.message ?? "invalid JSON"));
  }
  return jsToBeamJson(parsed);
}

// ---- Elixir `JSON` module ----

export const bif_Elixir_JSON_encode_bang_1: BeamFn = (vm, proc, [term]) => {
  return binaryFromString(encodeBeamToJsonString(vm, proc, term));
};

export const bif_Elixir_JSON_encode_bang_2: BeamFn = (vm, proc, [term, encoder]) => {
  return binaryFromString(encodeBeamToJsonString(vm, proc, term, encoder));
};

export const bif_Elixir_JSON_encode_to_iodata_bang_1: BeamFn = bif_Elixir_JSON_encode_bang_1;
export const bif_Elixir_JSON_encode_to_iodata_bang_2: BeamFn = bif_Elixir_JSON_encode_bang_2;

export const bif_Elixir_JSON_decode_bang_1: BeamFn = (_vm, _p, [bin]) => {
  if (!isBinary(bin)) throw new BeamError(atom("badarg"));
  return decodeJsonBinary(bin);
};

export const bif_Elixir_JSON_decode_1: BeamFn = (_vm, _p, [bin]) => {
  if (!isBinary(bin)) throw new BeamError(atom("badarg"));
  try {
    return tuple(ATOM_OK, decodeJsonBinary(bin));
  } catch (e: any) {
    const reason = e instanceof BeamError ? e.reason : tuple(atom("unexpected_byte"), 0);
    return tuple(ATOM_ERROR, reason);
  }
};

// ---- Erlang OTP 27+/29 `:json` module ----

export const bif_json_encode_1: BeamFn = (vm, proc, [term]) => {
  return binaryFromString(encodeBeamToJsonString(vm, proc, term));
};

export const bif_json_decode_1: BeamFn = (_vm, _p, [bin]) => {
  if (!isBinary(bin)) throw new BeamError(atom("badarg"));
  return decodeJsonBinary(bin);
};

export const bif_json_format_1: BeamFn = (vm, proc, [term]) => {
  const compact = encodeBeamToJsonString(vm, proc, term);
  return binaryFromString(JSON.stringify(JSON.parse(compact), null, 2));
};

export const bif_json_format_2: BeamFn = (vm, proc, [term, opts]) => {
  let indent = 2;
  if (isMap(opts)) {
    const ind = mapGet(opts, atom("indent"));
    if (ind !== undefined && isInteger(ind)) indent = Number(ind);
  }
  const compact = encodeBeamToJsonString(vm, proc, term);
  return binaryFromString(JSON.stringify(JSON.parse(compact), null, indent));
};

export function createStdlibJsonExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-json",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.JSON", {
        "encode!/1": bif_Elixir_JSON_encode_bang_1,
        "encode!/2": bif_Elixir_JSON_encode_bang_2,
        "encode_to_iodata!/1": bif_Elixir_JSON_encode_to_iodata_bang_1,
        "encode_to_iodata!/2": bif_Elixir_JSON_encode_to_iodata_bang_2,
        "decode/1": bif_Elixir_JSON_decode_1,
        "decode!/1": bif_Elixir_JSON_decode_bang_1
      });
      vm.registerBifs("json", {
        "encode/1": bif_json_encode_1,
        "decode/1": bif_json_decode_1,
        "format/1": bif_json_format_1,
        "format/2": bif_json_format_2
      });
    }
  };
}

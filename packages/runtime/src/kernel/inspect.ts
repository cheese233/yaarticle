import {
  BeamBinary,
  BeamMap,
  BeamTerm,
  atom,
  binaryFromString,
  binaryToString,
  bitSize,
  compareTerm,
  isAtom,
  isBinary,
  isCons,
  isInteger,
  isMap,
  isNil,
  isTuple,
  listToArray,
  mapGet,
  toBigInt
} from "../terms.js";
import { BeamExtension, BeamFn, BeamVM } from "../vm.js";

interface InspectOpts {
  limit: number;
  base: "decimal" | "hex" | "octal" | "binary";
  charlists: "infer" | "as_lists" | "as_charlists";
  binaries: "infer" | "as_binaries" | "as_strings";
  structs: boolean;
}

function parseInspectOpts(optsTerm?: BeamTerm): InspectOpts {
  const opts: InspectOpts = {
    limit: 50,
    base: "decimal",
    charlists: "infer",
    binaries: "infer",
    structs: true
  };
  if (!optsTerm || isNil(optsTerm)) return opts;
  try {
    for (const pair of listToArray(optsTerm)) {
      if (!isTuple(pair) || pair.elements.length !== 2 || !isAtom(pair.elements[0])) continue;
      const key = pair.elements[0].name;
      const val = pair.elements[1];
      if (key === "limit") {
        if (isAtom(val) && val.name === "infinity") opts.limit = Infinity;
        else if (isInteger(val)) opts.limit = Number(val);
      } else if (key === "base" && isAtom(val)) {
        if (val.name === "hex" || val.name === "octal" || val.name === "binary" || val.name === "decimal") {
          opts.base = val.name;
        }
      } else if (key === "charlists" && isAtom(val)) {
        if (val.name === "as_lists" || val.name === "as_charlists" || val.name === "infer") {
          opts.charlists = val.name;
        }
      } else if (key === "binaries" && isAtom(val)) {
        if (val.name === "as_binaries" || val.name === "as_strings" || val.name === "infer") {
          opts.binaries = val.name;
        }
      } else if (key === "structs" && isAtom(val)) {
        opts.structs = val.name !== "false";
      }
    }
  } catch {
    // ignore malformed opts
  }
  return opts;
}

const VALID_ATOM_RE = /^[a-z_][a-zA-Z0-9_@]*[?!]?$/;
const MODULE_ATOM_RE = /^Elixir\.([A-Z][a-zA-Z0-9_]*(?:\.[A-Z][a-zA-Z0-9_]*)*)$/;

function escapeElixirString(s: string, quoteChar: string): string {
  let out = quoteChar;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (ch === quoteChar) out += `\\${quoteChar}`;
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (ch === "\v") out += "\\v";
    else if (cp === 0) out += "\\0";
    else if (cp === 7) out += "\\a";
    else if (cp === 27) out += "\\e";
    else if (cp < 0x20 || cp === 0x7f) {
      out += `\\x${cp.toString(16).toUpperCase().padStart(2, "0")}`;
    } else {
      out += ch;
    }
  }
  return out + quoteChar;
}

const fatalUtf8Decoder = /*#__PURE__*/ new TextDecoder("utf-8", { fatal: true });

function isPrintableUtf8(bytes: Uint8Array): boolean {
  let hasNonAscii = false;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0x80) {
      hasNonAscii = true;
      break;
    }
    if ((b < 0x20 && b !== 9 && b !== 10 && b !== 13) || b === 0x7f) {
      return false;
    }
  }
  if (!hasNonAscii) return true;
  let s: string;
  try {
    s = fatalUtf8Decoder.decode(bytes);
  } catch {
    return false;
  }
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if ((cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13) || cp === 0x7f) return false;
  }
  return true;
}

function formatInt(n: number | bigint, base: InspectOpts["base"]): string {
  const bi = toBigInt(n);
  const neg = bi < 0n ? "-" : "";
  const abs = bi < 0n ? -bi : bi;
  switch (base) {
    case "hex":
      return `${neg}0x${abs.toString(16).toUpperCase()}`;
    case "octal":
      return `${neg}0o${abs.toString(8)}`;
    case "binary":
      return `${neg}0b${abs.toString(2)}`;
    default:
      return `${neg}${abs.toString(10)}`;
  }
}

function formatAtom(name: string): string {
  if (name === "nil" || name === "true" || name === "false") return name;
  const modMatch = MODULE_ATOM_RE.exec(name);
  if (modMatch) return modMatch[1];
  if (VALID_ATOM_RE.test(name)) return `:${name}`;
  return `:${escapeElixirString(name, '"')}`;
}

function formatBitstring(b: BeamBinary, opts: InspectOpts): string {
  const bits = bitSize(b);
  if ((bits & 7) === 0 && opts.binaries !== "as_binaries") {
    if (opts.binaries === "as_strings" || isPrintableUtf8(b.bytes)) {
      return escapeElixirString(binaryToString(b), '"');
    }
  }
  const fullBytes = bits >> 3;
  const remBits = bits & 7;
  const parts: string[] = [];
  const lim = Math.min(fullBytes, opts.limit);
  for (let i = 0; i < lim; i++) {
    parts.push(String(b.bytes[i]));
  }
  if (fullBytes > opts.limit) {
    parts.push("...");
  } else if (remBits !== 0) {
    const val = b.bytes[fullBytes] >> (8 - remBits);
    parts.push(`${val}::size(${remBits})`);
  }
  return `<<${parts.join(", ")}>>`;
}

function formatMap(m: BeamMap, opts: InspectOpts): string {
  const structTag = mapGet(m, atom("__struct__"));
  if (opts.structs && structTag && isAtom(structTag)) {
    const modName = formatAtom(structTag.name);
    if (structTag.name === "Elixir.Range") {
      const first = mapGet(m, atom("first"));
      const last = mapGet(m, atom("last"));
      const step = mapGet(m, atom("step"));
      if (first !== undefined && last !== undefined && isInteger(first) && isInteger(last)) {
        const s = step !== undefined && isInteger(step) ? Number(step) : 1;
        const defaultStep = toBigInt(first) <= toBigInt(last) ? 1 : -1;
        if (s === defaultStep) return `${first}..${last}`;
        return `${first}..${last}//${s}`;
      }
    }
    if (structTag.name === "Elixir.Regex") {
      const src = mapGet(m, atom("source"));
      const reOpts = mapGet(m, atom("opts"));
      if (src && isBinary(src)) {
        const optStr = reOpts && isBinary(reOpts) ? binaryToString(reOpts) : "";
        return `~r/${binaryToString(src)}/${optStr}`;
      }
    }
    const fields = m.entries
      .filter(([k]) => !(isAtom(k) && k.name === "__struct__"))
      .toSorted(([a], [b]) => compareTerm(a, b));
    const rendered = fields
      .map(([k, v]) =>
        isAtom(k) && VALID_ATOM_RE.test(k.name)
          ? `${k.name}: ${inspectTerm(v, opts)}`
          : `${inspectTerm(k, opts)} => ${inspectTerm(v, opts)}`
      )
      .join(", ");
    return `%${modName}{${rendered}}`;
  }

  const sorted = m.entries.toSorted(([a], [b]) => compareTerm(a, b));
  const allKw =
    sorted.length > 0 &&
    sorted.every(
      ([k]) => isAtom(k) && VALID_ATOM_RE.test(k.name) && k.name !== "true" && k.name !== "false" && k.name !== "nil"
    );
  const items = sorted.slice(0, opts.limit).map(([k, v]) =>
    allKw
      ? `${(k as { name: string }).name}: ${inspectTerm(v, opts)}`
      : `${inspectTerm(k, opts)} => ${inspectTerm(v, opts)}`
  );
  if (sorted.length > opts.limit) items.push("...");
  return `%{${items.join(", ")}}`;
}

export function inspectTerm(term: BeamTerm, opts: InspectOpts): string {
  if (typeof term === "number" || typeof term === "bigint") {
    return formatInt(term, opts.base);
  }
  switch (term.tag) {
    case "float":
      return Object.is(term.value, -0)
        ? "-0.0"
        : Number.isInteger(term.value)
          ? `${term.value}.0`
          : String(term.value);
    case "atom":
      return formatAtom(term.name);
    case "nil":
      return "[]";
    case "binary":
      return formatBitstring(term, opts);
    case "tuple": {
      const items = term.elements.slice(0, opts.limit).map((e) => inspectTerm(e, opts));
      if (term.elements.length > opts.limit) items.push("...");
      return `{${items.join(", ")}}`;
    }
    case "cons": {
      const elems: BeamTerm[] = [];
      let cur: BeamTerm = term;
      let proper = true;
      while (isCons(cur)) {
        elems.push(cur.head);
        cur = cur.tail;
      }
      if (!isNil(cur)) proper = false;

      if (proper && opts.charlists !== "as_lists") {
        const isCharlist =
          elems.length > 0 &&
          elems.every(
            (e) =>
              isInteger(e) &&
              ((Number(e) >= 32 && Number(e) <= 126) || Number(e) === 9 || Number(e) === 10 || Number(e) === 13)
          );
        if (isCharlist) {
          const s = elems.map((e) => String.fromCodePoint(Number(e))).join("");
          return `~c${escapeElixirString(s, '"')}`;
        }
      }

      if (
        proper &&
        elems.length > 0 &&
        elems.every(
          (e) =>
            isTuple(e) &&
            e.elements.length === 2 &&
            isAtom(e.elements[0]) &&
            VALID_ATOM_RE.test(e.elements[0].name) &&
            e.elements[0].name !== "true" &&
            e.elements[0].name !== "false" &&
            e.elements[0].name !== "nil"
        )
      ) {
        const kws = elems
          .slice(0, opts.limit)
          .map((e) => {
            const t = e as { elements: readonly BeamTerm[] };
            return `${(t.elements[0] as { name: string }).name}: ${inspectTerm(t.elements[1], opts)}`;
          });
        if (elems.length > opts.limit) kws.push("...");
        return `[${kws.join(", ")}]`;
      }

      const rendered = elems.slice(0, opts.limit).map((e) => inspectTerm(e, opts));
      if (elems.length > opts.limit) rendered.push("...");
      if (!proper) {
        return `[${rendered.join(", ")} | ${inspectTerm(cur, opts)}]`;
      }
      return `[${rendered.join(", ")}]`;
    }
    case "map":
      return formatMap(term, opts);
    case "pid":
      return `#PID<0.${term.id}.0>`;
    case "port":
      return `#Port<0.${term.id}>`;
    case "ref":
      return `#Reference<0.0.0.${term.id}>`;
    case "fun":
      return term.external
        ? `&${formatAtom(term.module)}.${term.name}/${term.arity}`
        : `#Function<${term.module}.${term.name}/${term.arity}>`;
    case "js_ref":
      return `#JsRef<${String(term.value)}>`;
  }
}

export const bif_beam_js_kernel_inspect_inspect_1: BeamFn = (_vm, _p, [term]) => {
  return binaryFromString(inspectTerm(term, parseInspectOpts()));
};

export const bif_beam_js_kernel_inspect_inspect_2: BeamFn = (_vm, _p, [term, opts]) => {
  return binaryFromString(inspectTerm(term, parseInspectOpts(opts)));
};

export function createKernelInspectExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-inspect",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_inspect", {
        "inspect/1": bif_beam_js_kernel_inspect_inspect_1,
        "inspect/2": bif_beam_js_kernel_inspect_inspect_2
      });
    }
  };
}

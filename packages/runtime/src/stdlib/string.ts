import {
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_TRUE,
  BeamBinary,
  BeamTerm,
  NIL,
  atom,
  binary,
  binaryFromString,
  binaryToString,
  existingAtom,
  float,
  isAtom,
  isBinary,
  isCons,
  isInteger,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  normalizeInt,
  toNumber,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { bif_Elixir_Regex_replace_4, bif_Elixir_Regex_split_3 } from "./regex.js";

const graphemeSegmenter = /*#__PURE__*/ new Intl.Segmenter("und", { granularity: "grapheme" });
const utf8Fatal = /*#__PURE__*/ new TextDecoder("utf-8", { fatal: true });

function isAsciiBytes(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) return false;
  }
  return true;
}

function getGraphemes(str: string): string[] {
  const out: string[] = [];
  for (const seg of graphemeSegmenter.segment(str)) {
    out.push(seg.segment);
  }
  return out;
}

function isRegexStruct(t: BeamTerm): boolean {
  if (!isMap(t)) return false;
  const st = mapGet(t, atom("__struct__"));
  return !!(st && isAtom(st) && st.name === "Elixir.Regex");
}

function extractPatterns(pat: BeamTerm): string[] {
  if (isBinary(pat)) return [binaryToString(pat)];
  if (isCons(pat) || isNil(pat)) {
    return listToArray(pat).map((p) => {
      if (!isBinary(p)) throw new BeamError(atom("badarg"));
      return binaryToString(p);
    });
  }
  throw new BeamError(atom("badarg"));
}

function parseKwOpts(optsTerm?: BeamTerm): Map<string, BeamTerm> {
  const out = new Map<string, BeamTerm>();
  if (!optsTerm || isNil(optsTerm)) return out;
  for (const item of listToArray(optsTerm)) {
    if (isTuple(item) && item.elements.length === 2 && isAtom(item.elements[0])) {
      out.set(item.elements[0].name, item.elements[1]);
    }
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---- Elixir `String` exports ----

export const bif_Elixir_String_length_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  if (isAsciiBytes(s.bytes)) return s.bytes.length;
  let count = 0;
  for (const _seg of graphemeSegmenter.segment(binaryToString(s))) count++;
  return count;
};

export const bif_Elixir_String_graphemes_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return list(...getGraphemes(binaryToString(s)).map(binaryFromString));
};

export const bif_Elixir_String_codepoints_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return list(...Array.from(binaryToString(s), binaryFromString));
};

export const bif_Elixir_String_next_grapheme_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  if (s.bytes.length === 0) return ATOM_NIL;
  const str = binaryToString(s);
  const iter = graphemeSegmenter.segment(str)[Symbol.iterator]();
  const first = iter.next();
  if (first.done) return ATOM_NIL;
  const g = first.value.segment;
  return tuple(binaryFromString(g), binaryFromString(str.slice(g.length)));
};

export const bif_Elixir_String_first_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  if (s.bytes.length === 0) return ATOM_NIL;
  const iter = graphemeSegmenter.segment(binaryToString(s))[Symbol.iterator]();
  const first = iter.next();
  return first.done ? ATOM_NIL : binaryFromString(first.value.segment);
};

export const bif_Elixir_String_last_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  if (s.bytes.length === 0) return ATOM_NIL;
  const gs = getGraphemes(binaryToString(s));
  return gs.length === 0 ? ATOM_NIL : binaryFromString(gs[gs.length - 1]);
};

export const bif_Elixir_String_at_2: BeamFn = (_vm, _p, [s, posTerm]) => {
  if (!isBinary(s) || !isInteger(posTerm)) throw new BeamError(atom("badarg"));
  const gs = getGraphemes(binaryToString(s));
  let idx = toNumber(posTerm);
  if (idx < 0) idx += gs.length;
  return idx >= 0 && idx < gs.length ? binaryFromString(gs[idx]) : ATOM_NIL;
};

export const bif_Elixir_String_slice_2: BeamFn = (_vm, _p, [s, range]) => {
  if (!isBinary(s) || !isMap(range)) throw new BeamError(atom("badarg"));
  const st = mapGet(range, atom("__struct__"));
  if (!st || !isAtom(st) || st.name !== "Elixir.Range") throw new BeamError(atom("badarg"));
  const gs = getGraphemes(binaryToString(s));
  const len = gs.length;
  let first = toNumber(mapGet(range, atom("first")) as number);
  let last = toNumber(mapGet(range, atom("last")) as number);
  const stepTerm = mapGet(range, atom("step"));
  const step = stepTerm !== undefined && isInteger(stepTerm) ? toNumber(stepTerm) : first <= last ? 1 : -1;
  if (first < 0) first = Math.max(0, len + first);
  if (last < 0) last = len + last;
  if (step <= 0 || first >= len || last < first) return binaryFromString("");
  const end = Math.min(len - 1, last);
  let out = "";
  for (let i = first; i <= end; i += step) out += gs[i];
  return binaryFromString(out);
};

export const bif_Elixir_String_slice_3: BeamFn = (_vm, _p, [s, startTerm, lenTerm]) => {
  if (!isBinary(s) || !isInteger(startTerm) || !isInteger(lenTerm)) throw new BeamError(atom("badarg"));
  const len = toNumber(lenTerm);
  if (len <= 0) return binaryFromString("");
  const gs = getGraphemes(binaryToString(s));
  let start = toNumber(startTerm);
  if (start < 0) start += gs.length;
  if (start < 0 || start >= gs.length) return binaryFromString("");
  return binaryFromString(gs.slice(start, start + len).join(""));
};

export const bif_Elixir_String_split_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const trimmed = binaryToString(s).trim();
  if (trimmed.length === 0) return NIL;
  return list(...trimmed.split(/\s+/).map(binaryFromString));
};

export const bif_Elixir_String_split_2: BeamFn = (vm, p, [s, pat]) =>
  bif_Elixir_String_split_3(vm, p, [s, pat, NIL]);

export const bif_Elixir_String_split_3: BeamFn = (vm, p, [s, pat, optsTerm]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  if (isRegexStruct(pat)) {
    return bif_Elixir_Regex_split_3(vm, p, [pat, s, optsTerm]);
  }
  const opts = parseKwOpts(optsTerm);
  const partsTerm = opts.get("parts");
  const maxParts = partsTerm && isInteger(partsTerm) ? toNumber(partsTerm) : Infinity;
  const trim = opts.get("trim") === ATOM_TRUE;
  const str = binaryToString(s);
  const pats = extractPatterns(pat).filter((x) => x.length > 0);

  let rawParts: string[];
  if (pats.length === 0) {
    rawParts = ["", ...getGraphemes(str), ""];
  } else {
    const re = new RegExp(pats.map(escapeRegExp).join("|"), "g");
    rawParts = [];
    let last = 0;
    let count = 1;
    let m: RegExpExecArray | null;
    while (count < maxParts && (m = re.exec(str)) !== null) {
      rawParts.push(str.slice(last, m.index));
      last = m.index + m[0].length;
      count++;
    }
    rawParts.push(str.slice(last));
  }
  if (trim) rawParts = rawParts.filter((x) => x.length > 0);
  return list(...rawParts.map(binaryFromString));
};

export const bif_Elixir_String_split_at_2: BeamFn = (_vm, _p, [s, posTerm]) => {
  if (!isBinary(s) || !isInteger(posTerm)) throw new BeamError(atom("badarg"));
  const gs = getGraphemes(binaryToString(s));
  let pos = toNumber(posTerm);
  if (pos < 0) pos = Math.max(0, gs.length + pos);
  if (pos > gs.length) pos = gs.length;
  return tuple(binaryFromString(gs.slice(0, pos).join("")), binaryFromString(gs.slice(pos).join("")));
};

export const bif_Elixir_String_replace_3: BeamFn = (vm, p, [s, pat, rep]) =>
  bif_Elixir_String_replace_4(vm, p, [s, pat, rep, NIL]);

export const bif_Elixir_String_replace_4: BeamFn = (vm, p, [s, pat, rep, optsTerm]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  if (isRegexStruct(pat)) {
    return bif_Elixir_Regex_replace_4(vm, p, [pat, s, rep, optsTerm]);
  }
  if (!isBinary(rep)) throw new BeamError(atom("badarg"));
  const opts = parseKwOpts(optsTerm);
  const globalOpt = opts.get("global");
  const isGlobal = !(globalOpt && globalOpt === ATOM_FALSE);
  const str = binaryToString(s);
  const repStr = binaryToString(rep);
  const pats = extractPatterns(pat);
  if (pats.length === 1 && pats[0] === "") {
    if (!isGlobal) return binaryFromString(repStr + str);
    return binaryFromString(repStr + getGraphemes(str).join(repStr) + repStr);
  }
  const re = new RegExp(pats.map(escapeRegExp).join("|"), isGlobal ? "g" : "");
  return binaryFromString(str.replace(re, () => repStr));
};

export const bif_Elixir_String_replace_prefix_3: BeamFn = (_vm, _p, [s, match, rep]) => {
  if (!isBinary(s) || !isBinary(match) || !isBinary(rep)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  const m = binaryToString(match);
  if (!str.startsWith(m)) return s;
  return binaryFromString(binaryToString(rep) + str.slice(m.length));
};

export const bif_Elixir_String_replace_suffix_3: BeamFn = (_vm, _p, [s, match, rep]) => {
  if (!isBinary(s) || !isBinary(match) || !isBinary(rep)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  const m = binaryToString(match);
  if (!str.endsWith(m)) return s;
  return binaryFromString(str.slice(0, str.length - m.length) + binaryToString(rep));
};

export const bif_Elixir_String_trim_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).trim());
};

export const bif_Elixir_String_trim_2: BeamFn = (_vm, _p, [s, toTrim]) => {
  if (!isBinary(s) || !isBinary(toTrim)) throw new BeamError(atom("badarg"));
  const chars = new Set(getGraphemes(binaryToString(toTrim)));
  const gs = getGraphemes(binaryToString(s));
  let start = 0;
  let end = gs.length;
  while (start < end && chars.has(gs[start])) start++;
  while (end > start && chars.has(gs[end - 1])) end--;
  return binaryFromString(gs.slice(start, end).join(""));
};

export const bif_Elixir_String_trim_leading_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).trimStart());
};

export const bif_Elixir_String_trim_leading_2: BeamFn = (_vm, _p, [s, toTrim]) => {
  if (!isBinary(s) || !isBinary(toTrim)) throw new BeamError(atom("badarg"));
  const sub = binaryToString(toTrim);
  if (sub.length === 0) return s;
  let str = binaryToString(s);
  while (str.startsWith(sub)) str = str.slice(sub.length);
  return binaryFromString(str);
};

export const bif_Elixir_String_trim_trailing_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).trimEnd());
};

export const bif_Elixir_String_trim_trailing_2: BeamFn = (_vm, _p, [s, toTrim]) => {
  if (!isBinary(s) || !isBinary(toTrim)) throw new BeamError(atom("badarg"));
  const sub = binaryToString(toTrim);
  if (sub.length === 0) return s;
  let str = binaryToString(s);
  while (str.endsWith(sub)) str = str.slice(0, str.length - sub.length);
  return binaryFromString(str);
};

export const bif_Elixir_String_pad_leading_2: BeamFn = (vm, p, [s, count]) =>
  bif_Elixir_String_pad_leading_3(vm, p, [s, count, binaryFromString(" ")]);

export const bif_Elixir_String_pad_leading_3: BeamFn = (_vm, _p, [s, countTerm, padder]) => {
  if (!isBinary(s) || !isInteger(countTerm)) throw new BeamError(atom("badarg"));
  const count = toNumber(countTerm);
  const str = binaryToString(s);
  const gs = getGraphemes(str);
  if (gs.length >= count) return s;
  const pad = isBinary(padder) ? binaryToString(padder) : listToArray(padder).map((x) => binaryToString(x as BeamBinary)).join("");
  const padGs = getGraphemes(pad);
  if (padGs.length === 0) return s;
  const needed = count - gs.length;
  let prefix = "";
  for (let i = 0; i < needed; i++) prefix += padGs[i % padGs.length];
  return binaryFromString(prefix + str);
};

export const bif_Elixir_String_pad_trailing_2: BeamFn = (vm, p, [s, count]) =>
  bif_Elixir_String_pad_trailing_3(vm, p, [s, count, binaryFromString(" ")]);

export const bif_Elixir_String_pad_trailing_3: BeamFn = (_vm, _p, [s, countTerm, padder]) => {
  if (!isBinary(s) || !isInteger(countTerm)) throw new BeamError(atom("badarg"));
  const count = toNumber(countTerm);
  const str = binaryToString(s);
  const gs = getGraphemes(str);
  if (gs.length >= count) return s;
  const pad = isBinary(padder) ? binaryToString(padder) : listToArray(padder).map((x) => binaryToString(x as BeamBinary)).join("");
  const padGs = getGraphemes(pad);
  if (padGs.length === 0) return s;
  const needed = count - gs.length;
  let suffix = "";
  for (let i = 0; i < needed; i++) suffix += padGs[i % padGs.length];
  return binaryFromString(str + suffix);
};

export const bif_Elixir_String_upcase_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).toUpperCase());
};

export const bif_Elixir_String_upcase_2: BeamFn = (_vm, _p, [s, mode]) => {
  if (!isBinary(s) || !isAtom(mode)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  if (mode.name === "ascii") {
    return binaryFromString(str.replace(/[a-z]/g, (c) => c.toUpperCase()));
  }
  if (mode.name === "turkic") {
    return binaryFromString(str.toLocaleUpperCase("tr"));
  }
  return binaryFromString(str.toUpperCase());
};

export const bif_Elixir_String_downcase_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).toLowerCase());
};

export const bif_Elixir_String_downcase_2: BeamFn = (_vm, _p, [s, mode]) => {
  if (!isBinary(s) || !isAtom(mode)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  if (mode.name === "ascii") {
    return binaryFromString(str.replace(/[A-Z]/g, (c) => c.toLowerCase()));
  }
  if (mode.name === "turkic") {
    return binaryFromString(str.toLocaleLowerCase("tr"));
  }
  return binaryFromString(str.toLowerCase());
};

export const bif_Elixir_String_capitalize_1: BeamFn = (vm, p, [s]) =>
  bif_Elixir_String_capitalize_2(vm, p, [s, atom("default")]);

export const bif_Elixir_String_capitalize_2: BeamFn = (_vm, _p, [s, mode]) => {
  if (!isBinary(s) || !isAtom(mode)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  if (str.length === 0) return s;
  const gs = getGraphemes(str);
  const first = mode.name === "ascii" ? gs[0].replace(/^[a-z]/, (c) => c.toUpperCase()) : gs[0].toUpperCase();
  const rest = gs.slice(1).join("");
  const lowered = mode.name === "ascii" ? rest.replace(/[A-Z]/g, (c) => c.toLowerCase()) : rest.toLowerCase();
  return binaryFromString(first + lowered);
};

export const bif_Elixir_String_reverse_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return binaryFromString(getGraphemes(binaryToString(s)).toReversed().join(""));
};

export const bif_Elixir_String_contains_q_2: BeamFn = (_vm, _p, [s, pat]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  const pats = extractPatterns(pat);
  return pats.some((p) => str.includes(p)) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_Elixir_String_starts_with_q_2: BeamFn = (_vm, _p, [s, pat]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  const pats = extractPatterns(pat);
  return pats.some((p) => str.startsWith(p)) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_Elixir_String_ends_with_q_2: BeamFn = (_vm, _p, [s, pat]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  const pats = extractPatterns(pat);
  return pats.some((p) => str.endsWith(p)) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_Elixir_String_duplicate_2: BeamFn = (_vm, _p, [s, nTerm]) => {
  if (!isBinary(s) || !isInteger(nTerm)) throw new BeamError(atom("badarg"));
  const n = toNumber(nTerm);
  if (n < 0) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).repeat(n));
};

export const bif_Elixir_String_valid_q_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  try {
    utf8Fatal.decode(s.bytes);
    return ATOM_TRUE;
  } catch {
    return ATOM_FALSE;
  }
};

export const bif_Elixir_String_printable_q_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  let str: string;
  try {
    str = utf8Fatal.decode(s.bytes);
  } catch {
    return ATOM_FALSE;
  }
  for (const ch of str) {
    const cp = ch.codePointAt(0)!;
    if ((cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13) || cp === 0x7f) return ATOM_FALSE;
  }
  return ATOM_TRUE;
};

export const bif_Elixir_String_normalize_2: BeamFn = (_vm, _p, [s, form]) => {
  if (!isBinary(s) || !isAtom(form)) throw new BeamError(atom("badarg"));
  const map: Record<string, "NFC" | "NFD" | "NFKC" | "NFKD"> = {
    nfc: "NFC",
    nfd: "NFD",
    nfkc: "NFKC",
    nfkd: "NFKD"
  };
  const nf = map[form.name];
  if (!nf) throw new BeamError(atom("badarg"));
  return binaryFromString(binaryToString(s).normalize(nf));
};

export const bif_Elixir_String_jaro_distance_2: BeamFn = (_vm, _p, [aTerm, bTerm]) => {
  if (!isBinary(aTerm) || !isBinary(bTerm)) throw new BeamError(atom("badarg"));
  const a = getGraphemes(binaryToString(aTerm));
  const b = getGraphemes(binaryToString(bTerm));
  if (a.length === 0 && b.length === 0) return float(1.0);
  if (a.length === 0 || b.length === 0) return float(0.0);
  const matchDist = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatched = new Uint8Array(a.length);
  const bMatched = new Uint8Array(b.length);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatched[j] || a[i] !== b[j]) continue;
      aMatched[i] = 1;
      bMatched[j] = 1;
      matches++;
      break;
    }
  }
  if (matches === 0) return float(0.0);
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatched[i]) continue;
    while (!bMatched[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const score = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  return float(score);
};

export const bif_Elixir_String_to_integer_1: BeamFn = (vm, p, [s]) =>
  bif_Elixir_String_to_integer_2(vm, p, [s, 10]);

export const bif_Elixir_String_to_integer_2: BeamFn = (_vm, _p, [s, baseTerm]) => {
  if (!isBinary(s) || !isInteger(baseTerm)) throw new BeamError(atom("badarg"));
  const base = toNumber(baseTerm);
  if (base < 2 || base > 36) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  if (str.length === 0) throw new BeamError(atom("badarg"));
  let sign = 1n;
  let i = 0;
  if (str[0] === "-") { sign = -1n; i = 1; }
  else if (str[0] === "+") i = 1;
  if (i >= str.length) throw new BeamError(atom("badarg"));
  const b = BigInt(base);
  let acc = 0n;
  for (; i < str.length; i++) {
    const c = str.charCodeAt(i);
    const d = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 90 ? c - 55 : c >= 97 && c <= 122 ? c - 87 : -1;
    if (d < 0 || d >= base) throw new BeamError(atom("badarg"));
    acc = acc * b + BigInt(d);
  }
  return normalizeInt(sign * acc);
};

const FLOAT_STR_RE = /^[+-]?\d+\.\d+(?:[eE][+-]?\d+)?$/;

export const bif_Elixir_String_to_float_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const str = binaryToString(s);
  if (!FLOAT_STR_RE.test(str)) throw new BeamError(atom("badarg"));
  const n = Number(str);
  if (!Number.isFinite(n)) throw new BeamError(atom("badarg"));
  return float(n);
};

export const bif_Elixir_String_to_atom_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return atom(binaryToString(s));
};

export const bif_Elixir_String_to_existing_atom_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const found = existingAtom(binaryToString(s));
  if (!found) throw new BeamError(atom("badarg"));
  return found;
};

export const bif_Elixir_String_to_charlist_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  return list(...Array.from(binaryToString(s), (c) => c.codePointAt(0)!));
};

// ---- Erlang `:string` & `:unicode` exports ----

function chardataToStr(data: BeamTerm): string {
  if (isBinary(data)) return binaryToString(data);
  if (isNil(data)) return "";
  if (isInteger(data)) {
    const cp = toNumber(data);
    if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw new BeamError(atom("badarg"));
    return String.fromCodePoint(cp);
  }
  if (isCons(data)) {
    const parts: string[] = [];
    const walk = (t: BeamTerm) => {
      if (isNil(t)) return;
      if (isBinary(t)) { parts.push(binaryToString(t)); return; }
      if (isInteger(t)) {
        const cp = toNumber(t);
        if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw new BeamError(atom("badarg"));
        parts.push(String.fromCodePoint(cp));
        return;
      }
      if (isCons(t)) { walk(t.head); walk(t.tail); return; }
      throw new BeamError(atom("badarg"));
    };
    walk(data);
    return parts.join("");
  }
  throw new BeamError(atom("badarg"));
}

export const bif_string_trim_1: BeamFn = (_vm, _p, [s]) => binaryFromString(chardataToStr(s).trim());

export const bif_string_trim_2: BeamFn = (_vm, _p, [s, dir]) => {
  if (!isAtom(dir)) throw new BeamError(atom("badarg"));
  const str = chardataToStr(s);
  if (dir.name === "leading") return binaryFromString(str.trimStart());
  if (dir.name === "trailing") return binaryFromString(str.trimEnd());
  return binaryFromString(str.trim());
};

export const bif_string_trim_3: BeamFn = (_vm, _p, [s, dir, chars]) => {
  if (!isAtom(dir)) throw new BeamError(atom("badarg"));
  const set = new Set(getGraphemes(chardataToStr(chars)));
  const gs = getGraphemes(chardataToStr(s));
  let start = 0;
  let end = gs.length;
  if (dir.name === "leading" || dir.name === "both") {
    while (start < end && set.has(gs[start])) start++;
  }
  if (dir.name === "trailing" || dir.name === "both") {
    while (end > start && set.has(gs[end - 1])) end--;
  }
  return binaryFromString(gs.slice(start, end).join(""));
};

export const bif_string_lowercase_1: BeamFn = (_vm, _p, [s]) =>
  binaryFromString(chardataToStr(s).toLowerCase());

export const bif_string_uppercase_1: BeamFn = (_vm, _p, [s]) =>
  binaryFromString(chardataToStr(s).toUpperCase());

export const bif_string_titlecase_1: BeamFn = (_vm, _p, [s]) => {
  const str = chardataToStr(s);
  if (str.length === 0) return binaryFromString("");
  const gs = getGraphemes(str);
  return binaryFromString(gs[0].toUpperCase() + gs.slice(1).join(""));
};

export const bif_string_casefold_1: BeamFn = (_vm, _p, [s]) =>
  binaryFromString(chardataToStr(s).toLowerCase());

export const bif_string_length_1: BeamFn = (_vm, _p, [s]) => {
  const str = chardataToStr(s);
  let n = 0;
  for (const _seg of graphemeSegmenter.segment(str)) n++;
  return n;
};

export const bif_string_slice_2: BeamFn = (_vm, _p, [s, startTerm]) => {
  if (!isInteger(startTerm)) throw new BeamError(atom("badarg"));
  const gs = getGraphemes(chardataToStr(s));
  return binaryFromString(gs.slice(Math.max(0, toNumber(startTerm))).join(""));
};

export const bif_string_slice_3: BeamFn = (_vm, _p, [s, startTerm, lenTerm]) => {
  if (!isInteger(startTerm)) throw new BeamError(atom("badarg"));
  const gs = getGraphemes(chardataToStr(s));
  const start = Math.max(0, toNumber(startTerm));
  if (isAtom(lenTerm) && lenTerm.name === "infinity") {
    return binaryFromString(gs.slice(start).join(""));
  }
  if (!isInteger(lenTerm)) throw new BeamError(atom("badarg"));
  return binaryFromString(gs.slice(start, start + Math.max(0, toNumber(lenTerm))).join(""));
};

export const bif_string_split_2: BeamFn = (vm, p, [s, pat]) =>
  bif_string_split_3(vm, p, [s, pat, atom("leading")]);

export const bif_string_split_3: BeamFn = (_vm, _p, [s, pat, where]) => {
  if (!isAtom(where)) throw new BeamError(atom("badarg"));
  const str = chardataToStr(s);
  const pStr = chardataToStr(pat);
  if (where.name === "all") return list(...str.split(pStr).map(binaryFromString));
  if (where.name === "trailing") {
    const idx = str.lastIndexOf(pStr);
    if (idx < 0) return list(binaryFromString(str));
    return list(binaryFromString(str.slice(0, idx)), binaryFromString(str.slice(idx + pStr.length)));
  }
  const idx = str.indexOf(pStr);
  if (idx < 0) return list(binaryFromString(str));
  return list(binaryFromString(str.slice(0, idx)), binaryFromString(str.slice(idx + pStr.length)));
};

export const bif_string_replace_3: BeamFn = (vm, p, [s, pat, rep]) =>
  bif_string_replace_4(vm, p, [s, pat, rep, atom("leading")]);

export const bif_string_replace_4: BeamFn = (_vm, _p, [s, pat, rep, where]) => {
  if (!isAtom(where)) throw new BeamError(atom("badarg"));
  const str = chardataToStr(s);
  const pStr = chardataToStr(pat);
  const rStr = chardataToStr(rep);
  if (where.name === "all") return binaryFromString(str.split(pStr).join(rStr));
  if (where.name === "trailing") {
    const idx = str.lastIndexOf(pStr);
    if (idx < 0) return binaryFromString(str);
    return binaryFromString(str.slice(0, idx) + rStr + str.slice(idx + pStr.length));
  }
  const idx = str.indexOf(pStr);
  if (idx < 0) return binaryFromString(str);
  return binaryFromString(str.slice(0, idx) + rStr + str.slice(idx + pStr.length));
};

export const bif_string_find_2: BeamFn = (vm, p, [s, pat]) =>
  bif_string_find_3(vm, p, [s, pat, atom("leading")]);

export const bif_string_find_3: BeamFn = (_vm, _p, [s, pat, dir]) => {
  if (!isAtom(dir)) throw new BeamError(atom("badarg"));
  const str = chardataToStr(s);
  const pStr = chardataToStr(pat);
  const idx = dir.name === "trailing" ? str.lastIndexOf(pStr) : str.indexOf(pStr);
  if (idx < 0) return atom("nomatch");
  return binaryFromString(str.slice(idx));
};

export const bif_string_is_empty_1: BeamFn = (_vm, _p, [s]) =>
  chardataToStr(s).length === 0 ? ATOM_TRUE : ATOM_FALSE;

export const bif_string_equal_2: BeamFn = (_vm, _p, [a, b]) =>
  chardataToStr(a) === chardataToStr(b) ? ATOM_TRUE : ATOM_FALSE;

export const bif_string_equal_3: BeamFn = (_vm, _p, [a, b, ignoreCase]) => {
  const sa = chardataToStr(a);
  const sb = chardataToStr(b);
  return (ignoreCase === ATOM_TRUE ? sa.toLowerCase() === sb.toLowerCase() : sa === sb)
    ? ATOM_TRUE
    : ATOM_FALSE;
};

export const bif_string_next_grapheme_1: BeamFn = (_vm, _p, [s]) => {
  const str = chardataToStr(s);
  if (str.length === 0) return NIL;
  const iter = graphemeSegmenter.segment(str)[Symbol.iterator]();
  const first = iter.next();
  if (first.done) return NIL;
  const g = first.value.segment;
  const cps = Array.from(g, (c) => c.codePointAt(0)!);
  const head = cps.length === 1 ? cps[0] : list(...cps);
  return { tag: "cons", head, tail: binaryFromString(str.slice(g.length)) };
};

export const bif_unicode_characters_to_binary_1: BeamFn = (_vm, _p, [data]) =>
  binaryFromString(chardataToStr(data));

export const bif_unicode_characters_to_binary_2: BeamFn = (vm, p, [data, _inEnc]) =>
  bif_unicode_characters_to_binary_1(vm, p, [data]);

export const bif_unicode_characters_to_binary_3: BeamFn = (_vm, _p, [data, _inEnc, outEnc]) => {
  const str = chardataToStr(data);
  if (isAtom(outEnc) && outEnc.name === "latin1") {
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code > 255) throw new BeamError(atom("badarg"));
      arr[i] = code;
    }
    return binary(arr);
  }
  return binaryFromString(str);
};

export const bif_unicode_characters_to_list_1: BeamFn = (_vm, _p, [data]) => {
  const str = chardataToStr(data);
  return list(...Array.from(str, (c) => c.codePointAt(0)!));
};

export const bif_unicode_characters_to_list_2: BeamFn = (vm, p, [data, _inEnc]) =>
  bif_unicode_characters_to_list_1(vm, p, [data]);

export function createStdlibStringExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-string",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.String", {
        "length/1": bif_Elixir_String_length_1,
        "graphemes/1": bif_Elixir_String_graphemes_1,
        "codepoints/1": bif_Elixir_String_codepoints_1,
        "next_grapheme/1": bif_Elixir_String_next_grapheme_1,
        "first/1": bif_Elixir_String_first_1,
        "last/1": bif_Elixir_String_last_1,
        "at/2": bif_Elixir_String_at_2,
        "slice/2": bif_Elixir_String_slice_2,
        "slice/3": bif_Elixir_String_slice_3,
        "split/1": bif_Elixir_String_split_1,
        "split/2": bif_Elixir_String_split_2,
        "split/3": bif_Elixir_String_split_3,
        "split_at/2": bif_Elixir_String_split_at_2,
        "replace/3": bif_Elixir_String_replace_3,
        "replace/4": bif_Elixir_String_replace_4,
        "replace_prefix/3": bif_Elixir_String_replace_prefix_3,
        "replace_suffix/3": bif_Elixir_String_replace_suffix_3,
        "trim/1": bif_Elixir_String_trim_1,
        "trim/2": bif_Elixir_String_trim_2,
        "trim_leading/1": bif_Elixir_String_trim_leading_1,
        "trim_leading/2": bif_Elixir_String_trim_leading_2,
        "trim_trailing/1": bif_Elixir_String_trim_trailing_1,
        "trim_trailing/2": bif_Elixir_String_trim_trailing_2,
        "pad_leading/2": bif_Elixir_String_pad_leading_2,
        "pad_leading/3": bif_Elixir_String_pad_leading_3,
        "pad_trailing/2": bif_Elixir_String_pad_trailing_2,
        "pad_trailing/3": bif_Elixir_String_pad_trailing_3,
        "upcase/1": bif_Elixir_String_upcase_1,
        "upcase/2": bif_Elixir_String_upcase_2,
        "downcase/1": bif_Elixir_String_downcase_1,
        "downcase/2": bif_Elixir_String_downcase_2,
        "capitalize/1": bif_Elixir_String_capitalize_1,
        "capitalize/2": bif_Elixir_String_capitalize_2,
        "reverse/1": bif_Elixir_String_reverse_1,
        "contains?/2": bif_Elixir_String_contains_q_2,
        "starts_with?/2": bif_Elixir_String_starts_with_q_2,
        "ends_with?/2": bif_Elixir_String_ends_with_q_2,
        "duplicate/2": bif_Elixir_String_duplicate_2,
        "valid?/1": bif_Elixir_String_valid_q_1,
        "printable?/1": bif_Elixir_String_printable_q_1,
        "normalize/2": bif_Elixir_String_normalize_2,
        "jaro_distance/2": bif_Elixir_String_jaro_distance_2,
        "to_integer/1": bif_Elixir_String_to_integer_1,
        "to_integer/2": bif_Elixir_String_to_integer_2,
        "to_float/1": bif_Elixir_String_to_float_1,
        "to_atom/1": bif_Elixir_String_to_atom_1,
        "to_existing_atom/1": bif_Elixir_String_to_existing_atom_1,
        "to_charlist/1": bif_Elixir_String_to_charlist_1
      });
      vm.registerBifs("string", {
        "trim/1": bif_string_trim_1,
        "trim/2": bif_string_trim_2,
        "trim/3": bif_string_trim_3,
        "lowercase/1": bif_string_lowercase_1,
        "uppercase/1": bif_string_uppercase_1,
        "titlecase/1": bif_string_titlecase_1,
        "casefold/1": bif_string_casefold_1,
        "length/1": bif_string_length_1,
        "slice/2": bif_string_slice_2,
        "slice/3": bif_string_slice_3,
        "split/2": bif_string_split_2,
        "split/3": bif_string_split_3,
        "replace/3": bif_string_replace_3,
        "replace/4": bif_string_replace_4,
        "find/2": bif_string_find_2,
        "find/3": bif_string_find_3,
        "is_empty/1": bif_string_is_empty_1,
        "equal/2": bif_string_equal_2,
        "equal/3": bif_string_equal_3,
        "next_grapheme/1": bif_string_next_grapheme_1
      });
      vm.registerBifs("unicode", {
        "characters_to_binary/1": bif_unicode_characters_to_binary_1,
        "characters_to_binary/2": bif_unicode_characters_to_binary_2,
        "characters_to_binary/3": bif_unicode_characters_to_binary_3,
        "characters_to_list/1": bif_unicode_characters_to_list_1,
        "characters_to_list/2": bif_unicode_characters_to_list_2
      });
    }
  };
}

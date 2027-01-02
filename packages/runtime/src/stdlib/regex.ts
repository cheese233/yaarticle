import {
  ATOM_ERROR,
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_OK,
  ATOM_TRUE,
  BeamMap,
  BeamTerm,
  NIL,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  isAtom,
  isBinary,
  isCons,
  isFun,
  isInteger,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { getCachedRegExp, translatePcreToJs } from "../kernel/regex.js";

// Secondary WeakMap cache for flag-augmented variants ("g", "d", "gd") per Regex struct
const regexVariantCache = /*#__PURE__*/ new WeakMap<BeamMap, Map<string, RegExp>>();

function getVariantRegExp(regexMap: BeamMap, extraFlags: string): RegExp {
  if (extraFlags === "") {
    const base = getCachedRegExp(regexMap);
    if (!base) throw new BeamError(atom("badarg"));
    return base;
  }
  let map = regexVariantCache.get(regexMap);
  if (!map) {
    map = new Map();
    regexVariantCache.set(regexMap, map);
  }
  let re = map.get(extraFlags);
  if (!re) {
    const src = mapGet(regexMap, atom("source"));
    const opts = mapGet(regexMap, atom("opts"));
    if (!src || !isBinary(src)) throw new BeamError(atom("badarg"));
    re = translatePcreToJs(
      binaryToString(src),
      opts && isBinary(opts) ? binaryToString(opts) : "",
      extraFlags
    );
    map.set(extraFlags, re);
  }
  re.lastIndex = 0;
  return re;
}

// Convert UTF-16 JS code-unit index to UTF-8 byte offset (exact OTP/Elixir byte indices)
function utf16ToUtf8ByteOffset(str: string, utf16Idx: number): number {
  let bytes = 0;
  for (let i = 0; i < utf16Idx; i++) {
    const cu = str.charCodeAt(i);
    if (cu < 0x80) {
      bytes += 1;
    } else if (cu < 0x800) {
      bytes += 2;
    } else if (cu >= 0xd800 && cu <= 0xdbff && i + 1 < utf16Idx) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

// Convert UTF-8 byte offset to UTF-16 JS code-unit index
function utf8ByteOffsetToUtf16(str: string, targetBytes: number): number {
  if (targetBytes <= 0) return 0;
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    if (bytes >= targetBytes) return i;
    const cu = str.charCodeAt(i);
    if (cu < 0x80) bytes += 1;
    else if (cu < 0x800) bytes += 2;
    else if (cu >= 0xd800 && cu <= 0xdbff && i + 1 < str.length) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return str.length;
}

function makeRegexStruct(source: string, opts: string): BeamMap {
  const compiled = translatePcreToJs(source, opts);
  const structMap = beamMap([
    [atom("__struct__"), atom("Elixir.Regex")],
    [atom("source"), binaryFromString(source)],
    [atom("opts"), binaryFromString(opts)],
    [atom("re_pattern"), ATOM_NIL],
    [atom("re_version"), ATOM_NIL]
  ]);
  const variants = new Map<string, RegExp>();
  variants.set("", compiled);
  regexVariantCache.set(structMap, variants);
  return structMap;
}

function parseOptsKeyword(optsTerm?: BeamTerm): Map<string, BeamTerm> {
  const out = new Map<string, BeamTerm>();
  if (!optsTerm || isNil(optsTerm)) return out;
  for (const item of listToArray(optsTerm)) {
    if (isTuple(item) && item.elements.length === 2 && isAtom(item.elements[0])) {
      out.set(item.elements[0].name, item.elements[1]);
    } else if (isAtom(item)) {
      out.set(item.name, ATOM_TRUE);
    }
  }
  return out;
}

function extractCaptures(
  str: string,
  m: RegExpExecArray,
  captureOpt: BeamTerm | undefined,
  returnMode: "binary" | "index"
): BeamTerm[] {
  const indices = m.indices;
  const formatGroup = (i: number): BeamTerm => {
    if (returnMode === "index") {
      const span = indices?.[i];
      if (!span) return tuple(-1, 0);
      const byteStart = utf16ToUtf8ByteOffset(str, span[0]);
      const byteEnd = utf16ToUtf8ByteOffset(str, span[1]);
      return tuple(byteStart, byteEnd - byteStart);
    }
    const val = m[i];
    return val === undefined ? binaryFromString("") : binaryFromString(val);
  };

  if (!captureOpt || (isAtom(captureOpt) && captureOpt.name === "all")) {
    return Array.from({ length: m.length }, (_, i) => formatGroup(i));
  }
  if (isAtom(captureOpt)) {
    if (captureOpt.name === "none") return [];
    if (captureOpt.name === "first") return [formatGroup(0)];
    if (captureOpt.name === "all_but_first") {
      return Array.from({ length: Math.max(0, m.length - 1) }, (_, i) => formatGroup(i + 1));
    }
    if (captureOpt.name === "all_names" && m.groups) {
      return Object.keys(m.groups)
        .toSorted()
        .map((name) => {
          if (returnMode === "index") {
            const span = indices?.groups?.[name];
            if (!span) return tuple(-1, 0);
            const s = utf16ToUtf8ByteOffset(str, span[0]);
            const e = utf16ToUtf8ByteOffset(str, span[1]);
            return tuple(s, e - s);
          }
          const v = m.groups![name];
          return v === undefined ? binaryFromString("") : binaryFromString(v);
        });
    }
  }
  if (isCons(captureOpt) || isNil(captureOpt)) {
    const names = listToArray(captureOpt);
    return names.map((n) => {
      if (isInteger(n)) return formatGroup(Number(n));
      const key = isAtom(n) ? n.name : isBinary(n) ? binaryToString(n) : "";
      if (returnMode === "index") {
        const span = indices?.groups?.[key];
        if (!span) return tuple(-1, 0);
        const s = utf16ToUtf8ByteOffset(str, span[0]);
        const e = utf16ToUtf8ByteOffset(str, span[1]);
        return tuple(s, e - s);
      }
      const v = m.groups?.[key];
      return v === undefined ? binaryFromString("") : binaryFromString(v);
    });
  }
  return Array.from({ length: m.length }, (_, i) => formatGroup(i));
}

function applyBackrefs(replacement: string, m: RegExpExecArray): string {
  return replacement.replace(/\\(\\|g\{(\d+)\}|(\d))/g, (_full, esc, gNum, digit) => {
    if (esc === "\\") return "\\";
    const idx = Number(gNum ?? digit);
    return m[idx] ?? "";
  });
}

// ---- Elixir `Regex` module ----

export const bif_Elixir_Regex_compile_1: BeamFn = (vm, proc, [source]) =>
  bif_Elixir_Regex_compile_2(vm, proc, [source, binaryFromString("")]);

export const bif_Elixir_Regex_compile_2: BeamFn = (_vm, _p, [sourceTerm, optsTerm]) => {
  if (!isBinary(sourceTerm)) throw new BeamError(atom("badarg"));
  const source = binaryToString(sourceTerm);
  const opts = isBinary(optsTerm) ? binaryToString(optsTerm) : "";
  try {
    return tuple(ATOM_OK, makeRegexStruct(source, opts));
  } catch (e: any) {
    return tuple(ATOM_ERROR, tuple(binaryFromString(String(e?.message ?? e)), 0));
  }
};

export const bif_Elixir_Regex_compile_bang_1: BeamFn = (vm, proc, [source]) =>
  bif_Elixir_Regex_compile_bang_2(vm, proc, [source, binaryFromString("")]);

export const bif_Elixir_Regex_compile_bang_2: BeamFn = (_vm, _p, [sourceTerm, optsTerm]) => {
  if (!isBinary(sourceTerm)) throw new BeamError(atom("badarg"));
  const source = binaryToString(sourceTerm);
  const opts = isBinary(optsTerm) ? binaryToString(optsTerm) : "";
  try {
    return makeRegexStruct(source, opts);
  } catch (e: any) {
    throw new BeamError(
      beamMap([
        [atom("__struct__"), atom("Elixir.Regex.CompileError")],
        [atom("__exception__"), ATOM_TRUE],
        [atom("message"), binaryFromString(String(e?.message ?? e))]
      ])
    );
  }
};

export const bif_Elixir_Regex_match_q_2: BeamFn = (_vm, _p, [regexTerm, strTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const re = getVariantRegExp(regexTerm, "");
  return re.test(binaryToString(strTerm)) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_Elixir_Regex_run_2: BeamFn = (vm, proc, [regexTerm, strTerm]) =>
  bif_Elixir_Regex_run_3(vm, proc, [regexTerm, strTerm, NIL]);

export const bif_Elixir_Regex_run_3: BeamFn = (_vm, _p, [regexTerm, strTerm, optsTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const opts = parseOptsKeyword(optsTerm);
  const retTerm = opts.get("return");
  const returnMode = retTerm && isAtom(retTerm) && retTerm.name === "index" ? "index" : "binary";
  const offsetTerm = opts.get("offset");
  const byteOffset = offsetTerm && isInteger(offsetTerm) ? Number(offsetTerm) : 0;
  const str = binaryToString(strTerm);
  const re = getVariantRegExp(regexTerm, returnMode === "index" ? (byteOffset > 0 ? "gd" : "d") : byteOffset > 0 ? "g" : "");
  if (byteOffset > 0) {
    re.lastIndex = utf8ByteOffsetToUtf16(str, byteOffset);
  }
  const m = re.exec(str);
  if (!m) return ATOM_NIL;
  return list(...extractCaptures(str, m, opts.get("capture"), returnMode));
};

export const bif_Elixir_Regex_scan_2: BeamFn = (vm, proc, [regexTerm, strTerm]) =>
  bif_Elixir_Regex_scan_3(vm, proc, [regexTerm, strTerm, NIL]);

export const bif_Elixir_Regex_scan_3: BeamFn = (_vm, _p, [regexTerm, strTerm, optsTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const opts = parseOptsKeyword(optsTerm);
  const retTerm = opts.get("return");
  const returnMode = retTerm && isAtom(retTerm) && retTerm.name === "index" ? "index" : "binary";
  const captureOpt = opts.get("capture");
  const str = binaryToString(strTerm);
  const re = getVariantRegExp(regexTerm, returnMode === "index" ? "gd" : "g");
  re.lastIndex = 0;
  const matches: BeamTerm[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(str)) !== null) {
    matches.push(list(...extractCaptures(str, m, captureOpt, returnMode)));
    if (m[0].length === 0) re.lastIndex++;
  }
  return list(...matches);
};

export const bif_Elixir_Regex_replace_3: BeamFn = (vm, proc, [regexTerm, strTerm, repTerm]) =>
  bif_Elixir_Regex_replace_4(vm, proc, [regexTerm, strTerm, repTerm, NIL]);

export const bif_Elixir_Regex_replace_4: BeamFn = (vm, proc, [regexTerm, strTerm, repTerm, optsTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const opts = parseOptsKeyword(optsTerm);
  const globalOpt = opts.get("global");
  const isGlobal = !(globalOpt && globalOpt === ATOM_FALSE);
  const str = binaryToString(strTerm);
  const re = getVariantRegExp(regexTerm, isGlobal ? "g" : "");
  re.lastIndex = 0;

  if (isBinary(repTerm)) {
    const rep = binaryToString(repTerm);
    if (!isGlobal) {
      const m = re.exec(str);
      if (!m) return strTerm;
      return binaryFromString(
        str.slice(0, m.index) + applyBackrefs(rep, m) + str.slice(m.index + m[0].length)
      );
    }
    let out = "";
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(str)) !== null) {
      out += str.slice(last, m.index) + applyBackrefs(rep, m);
      last = m.index + m[0].length;
      if (m[0].length === 0) {
        if (last < str.length) out += str[last++];
        re.lastIndex = last;
        if (last > str.length) break;
      }
    }
    out += str.slice(last);
    return binaryFromString(out);
  }

  if (isFun(repTerm)) {
    const matches: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(str)) !== null) {
      matches.push(m);
      if (!isGlobal) break;
      if (m[0].length === 0) re.lastIndex++;
    }
    if (matches.length === 0) return strTerm;

    const callFor = (match: RegExpExecArray) => {
      const args: BeamTerm[] = [];
      for (let k = 0; k < repTerm.arity; k++) {
        args.push(binaryFromString(match[k] ?? ""));
      }
      return vm.callFunMaybeAsync(proc, repTerm, args);
    };

    const reps: string[] = new Array(matches.length);
    for (let i = 0; i < matches.length; i++) {
      const r = callFor(matches[i]);
      if (r instanceof Promise) {
        return (async () => {
          const first = await r;
          reps[i] = isBinary(first) ? binaryToString(first) : "";
          for (let j = i + 1; j < matches.length; j++) {
            const nxt = callFor(matches[j]);
            const resolved = nxt instanceof Promise ? await nxt : nxt;
            reps[j] = isBinary(resolved) ? binaryToString(resolved) : "";
          }
          let out = "";
          let last = 0;
          for (let j = 0; j < matches.length; j++) {
            out += str.slice(last, matches[j].index) + reps[j];
            last = matches[j].index + matches[j][0].length;
          }
          out += str.slice(last);
          return binaryFromString(out);
        })();
      }
      reps[i] = isBinary(r) ? binaryToString(r) : "";
    }
    let out = "";
    let last = 0;
    for (let i = 0; i < matches.length; i++) {
      out += str.slice(last, matches[i].index) + reps[i];
      last = matches[i].index + matches[i][0].length;
    }
    out += str.slice(last);
    return binaryFromString(out);
  }

  throw new BeamError(atom("badarg"));
};

export const bif_Elixir_Regex_split_2: BeamFn = (vm, proc, [regexTerm, strTerm]) =>
  bif_Elixir_Regex_split_3(vm, proc, [regexTerm, strTerm, NIL]);

export const bif_Elixir_Regex_split_3: BeamFn = (_vm, _p, [regexTerm, strTerm, optsTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const opts = parseOptsKeyword(optsTerm);
  const partsTerm = opts.get("parts");
  const maxParts =
    partsTerm && isInteger(partsTerm) ? Number(partsTerm) : Infinity;
  const trim = opts.get("trim") === ATOM_TRUE;
  const includeCaptures = opts.get("include_captures") === ATOM_TRUE;

  const str = binaryToString(strTerm);
  const re = getVariantRegExp(regexTerm, "g");
  re.lastIndex = 0;

  const out: string[] = [];
  let last = 0;
  let partCount = 1;
  let m: RegExpExecArray | null;
  while (partCount < maxParts && (m = re.exec(str)) !== null) {
    out.push(str.slice(last, m.index));
    if (includeCaptures) out.push(m[0]);
    last = m.index + m[0].length;
    partCount++;
    if (m[0].length === 0) re.lastIndex++;
  }
  out.push(str.slice(last));
  const finalParts = trim ? out.filter((p) => p.length > 0) : out;
  return list(...finalParts.map(binaryFromString));
};

export const bif_Elixir_Regex_named_captures_2: BeamFn = (vm, proc, [regexTerm, strTerm]) =>
  bif_Elixir_Regex_named_captures_3(vm, proc, [regexTerm, strTerm, NIL]);

export const bif_Elixir_Regex_named_captures_3: BeamFn = (_vm, _p, [regexTerm, strTerm, optsTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const opts = parseOptsKeyword(optsTerm);
  const retTerm = opts.get("return");
  const returnMode = retTerm && isAtom(retTerm) && retTerm.name === "index" ? "index" : "binary";
  const str = binaryToString(strTerm);
  const re = getVariantRegExp(regexTerm, returnMode === "index" ? "d" : "");
  const m = re.exec(str);
  if (!m) return ATOM_NIL;
  const entries: [BeamTerm, BeamTerm][] = [];
  if (m.groups) {
    for (const [name, val] of Object.entries(m.groups)) {
      if (returnMode === "index") {
        const span = m.indices?.groups?.[name];
        if (!span) {
          entries.push([binaryFromString(name), tuple(-1, 0)]);
        } else {
          const s = utf16ToUtf8ByteOffset(str, span[0]);
          const e = utf16ToUtf8ByteOffset(str, span[1]);
          entries.push([binaryFromString(name), tuple(s, e - s)]);
        }
      } else {
        entries.push([
          binaryFromString(name),
          val === undefined ? binaryFromString("") : binaryFromString(val)
        ]);
      }
    }
  }
  return beamMap(entries);
};

export const bif_Elixir_Regex_source_1: BeamFn = (_vm, _p, [regexTerm]) => {
  if (!isMap(regexTerm)) throw new BeamError(atom("badarg"));
  return mapGet(regexTerm, atom("source")) ?? binaryFromString("");
};

export const bif_Elixir_Regex_opts_1: BeamFn = (_vm, _p, [regexTerm]) => {
  if (!isMap(regexTerm)) throw new BeamError(atom("badarg"));
  return mapGet(regexTerm, atom("opts")) ?? binaryFromString("");
};

export const bif_Elixir_Regex_escape_1: BeamFn = (_vm, _p, [strTerm]) => {
  if (!isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const escaped = binaryToString(strTerm).replace(/[\\^$.*+?()[\]{}|#-\s]/g, (ch) => {
    if (ch === "\n") return "\\n";
    if (ch === "\r") return "\\r";
    if (ch === "\t") return "\\t";
    return `\\${ch}`;
  });
  return binaryFromString(escaped);
};

// ---- Erlang `:re` module ----

function reOptsToFlags(optsTerm?: BeamTerm): string {
  if (!optsTerm || isNil(optsTerm)) return "";
  let flags = "";
  for (const o of listToArray(optsTerm)) {
    if (isAtom(o)) {
      if (o.name === "caseless") flags += "i";
      else if (o.name === "multiline") flags += "m";
      else if (o.name === "dotall") flags += "s";
      else if (o.name === "unicode" || o.name === "ucp") flags += "u";
      else if (o.name === "extended") flags += "x";
    }
  }
  return flags;
}

function resolveReStruct(reTerm: BeamTerm, optsTerm?: BeamTerm): BeamMap {
  if (isMap(reTerm)) return reTerm;
  if (isTuple(reTerm) && reTerm.elements.length === 2 && isAtom(reTerm.elements[0]) && reTerm.elements[0].name === "re_pattern") {
    return reTerm.elements[1] as BeamMap;
  }
  if (isBinary(reTerm)) {
    return makeRegexStruct(binaryToString(reTerm), reOptsToFlags(optsTerm));
  }
  throw new BeamError(atom("badarg"));
}

export const bif_re_compile_1: BeamFn = (vm, proc, [re]) =>
  bif_re_compile_2(vm, proc, [re, NIL]);

export const bif_re_compile_2: BeamFn = (_vm, _p, [reTerm, optsTerm]) => {
  if (!isBinary(reTerm)) throw new BeamError(atom("badarg"));
  try {
    const mp = makeRegexStruct(binaryToString(reTerm), reOptsToFlags(optsTerm));
    return tuple(ATOM_OK, tuple(atom("re_pattern"), mp));
  } catch (e: any) {
    return tuple(ATOM_ERROR, tuple(binaryFromString(String(e?.message ?? e)), 0));
  }
};

export const bif_re_run_2: BeamFn = (vm, proc, [subject, re]) =>
  bif_re_run_3(vm, proc, [subject, re, NIL]);

export const bif_re_run_3: BeamFn = (_vm, _p, [subjectTerm, reTerm, optsTerm]) => {
  if (!isBinary(subjectTerm)) throw new BeamError(atom("badarg"));
  const mp = resolveReStruct(reTerm, optsTerm);
  const str = binaryToString(subjectTerm);
  let returnMode: "index" | "binary" | "list" = "index";
  let captureSpec: BeamTerm = atom("all");
  let isGlobal = false;
  let offset = 0;

  if (optsTerm && !isNil(optsTerm)) {
    for (const o of listToArray(optsTerm)) {
      if (isAtom(o) && o.name === "global") isGlobal = true;
      else if (isTuple(o) && o.elements.length >= 2 && isAtom(o.elements[0])) {
        if (o.elements[0].name === "offset" && isInteger(o.elements[1])) {
          offset = Number(o.elements[1]);
        } else if (o.elements[0].name === "capture") {
          captureSpec = o.elements[1];
          if (o.elements.length >= 3 && isAtom(o.elements[2])) {
            const t = o.elements[2].name;
            if (t === "binary") returnMode = "binary";
            else if (t === "list") returnMode = "list";
            else returnMode = "index";
          }
        }
      }
    }
  }

  const extra = (isGlobal || offset > 0 ? "g" : "") + (returnMode === "index" ? "d" : "");
  const re = getVariantRegExp(mp, extra);
  re.lastIndex = offset > 0 ? utf8ByteOffsetToUtf16(str, offset) : 0;

  const formatCap = (m: RegExpExecArray): BeamTerm => {
    const caps = extractCaptures(str, m, captureSpec, returnMode === "index" ? "index" : "binary");
    if (returnMode === "list") {
      return list(
        ...caps.map((c) =>
          isBinary(c) ? list(...Array.from(binaryToString(c), (ch) => ch.codePointAt(0)!)) : c
        )
      );
    }
    return list(...caps);
  };

  if (isGlobal) {
    const all: BeamTerm[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(str)) !== null) {
      all.push(formatCap(m));
      if (m[0].length === 0) re.lastIndex++;
    }
    if (all.length === 0) return atom("nomatch");
    return tuple(atom("match"), list(...all));
  }

  const m = re.exec(str);
  if (!m) return atom("nomatch");
  if (isAtom(captureSpec) && captureSpec.name === "none") return atom("match");
  return tuple(atom("match"), formatCap(m));
};

export const bif_re_replace_3: BeamFn = (vm, proc, [subject, re, rep]) =>
  bif_re_replace_4(vm, proc, [subject, re, rep, NIL]);

export const bif_re_replace_4: BeamFn = (vm, proc, [subject, reTerm, rep, optsTerm]) => {
  const mp = resolveReStruct(reTerm, optsTerm);
  let isGlobal = false;
  if (optsTerm && !isNil(optsTerm)) {
    for (const o of listToArray(optsTerm)) {
      if (isAtom(o) && o.name === "global") isGlobal = true;
    }
  }
  const rxOpts = isGlobal ? NIL : list(tuple(atom("global"), ATOM_FALSE));
  return bif_Elixir_Regex_replace_4(vm, proc, [mp, subject, rep, rxOpts]);
};

export const bif_re_split_2: BeamFn = (vm, proc, [subject, re]) =>
  bif_re_split_3(vm, proc, [subject, re, NIL]);

export const bif_re_split_3: BeamFn = (vm, proc, [subject, reTerm, optsTerm]) => {
  const mp = resolveReStruct(reTerm, optsTerm);
  const rxOpts: BeamTerm[] = [];
  if (optsTerm && !isNil(optsTerm)) {
    for (const o of listToArray(optsTerm)) {
      if (isAtom(o) && o.name === "trim") rxOpts.push(tuple(atom("trim"), ATOM_TRUE));
      else if (isTuple(o) && o.elements.length === 2 && isAtom(o.elements[0]) && o.elements[0].name === "parts") {
        rxOpts.push(o);
      }
    }
  }
  return bif_Elixir_Regex_split_3(vm, proc, [mp, subject, list(...rxOpts)]);
};

export function createStdlibRegexExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-regex",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.Regex", {
        "compile/1": bif_Elixir_Regex_compile_1,
        "compile/2": bif_Elixir_Regex_compile_2,
        "compile!/1": bif_Elixir_Regex_compile_bang_1,
        "compile!/2": bif_Elixir_Regex_compile_bang_2,
        "match?/2": bif_Elixir_Regex_match_q_2,
        "run/2": bif_Elixir_Regex_run_2,
        "run/3": bif_Elixir_Regex_run_3,
        "scan/2": bif_Elixir_Regex_scan_2,
        "scan/3": bif_Elixir_Regex_scan_3,
        "replace/3": bif_Elixir_Regex_replace_3,
        "replace/4": bif_Elixir_Regex_replace_4,
        "split/2": bif_Elixir_Regex_split_2,
        "split/3": bif_Elixir_Regex_split_3,
        "named_captures/2": bif_Elixir_Regex_named_captures_2,
        "named_captures/3": bif_Elixir_Regex_named_captures_3,
        "source/1": bif_Elixir_Regex_source_1,
        "opts/1": bif_Elixir_Regex_opts_1,
        "escape/1": bif_Elixir_Regex_escape_1
      });
      vm.registerBifs("re", {
        "compile/1": bif_re_compile_1,
        "compile/2": bif_re_compile_2,
        "run/2": bif_re_run_2,
        "run/3": bif_re_run_3,
        "replace/3": bif_re_replace_3,
        "replace/4": bif_re_replace_4,
        "split/2": bif_re_split_2,
        "split/3": bif_re_split_3
      });
    }
  };
}

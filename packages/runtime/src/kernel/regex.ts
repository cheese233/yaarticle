import {
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_TRUE,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  isAtom,
  isBinary,
  isMap,
  list,
  mapGet,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

function translatePcreToJs(source: string, opts: string): RegExp {
  let flags = "";
  let src = source;
  if (opts.includes("i")) flags += "i";
  if (opts.includes("m")) flags += "m";
  if (opts.includes("s")) flags += "s";
  if (opts.includes("u")) flags += "u";
  if (opts.includes("x")) {
    // Strip unescaped whitespace and # comments outside character classes
    let out = "";
    let inClass = false;
    let escaped = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === "[" && !inClass) {
        inClass = true;
        out += ch;
        continue;
      }
      if (ch === "]" && inClass) {
        inClass = false;
        out += ch;
        continue;
      }
      if (!inClass) {
        if (ch === "#") {
          while (i < src.length && src[i] !== "\n") i++;
          continue;
        }
        if (/\s/.test(ch)) continue;
      }
      out += ch;
    }
    src = out;
  }
  // Translate common PCRE anchors \A and \z
  src = src.replace(/(?<!\\)\\A/g, "^").replace(/(?<!\\)\\z/g, "$");
  return new RegExp(src, flags);
}

export const bif_beam_js_kernel_regex_compile_2: BeamFn = (_vm, _p, [sourceTerm, optsTerm]) => {
  if (!isBinary(sourceTerm) || !isBinary(optsTerm)) {
    throw new BeamError(atom("badarg"));
  }
  const source = binaryToString(sourceTerm);
  const opts = binaryToString(optsTerm);
  try {
    translatePcreToJs(source, opts);
  } catch (e: any) {
    throw new BeamError(
      beamMap([
        [atom("__struct__"), atom("Elixir.Regex.CompileError")],
        [atom("__exception__"), ATOM_TRUE],
        [atom("message"), binaryFromString(String(e?.message ?? e))]
      ])
    );
  }
  return beamMap([
    [atom("__struct__"), atom("Elixir.Regex")],
    [atom("source"), sourceTerm],
    [atom("opts"), optsTerm],
    [atom("re_pattern"), ATOM_NIL],
    [atom("re_version"), ATOM_NIL]
  ]);
};

export const bif_beam_js_kernel_regex_match_2: BeamFn = (_vm, _p, [left, right]) => {
  if (!isBinary(left)) {
    throw new BeamError(
      beamMap([
        [atom("__struct__"), atom("Elixir.FunctionClauseError")],
        [atom("__exception__"), ATOM_TRUE],
        [atom("message"), binaryFromString("no function clause matching in Kernel.=~/2")]
      ]),
      "no function clause matching in Kernel.=~/2"
    );
  }
  const str = binaryToString(left);
  if (isBinary(right)) {
    return str.includes(binaryToString(right)) ? ATOM_TRUE : ATOM_FALSE;
  }
  if (isMap(right)) {
    const structTag = mapGet(right, atom("__struct__"));
    if (structTag && isAtom(structTag) && structTag.name === "Elixir.Regex") {
      const src = mapGet(right, atom("source"));
      const opts = mapGet(right, atom("opts"));
      if (src && isBinary(src)) {
        const re = translatePcreToJs(
          binaryToString(src),
          opts && isBinary(opts) ? binaryToString(opts) : ""
        );
        return re.test(str) ? ATOM_TRUE : ATOM_FALSE;
      }
    }
  }
  throw new BeamError(
    beamMap([
      [atom("__struct__"), atom("Elixir.FunctionClauseError")],
      [atom("__exception__"), ATOM_TRUE],
      [atom("message"), binaryFromString("no function clause matching in Regex.match?/2")]
    ]),
    "no function clause matching in Regex.match?/2"
  );
};

export const bif_beam_js_kernel_regex_run_2: BeamFn = (_vm, _p, [regexTerm, strTerm]) => {
  if (!isMap(regexTerm) || !isBinary(strTerm)) throw new BeamError(atom("badarg"));
  const src = mapGet(regexTerm, atom("source"));
  const opts = mapGet(regexTerm, atom("opts"));
  if (!src || !isBinary(src)) throw new BeamError(atom("badarg"));
  const re = translatePcreToJs(
    binaryToString(src),
    opts && isBinary(opts) ? binaryToString(opts) : ""
  );
  const m = re.exec(binaryToString(strTerm));
  if (!m) return ATOM_NIL;
  return list(...Array.from(m, (g) => (g === undefined ? binaryFromString("") : binaryFromString(g))));
};

export function createKernelRegexExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-regex",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_regex", {
        "compile/2": bif_beam_js_kernel_regex_compile_2,
        "match/2": bif_beam_js_kernel_regex_match_2,
        "run/2": bif_beam_js_kernel_regex_run_2
      });
    }
  };
}

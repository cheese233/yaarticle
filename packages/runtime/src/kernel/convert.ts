import {
  ATOM_NIL,
  BeamTerm,
  atom,
  binaryFromString,
  binaryToString,
  isAtom,
  isBinary,
  isCons,
  isFloat,
  isInteger,
  isMap,
  isNil,
  list,
  mapGet,
  toBigInt
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

function termToStr(term: BeamTerm): string {
  if (isBinary(term)) return binaryToString(term);
  if (isInteger(term)) return toBigInt(term).toString(10);
  if (isFloat(term)) {
    const v = term.value;
    if (Object.is(v, -0)) return "-0.0";
    const s = String(v);
    return !s.includes(".") && !s.includes("e") && !s.includes("E") ? `${s}.0` : s;
  }
  if (isAtom(term)) {
    if (term === ATOM_NIL) return "";
    return term.name;
  }
  if (isNil(term)) return "";
  if (isCons(term)) {
    const parts: string[] = [];
    const walk = (t: BeamTerm): void => {
      if (isNil(t)) return;
      if (isBinary(t)) {
        parts.push(binaryToString(t));
        return;
      }
      if (isInteger(t)) {
        const cp = Number(t);
        if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          throw new BeamError(atom("badarg"));
        }
        parts.push(String.fromCodePoint(cp));
        return;
      }
      if (isCons(t)) {
        walk(t.head);
        walk(t.tail);
        return;
      }
      throw new BeamError(atom("badarg"));
    };
    walk(term);
    return parts.join("");
  }
  if (isMap(term)) {
    const st = mapGet(term, atom("__struct__"));
    if (st && isAtom(st)) {
      if (st.name === "Elixir.Date") {
        const y = String(mapGet(term, atom("year")) ?? 0).padStart(4, "0");
        const m = String(mapGet(term, atom("month")) ?? 0).padStart(2, "0");
        const d = String(mapGet(term, atom("day")) ?? 0).padStart(2, "0");
        return `${y}-${m}-${d}`;
      }
      if (st.name === "Elixir.Time") {
        const h = String(mapGet(term, atom("hour")) ?? 0).padStart(2, "0");
        const min = String(mapGet(term, atom("minute")) ?? 0).padStart(2, "0");
        const s = String(mapGet(term, atom("second")) ?? 0).padStart(2, "0");
        return `${h}:${min}:${s}`;
      }
      if (st.name === "Elixir.NaiveDateTime" || st.name === "Elixir.DateTime") {
        const y = String(mapGet(term, atom("year")) ?? 0).padStart(4, "0");
        const m = String(mapGet(term, atom("month")) ?? 0).padStart(2, "0");
        const d = String(mapGet(term, atom("day")) ?? 0).padStart(2, "0");
        const h = String(mapGet(term, atom("hour")) ?? 0).padStart(2, "0");
        const min = String(mapGet(term, atom("minute")) ?? 0).padStart(2, "0");
        const s = String(mapGet(term, atom("second")) ?? 0).padStart(2, "0");
        return st.name === "Elixir.DateTime"
          ? `${y}-${m}-${d} ${h}:${min}:${s}Z`
          : `${y}-${m}-${d} ${h}:${min}:${s}`;
      }
    }
  }
  throw new BeamError(atom("badarg"), "String.Chars protocol not implemented for term");
}

export const bif_beam_js_kernel_convert_to_string_1: BeamFn = (_vm, _p, [term]) => {
  return binaryFromString(termToStr(term));
};

export const bif_beam_js_kernel_convert_to_charlist_1: BeamFn = (_vm, _p, [term]) => {
  const s = termToStr(term);
  return list(...Array.from(s, (ch) => ch.codePointAt(0)!));
};

export const bif_beam_js_kernel_convert_split_words_2: BeamFn = (_vm, _p, [bin, mode]) => {
  if (!isBinary(bin) || !isAtom(mode)) throw new BeamError(atom("badarg"));
  const trimmed = binaryToString(bin).trim();
  if (trimmed.length === 0) return list();
  const words = trimmed.split(/\s+/);
  switch (mode.name) {
    case "s":
      return list(...words.map(binaryFromString));
    case "a":
      return list(...words.map(atom));
    case "c":
      return list(...words.map((w) => list(...Array.from(w, (ch) => ch.codePointAt(0)!))));
    default:
      throw new BeamError(atom("badarg"), `invalid ~w modifier :${mode.name}`);
  }
};

export const bif_Elixir_String_Chars_to_string_1: BeamFn = bif_beam_js_kernel_convert_to_string_1;
export const bif_Elixir_List_Chars_to_charlist_1: BeamFn = bif_beam_js_kernel_convert_to_charlist_1;

export function createKernelConvertExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-convert",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_convert", {
        "to_string/1": bif_beam_js_kernel_convert_to_string_1,
        "to_charlist/1": bif_beam_js_kernel_convert_to_charlist_1,
        "split_words/2": bif_beam_js_kernel_convert_split_words_2
      });
      vm.registerBifs("Elixir.String.Chars", {
        "to_string/1": bif_Elixir_String_Chars_to_string_1
      });
      vm.registerBifs("Elixir.List.Chars", {
        "to_charlist/1": bif_Elixir_List_Chars_to_charlist_1
      });
    }
  };
}

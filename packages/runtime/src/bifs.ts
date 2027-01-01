import {
  ATOM_FALSE,
  ATOM_TRUE,
  BeamBinary,
  BeamCons,
  BeamMap,
  BeamTerm,
  NIL,
  atom,
  beamMap,
  binary,
  binaryFromString,
  binaryToString,
  compareTerm,
  cons,
  eq,
  eqExact,
  float,
  formatTerm,
  isAtom,
  isBinary,
  isBoolean,
  isCons,
  isFloat,
  isFun,
  isInteger,
  isList,
  isMap,
  isNil,
  isNumber,
  isPid,
  isRef,
  isTuple,
  list,
  listToArray,
  mapGet,
  mapHasKey,
  mapPut,
  mapRemove,
  normalizeInt,
  toBigInt,
  toNumber,
  tuple
} from "./terms.js";
import { BeamError, BeamFn, BeamVM } from "./vm.js";

function boolAtom(v: boolean): BeamTerm {
  return v ? ATOM_TRUE : ATOM_FALSE;
}

function addNums(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) {
    return normalizeInt(toBigInt(a) + toBigInt(b));
  }
  return float(toNumber(a) + toNumber(b));
}

function subNums(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) {
    return normalizeInt(toBigInt(a) - toBigInt(b));
  }
  return float(toNumber(a) - toNumber(b));
}

function mulNums(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  if (isInteger(a) && isInteger(b)) {
    return normalizeInt(toBigInt(a) * toBigInt(b));
  }
  return float(toNumber(a) * toNumber(b));
}

function divFloat(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isNumber(a) || !isNumber(b)) throw new BeamError(atom("badarith"));
  const nb = toNumber(b);
  if (nb === 0) throw new BeamError(atom("badarith"));
  return float(toNumber(a) / nb);
}

function divInt(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const bb = toBigInt(b);
  if (bb === 0n) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) / bb);
}

function remInt(a: BeamTerm, b: BeamTerm): BeamTerm {
  if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
  const bb = toBigInt(b);
  if (bb === 0n) throw new BeamError(atom("badarith"));
  return normalizeInt(toBigInt(a) % bb);
}

function listAppend(a: BeamTerm, b: BeamTerm): BeamTerm {
  const arr = listToArray(a);
  let acc: BeamTerm = b;
  for (let i = arr.length - 1; i >= 0; i--) {
    acc = cons(arr[i], acc);
  }
  return acc;
}

function listSubtract(a: BeamTerm, b: BeamTerm): BeamTerm {
  const left = listToArray(a);
  const right = listToArray(b);
  const out = [...left];
  for (const r of right) {
    const idx = out.findIndex((x) => eqExact(x, r));
    if (idx >= 0) out.splice(idx, 1);
  }
  return list(...out);
}

function flattenIolist(term: BeamTerm, out: number[]): void {
  if (isInteger(term)) {
    out.push(Number(term) & 0xff);
    return;
  }
  if (isBinary(term)) {
    for (let i = 0; i < term.bytes.length; i++) out.push(term.bytes[i]);
    return;
  }
  if (isNil(term)) return;
  if (isCons(term)) {
    flattenIolist(term.head, out);
    flattenIolist(term.tail, out);
    return;
  }
  throw new BeamError(atom("badarg"));
}

export function registerCoreBifs(vm: BeamVM): void {
  const erlangBifs: Record<string, BeamFn> = {
    // Arithmetic
    "+/1": (_vm, _p, [a]) => {
      if (!isNumber(a)) throw new BeamError(atom("badarith"));
      return a;
    },
    "-/1": (_vm, _p, [a]) => {
      if (isInteger(a)) return normalizeInt(-toBigInt(a));
      if (isFloat(a)) return float(-a.value);
      throw new BeamError(atom("badarith"));
    },
    "+/2": (_vm, _p, [a, b]) => addNums(a, b),
    "-/2": (_vm, _p, [a, b]) => subNums(a, b),
    "*/2": (_vm, _p, [a, b]) => mulNums(a, b),
    "//2": (_vm, _p, [a, b]) => divFloat(a, b),
    "div/2": (_vm, _p, [a, b]) => divInt(a, b),
    "rem/2": (_vm, _p, [a, b]) => remInt(a, b),
    "abs/1": (_vm, _p, [a]) => {
      if (isInteger(a)) {
        const b = toBigInt(a);
        return normalizeInt(b < 0n ? -b : b);
      }
      if (isFloat(a)) return float(Math.abs(a.value));
      throw new BeamError(atom("badarg"));
    },
    "band/2": (_vm, _p, [a, b]) => {
      if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
      return normalizeInt(toBigInt(a) & toBigInt(b));
    },
    "bor/2": (_vm, _p, [a, b]) => {
      if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
      return normalizeInt(toBigInt(a) | toBigInt(b));
    },
    "bxor/2": (_vm, _p, [a, b]) => {
      if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
      return normalizeInt(toBigInt(a) ^ toBigInt(b));
    },
    "bsl/2": (_vm, _p, [a, b]) => {
      if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
      return normalizeInt(toBigInt(a) << toBigInt(b));
    },
    "bsr/2": (_vm, _p, [a, b]) => {
      if (!isInteger(a) || !isInteger(b)) throw new BeamError(atom("badarith"));
      return normalizeInt(toBigInt(a) >> toBigInt(b));
    },
    "bnot/1": (_vm, _p, [a]) => {
      if (!isInteger(a)) throw new BeamError(atom("badarith"));
      return normalizeInt(~toBigInt(a));
    },

    // Comparisons
    "==/2": (_vm, _p, [a, b]) => boolAtom(eq(a, b)),
    "/=/2": (_vm, _p, [a, b]) => boolAtom(!eq(a, b)),
    "=:=/2": (_vm, _p, [a, b]) => boolAtom(eqExact(a, b)),
    "=/=/2": (_vm, _p, [a, b]) => boolAtom(!eqExact(a, b)),
    "</2": (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) < 0),
    "=< /2": (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) <= 0),
    "=</2": (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) <= 0),
    ">/2": (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) > 0),
    ">=/2": (_vm, _p, [a, b]) => boolAtom(compareTerm(a, b) >= 0),

    // Booleans
    "not/1": (_vm, _p, [a]) => {
      if (a === ATOM_TRUE) return ATOM_FALSE;
      if (a === ATOM_FALSE) return ATOM_TRUE;
      throw new BeamError(atom("badarg"));
    },
    "and/2": (_vm, _p, [a, b]) => {
      if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
      return boolAtom(a === ATOM_TRUE && b === ATOM_TRUE);
    },
    "or/2": (_vm, _p, [a, b]) => {
      if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
      return boolAtom(a === ATOM_TRUE || b === ATOM_TRUE);
    },
    "xor/2": (_vm, _p, [a, b]) => {
      if (!isBoolean(a) || !isBoolean(b)) throw new BeamError(atom("badarg"));
      return boolAtom(a !== b);
    },

    // Type predicates
    "is_atom/1": (_vm, _p, [a]) => boolAtom(isAtom(a)),
    "is_boolean/1": (_vm, _p, [a]) => boolAtom(isBoolean(a)),
    "is_integer/1": (_vm, _p, [a]) => boolAtom(isInteger(a)),
    "is_float/1": (_vm, _p, [a]) => boolAtom(isFloat(a)),
    "is_number/1": (_vm, _p, [a]) => boolAtom(isNumber(a)),
    "is_tuple/1": (_vm, _p, [a]) => boolAtom(isTuple(a)),
    "is_list/1": (_vm, _p, [a]) => boolAtom(isList(a)),
    "is_binary/1": (_vm, _p, [a]) => boolAtom(isBinary(a)),
    "is_bitstring/1": (_vm, _p, [a]) => boolAtom(isBinary(a)),
    "is_map/1": (_vm, _p, [a]) => boolAtom(isMap(a)),
    "is_pid/1": (_vm, _p, [a]) => boolAtom(isPid(a)),
    "is_reference/1": (_vm, _p, [a]) => boolAtom(isRef(a)),
    "is_function/1": (_vm, _p, [a]) => boolAtom(isFun(a)),
    "is_function/2": (_vm, _p, [a, n]) =>
      boolAtom(isFun(a) && isInteger(n) && a.arity === Number(n)),

    // Lists & Tuples
    "hd/1": (_vm, _p, [a]) => {
      if (!isCons(a)) throw new BeamError(atom("badarg"));
      return a.head;
    },
    "tl/1": (_vm, _p, [a]) => {
      if (!isCons(a)) throw new BeamError(atom("badarg"));
      return a.tail;
    },
    "length/1": (_vm, _p, [a]) => listToArray(a).length,
    "++/2": (_vm, _p, [a, b]) => listAppend(a, b),
    "--/2": (_vm, _p, [a, b]) => listSubtract(a, b),
    "tuple_size/1": (_vm, _p, [a]) => {
      if (!isTuple(a)) throw new BeamError(atom("badarg"));
      return a.elements.length;
    },
    "element/2": (_vm, _p, [idx, t]) => {
      if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
      const i = Number(idx) - 1;
      if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
      return t.elements[i];
    },
    "setelement/3": (_vm, _p, [idx, t, val]) => {
      if (!isInteger(idx) || !isTuple(t)) throw new BeamError(atom("badarg"));
      const i = Number(idx) - 1;
      if (i < 0 || i >= t.elements.length) throw new BeamError(atom("badarg"));
      const next = [...t.elements];
      next[i] = val;
      return tuple(...next);
    },
    "list_to_tuple/1": (_vm, _p, [l]) => tuple(...listToArray(l)),
    "tuple_to_list/1": (_vm, _p, [t]) => {
      if (!isTuple(t)) throw new BeamError(atom("badarg"));
      return list(...t.elements);
    },

    // Maps
    "map_size/1": (_vm, _p, [m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return m.entries.length;
    },
    "map_get/2": (_vm, _p, [k, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      const v = mapGet(m, k);
      if (v === undefined) throw new BeamError(tuple(atom("badkey"), k));
      return v;
    },
    "is_map_key/2": (_vm, _p, [k, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return boolAtom(mapHasKey(m, k));
    },

    // Binaries & Conversions
    "byte_size/1": (_vm, _p, [b]) => {
      if (!isBinary(b)) throw new BeamError(atom("badarg"));
      return b.bytes.length;
    },
    "bit_size/1": (_vm, _p, [b]) => {
      if (!isBinary(b)) throw new BeamError(atom("badarg"));
      return b.bytes.length * 8;
    },
    "iolist_to_binary/1": (_vm, _p, [io]) => {
      const bytes: number[] = [];
      flattenIolist(io, bytes);
      return binary(bytes);
    },
    "integer_to_binary/1": (_vm, _p, [n]) => {
      if (!isInteger(n)) throw new BeamError(atom("badarg"));
      return binaryFromString(String(n));
    },
    "binary_to_integer/1": (_vm, _p, [b]) => {
      if (!isBinary(b)) throw new BeamError(atom("badarg"));
      const s = binaryToString(b).trim();
      if (!/^-?\d+$/.test(s)) throw new BeamError(atom("badarg"));
      return normalizeInt(BigInt(s));
    },
    "float_to_binary/1": (_vm, _p, [f]) => {
      if (!isFloat(f)) throw new BeamError(atom("badarg"));
      return binaryFromString(String(f.value));
    },
    "atom_to_binary/1": (_vm, _p, [a]) => {
      if (!isAtom(a)) throw new BeamError(atom("badarg"));
      return binaryFromString(a.name);
    },
    "atom_to_binary/2": (_vm, _p, [a]) => {
      if (!isAtom(a)) throw new BeamError(atom("badarg"));
      return binaryFromString(a.name);
    },
    "binary_to_atom/1": (_vm, _p, [b]) => {
      if (!isBinary(b)) throw new BeamError(atom("badarg"));
      return atom(binaryToString(b));
    },
    "binary_to_atom/2": (_vm, _p, [b]) => {
      if (!isBinary(b)) throw new BeamError(atom("badarg"));
      return atom(binaryToString(b));
    },
    "binary_to_list/1": (_vm, _p, [b]) => {
      if (!isBinary(b)) throw new BeamError(atom("badarg"));
      return list(...Array.from(b.bytes));
    },
    "list_to_binary/1": (_vm, _p, [l]) => {
      const bytes: number[] = [];
      flattenIolist(l, bytes);
      return binary(bytes);
    },

    // Processes & Control
    "self/0": (_vm, proc) => proc.pid,
    "make_ref/0": (vm) => vm.scheduler.makeRef(),
    "send/2": (vm, _proc, [pid, msg]) => {
      if (!isPid(pid)) throw new BeamError(atom("badarg"));
      return vm.scheduler.send(pid, msg);
    },
    "!/2": (vm, _proc, [pid, msg]) => {
      if (!isPid(pid)) throw new BeamError(atom("badarg"));
      return vm.scheduler.send(pid, msg);
    },
    "spawn/1": (vm, _proc, [fun]) => {
      if (!isFun(fun)) throw new BeamError(atom("badarg"));
      return vm.scheduler.spawn((childProc) => vm.callFun(childProc, fun, []));
    },
    "spawn/3": (vm, _proc, [mod, fn, argsList]) => {
      if (!isAtom(mod) || !isAtom(fn)) throw new BeamError(atom("badarg"));
      const args = listToArray(argsList);
      return vm.scheduler.spawn((childProc) =>
        vm.call(childProc, mod.name, fn.name, args.length, args)
      );
    },
    "apply/2": (vm, proc, [fun, argsList]) => {
      if (!isFun(fun)) throw new BeamError(atom("badarg"));
      return vm.callFun(proc, fun, listToArray(argsList));
    },
    "apply/3": (vm, proc, [mod, fn, argsList]) => {
      if (!isAtom(mod) || !isAtom(fn)) throw new BeamError(atom("badarg"));
      return vm.apply(proc, mod.name, fn.name, argsList);
    },
    "error/1": (_vm, _p, [reason]) => {
      throw new BeamError(reason, `BEAM error: ${formatTerm(reason)}`);
    },
    "error/2": (_vm, _p, [reason, args]) => {
      throw new BeamError(
        reason,
        `BEAM error: ${formatTerm(reason)} with ${formatTerm(args)}`
      );
    },
    "throw/1": (_vm, _p, [val]) => {
      throw new BeamError(val, `BEAM throw: ${formatTerm(val)}`);
    },
    "exit/1": (_vm, _p, [reason]) => {
      throw new BeamError(reason, `BEAM exit: ${formatTerm(reason)}`);
    },
    "max/2": (_vm, _p, [a, b]) => (compareTerm(a, b) >= 0 ? a : b),
    "min/2": (_vm, _p, [a, b]) => (compareTerm(a, b) <= 0 ? a : b)
  };

  vm.registerModule("erlang", erlangBifs);

  // :maps BIFs
  vm.registerModule("maps", {
    "new/0": () => beamMap([]),
    "size/1": (_vm, _p, [m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return m.entries.length;
    },
    "get/2": (_vm, _p, [k, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      const v = mapGet(m, k);
      if (v === undefined) throw new BeamError(tuple(atom("badkey"), k));
      return v;
    },
    "get/3": (_vm, _p, [k, m, def]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      const v = mapGet(m, k);
      return v === undefined ? def : v;
    },
    "find/2": (_vm, _p, [k, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      const v = mapGet(m, k);
      return v === undefined ? atom("error") : tuple(atom("ok"), v);
    },
    "is_key/2": (_vm, _p, [k, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return boolAtom(mapHasKey(m, k));
    },
    "put/3": (_vm, _p, [k, v, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return mapPut(m, k, v);
    },
    "remove/2": (_vm, _p, [k, m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return mapRemove(m, k);
    },
    "keys/1": (_vm, _p, [m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return list(...m.entries.map(([k]) => k));
    },
    "values/1": (_vm, _p, [m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return list(...m.entries.map(([, v]) => v));
    },
    "to_list/1": (_vm, _p, [m]) => {
      if (!isMap(m)) throw new BeamError(atom("badmap"));
      return list(...m.entries.map(([k, v]) => tuple(k, v)));
    },
    "from_list/1": (_vm, _p, [l]) => {
      const items = listToArray(l);
      const entries: [BeamTerm, BeamTerm][] = items.map((it) => {
        if (!isTuple(it) || it.elements.length !== 2) {
          throw new BeamError(atom("badarg"));
        }
        return [it.elements[0], it.elements[1]];
      });
      return beamMap(entries);
    },
    "merge/2": (_vm, _p, [m1, m2]) => {
      if (!isMap(m1) || !isMap(m2)) throw new BeamError(atom("badmap"));
      let acc: BeamMap = m1;
      for (const [k, v] of m2.entries) {
        acc = mapPut(acc, k, v);
      }
      return acc;
    }
  });

  // :lists BIFs
  vm.registerModule("lists", {
    "reverse/1": (_vm, _p, [l]) => list(...listToArray(l).reverse()),
    "reverse/2": (_vm, _p, [l, tail]) => {
      const arr = listToArray(l).reverse();
      let acc = tail;
      for (let i = arr.length - 1; i >= 0; i--) {
        acc = cons(arr[i], acc);
      }
      return acc;
    },
    "append/2": (_vm, _p, [a, b]) => listAppend(a, b),
    "member/2": (_vm, _p, [elem, l]) => {
      const arr = listToArray(l);
      return boolAtom(arr.some((x) => eqExact(x, elem)));
    },
    "map/2": async (vm, proc, [fun, l]) => {
      if (!isFun(fun)) throw new BeamError(atom("badarg"));
      const arr = listToArray(l);
      const out: BeamTerm[] = [];
      for (const item of arr) {
        out.push(await vm.callFun(proc, fun, [item]));
      }
      return list(...out);
    },
    "filter/2": async (vm, proc, [fun, l]) => {
      if (!isFun(fun)) throw new BeamError(atom("badarg"));
      const arr = listToArray(l);
      const out: BeamTerm[] = [];
      for (const item of arr) {
        const res = await vm.callFun(proc, fun, [item]);
        if (res === ATOM_TRUE) out.push(item);
      }
      return list(...out);
    },
    "foldl/3": async (vm, proc, [fun, acc0, l]) => {
      if (!isFun(fun)) throw new BeamError(atom("badarg"));
      const arr = listToArray(l);
      let acc = acc0;
      for (const item of arr) {
        acc = await vm.callFun(proc, fun, [item, acc]);
      }
      return acc;
    }
  });

  // :binary BIFs
  vm.registerModule("binary", {
    "part/3": (_vm, _p, [b, pos, len]) => {
      if (!isBinary(b) || !isInteger(pos) || !isInteger(len)) {
        throw new BeamError(atom("badarg"));
      }
      const p = Number(pos);
      const l = Number(len);
      return binary(b.bytes.slice(p, p + l));
    },
    "split/2": (_vm, _p, [subject, pattern]) => {
      if (!isBinary(subject) || !isBinary(pattern)) {
        throw new BeamError(atom("badarg"));
      }
      const s = binaryToString(subject);
      const p = binaryToString(pattern);
      const idx = s.indexOf(p);
      if (idx < 0) return list(subject);
      return list(
        binaryFromString(s.slice(0, idx)),
        binaryFromString(s.slice(idx + p.length))
      );
    }
  });
}

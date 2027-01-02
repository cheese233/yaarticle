import {
  BeamTerm,
  atom,
  isAtom,
  isInteger,
  isMap,
  isTuple,
  listToArray,
  mapGet,
  normalizeInt,
  toBigInt
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

const UNIT_MS: Record<string, bigint> = {
  millisecond: 1n,
  second: 1_000n,
  minute: 60_000n,
  hour: 3_600_000n,
  day: 86_400_000n,
  week: 604_800_000n
};

export const bif_beam_js_kernel_timeout_to_timeout_1: BeamFn = (_vm, _p, [input]) => {
  let total = 0n;

  if (isMap(input)) {
    // Support Elixir 1.17+ %Duration{} struct
    const st = mapGet(input, atom("__struct__"));
    if (!st || !isAtom(st) || st.name !== "Elixir.Duration") {
      throw new BeamError(atom("badarg"));
    }
    const sec = mapGet(input, atom("second"));
    const min = mapGet(input, atom("minute"));
    const hr = mapGet(input, atom("hour"));
    const day = mapGet(input, atom("day"));
    const week = mapGet(input, atom("week"));
    const micro = mapGet(input, atom("microsecond"));
    if (isInteger(week!)) total += toBigInt(week!) * UNIT_MS.week;
    if (isInteger(day!)) total += toBigInt(day!) * UNIT_MS.day;
    if (isInteger(hr!)) total += toBigInt(hr!) * UNIT_MS.hour;
    if (isInteger(min!)) total += toBigInt(min!) * UNIT_MS.minute;
    if (isInteger(sec!)) total += toBigInt(sec!) * UNIT_MS.second;
    if (isTuple(micro!) && micro!.elements.length === 2 && isInteger(micro!.elements[0])) {
      total += toBigInt(micro!.elements[0]) / 1000n;
    }
    if (total < 0n) throw new BeamError(atom("badarg"));
    return normalizeInt(total);
  }

  let pairs: BeamTerm[];
  try {
    pairs = listToArray(input);
  } catch {
    throw new BeamError(atom("badarg"));
  }

  for (const pair of pairs) {
    if (
      !isTuple(pair) ||
      pair.elements.length !== 2 ||
      !isAtom(pair.elements[0]) ||
      !isInteger(pair.elements[1])
    ) {
      throw new BeamError(atom("badarg"));
    }
    const mult = UNIT_MS[pair.elements[0].name];
    if (mult === undefined) {
      throw new BeamError(atom("badarg"), `unknown timeout unit :${pair.elements[0].name}`);
    }
    total += toBigInt(pair.elements[1]) * mult;
  }

  if (total < 0n) {
    throw new BeamError(atom("badarg"), "timeout cannot be negative");
  }
  return normalizeInt(total);
};

export function createKernelTimeoutExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:kernel-timeout",
    setup(vm: BeamVM) {
      vm.registerBifs("beam_js_kernel_timeout", {
        "to_timeout/1": bif_beam_js_kernel_timeout_to_timeout_1
      });
    }
  };
}

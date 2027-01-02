import {
  ATOM_TRUE,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  formatTerm,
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

function argErr(msg: string): BeamError {
  return new BeamError(
    beamMap([
      [atom("__struct__"), atom("Elixir.ArgumentError")],
      [atom("__exception__"), ATOM_TRUE],
      [atom("message"), binaryFromString(msg)]
    ]),
    msg
  );
}

export const bif_beam_js_kernel_timeout_to_timeout_1: BeamFn = (_vm, _p, [input]) => {
  if (isAtom(input) && input.name === "infinity") return input;
  if (isInteger(input)) {
    if (toBigInt(input) < 0n) throw argErr("timeout cannot be negative");
    return input;
  }

  let total = 0n;

  if (isMap(input)) {
    const st = mapGet(input, atom("__struct__"));
    if (!st || !isAtom(st) || st.name !== "Elixir.Duration") {
      throw argErr("invalid timeout duration");
    }
    const year = mapGet(input, atom("year"));
    const month = mapGet(input, atom("month"));
    if (year !== undefined && isInteger(year) && toBigInt(year) !== 0n) {
      throw argErr("duration with a non-zero year cannot be reliably converted to timeouts");
    }
    if (month !== undefined && isInteger(month) && toBigInt(month) !== 0n) {
      throw argErr("duration with a non-zero month cannot be reliably converted to timeouts");
    }
    const sec = mapGet(input, atom("second"));
    const min = mapGet(input, atom("minute"));
    const hr = mapGet(input, atom("hour"));
    const day = mapGet(input, atom("day"));
    const week = mapGet(input, atom("week"));
    const micro = mapGet(input, atom("microsecond"));
    if (week !== undefined && isInteger(week)) total += toBigInt(week) * UNIT_MS.week;
    if (day !== undefined && isInteger(day)) total += toBigInt(day) * UNIT_MS.day;
    if (hr !== undefined && isInteger(hr)) total += toBigInt(hr) * UNIT_MS.hour;
    if (min !== undefined && isInteger(min)) total += toBigInt(min) * UNIT_MS.minute;
    if (sec !== undefined && isInteger(sec)) total += toBigInt(sec) * UNIT_MS.second;
    if (
      micro !== undefined &&
      isTuple(micro) &&
      micro.elements.length === 2 &&
      isInteger(micro.elements[0])
    ) {
      total += toBigInt(micro.elements[0]) / 1000n;
    }
    if (total < 0n) throw argErr("timeout cannot be negative");
    return normalizeInt(total);
  }

  let pairs: BeamTerm[];
  try {
    pairs = listToArray(input);
  } catch {
    throw argErr("argument error");
  }

  const seen = new Set<string>();
  for (const pair of pairs) {
    if (!isTuple(pair) || pair.elements.length !== 2 || !isAtom(pair.elements[0])) {
      throw argErr("argument error");
    }
    const unitName = pair.elements[0].name;
    const mult = UNIT_MS[unitName];
    if (mult === undefined) {
      throw argErr(
        `timeout component :${unitName} is not a valid timeout component, valid values are: :week, :day, :hour, :minute, :second, :millisecond`
      );
    }
    if (seen.has(unitName)) {
      throw argErr(`timeout component :${unitName} is duplicated`);
    }
    seen.add(unitName);
    const valTerm = pair.elements[1];
    if (!isInteger(valTerm) || toBigInt(valTerm) < 0n) {
      throw argErr(
        `timeout component :${unitName} must be a non-negative integer, got: ${formatTerm(valTerm)}`
      );
    }
    total += toBigInt(valTerm) * mult;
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

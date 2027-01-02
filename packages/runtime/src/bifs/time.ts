import {
  ATOM_FALSE,
  ATOM_OK,
  BeamPid,
  BeamTerm,
  NIL,
  atom,
  isAtom,
  isInteger,
  isPid,
  isRef,
  isTuple,
  listToArray,
  normalizeInt,
  toBigInt,
  toNumber,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

function unitToPerSecond(unit: BeamTerm): bigint {
  if (isInteger(unit)) {
    const v = toBigInt(unit);
    if (v <= 0n) throw new BeamError(atom("badarg"));
    return v;
  }
  if (!isAtom(unit)) throw new BeamError(atom("badarg"));
  switch (unit.name) {
    case "second":
    case "seconds":
      return 1n;
    case "millisecond":
    case "milli_seconds":
      return 1_000n;
    case "microsecond":
    case "micro_seconds":
      return 1_000_000n;
    case "nanosecond":
    case "nano_seconds":
    case "native":
    case "perf_counter":
      return 1_000_000_000n;
    default:
      throw new BeamError(atom("badarg"));
  }
}

function nowMonotonicNs(): bigint {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return BigInt(Math.round(performance.now() * 1_000_000));
  }
  return BigInt(Date.now()) * 1_000_000n;
}

function nowSystemNs(): bigint {
  return BigInt(Date.now()) * 1_000_000n;
}

function scaleFromNs(ns: bigint, unit: BeamTerm): BeamTerm {
  const perSec = unitToPerSecond(unit);
  if (perSec === 1_000_000_000n) return normalizeInt(ns);
  // Floor division matching Erlang monotonic_time/system_time
  const prod = ns * perSec;
  const q = prod / 1_000_000_000n;
  const r = prod % 1_000_000_000n;
  return normalizeInt(r < 0n ? q - 1n : q);
}

export const bif_erlang_monotonic_time_0: BeamFn = () => normalizeInt(nowMonotonicNs());

export const bif_erlang_monotonic_time_1: BeamFn = (_vm, _p, [unit]) => {
  return scaleFromNs(nowMonotonicNs(), unit);
};

export const bif_erlang_system_time_0: BeamFn = () => normalizeInt(nowSystemNs());

export const bif_erlang_system_time_1: BeamFn = (_vm, _p, [unit]) => {
  return scaleFromNs(nowSystemNs(), unit);
};

export const bif_erlang_time_offset_0: BeamFn = () => {
  return normalizeInt(nowSystemNs() - nowMonotonicNs());
};

export const bif_erlang_time_offset_1: BeamFn = (_vm, _p, [unit]) => {
  return scaleFromNs(nowSystemNs() - nowMonotonicNs(), unit);
};

export const bif_erlang_convert_time_unit_3: BeamFn = (_vm, _p, [time, fromUnit, toUnit]) => {
  if (!isInteger(time)) throw new BeamError(atom("badarg"));
  const from = unitToPerSecond(fromUnit);
  const to = unitToPerSecond(toUnit);
  const t = toBigInt(time);
  const prod = t * to;
  const q = prod / from;
  const r = prod % from;
  return normalizeInt(r < 0n ? q - 1n : q);
};

export const bif_erlang_unique_integer_0: BeamFn = (vm) => {
  return normalizeInt(vm.scheduler.uniqueInteger(false));
};

export const bif_erlang_unique_integer_1: BeamFn = (vm, _p, [optsTerm]) => {
  let positive = false;
  try {
    const opts = listToArray(optsTerm);
    for (const o of opts) {
      if (isAtom(o) && o.name === "positive") positive = true;
      else if (isAtom(o) && o.name === "monotonic") {
        // already strictly monotonic
      } else {
        throw new BeamError(atom("badarg"));
      }
    }
  } catch (e) {
    if (e instanceof BeamError) throw e;
    throw new BeamError(atom("badarg"));
  }
  return normalizeInt(vm.scheduler.uniqueInteger(positive));
};

export const bif_erlang_timestamp_0: BeamFn = () => {
  const ms = Date.now();
  const secs = Math.floor(ms / 1000);
  const mega = Math.floor(secs / 1_000_000);
  const sec = secs % 1_000_000;
  const micro = (ms % 1000) * 1000;
  return tuple(mega, sec, micro);
};

export const bif_erlang_now_0: BeamFn = bif_erlang_timestamp_0;

export const bif_erlang_date_0: BeamFn = () => {
  const d = new Date();
  return tuple(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

export const bif_erlang_time_0: BeamFn = () => {
  const d = new Date();
  return tuple(d.getHours(), d.getMinutes(), d.getSeconds());
};

export const bif_erlang_localtime_0: BeamFn = () => {
  const d = new Date();
  return tuple(
    tuple(d.getFullYear(), d.getMonth() + 1, d.getDate()),
    tuple(d.getHours(), d.getMinutes(), d.getSeconds())
  );
};

export const bif_erlang_universaltime_0: BeamFn = () => {
  const d = new Date();
  return tuple(
    tuple(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()),
    tuple(d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds())
  );
};

function parseDateTime(dt: BeamTerm): [number, number, number, number, number, number] {
  if (
    !isTuple(dt) ||
    dt.elements.length !== 2 ||
    !isTuple(dt.elements[0]) ||
    dt.elements[0].elements.length !== 3 ||
    !isTuple(dt.elements[1]) ||
    dt.elements[1].elements.length !== 3
  ) {
    throw new BeamError(atom("badarg"));
  }
  const [y, m, d] = dt.elements[0].elements.map((x) => {
    if (!isInteger(x)) throw new BeamError(atom("badarg"));
    return Number(x);
  });
  const [h, min, s] = dt.elements[1].elements.map((x) => {
    if (!isInteger(x)) throw new BeamError(atom("badarg"));
    return Number(x);
  });
  return [y, m, d, h, min, s];
}

export const bif_erlang_localtime_to_universaltime_1: BeamFn = (_vm, _p, [dt]) => {
  const [y, m, d, h, min, s] = parseDateTime(dt);
  const date = new Date(y, m - 1, d, h, min, s);
  return tuple(
    tuple(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()),
    tuple(date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds())
  );
};

export const bif_erlang_localtime_to_universaltime_2: BeamFn = (_vm, _p, [dt, _isDst]) => {
  return bif_erlang_localtime_to_universaltime_1(_vm, _p, [dt]);
};

export const bif_erlang_universaltime_to_localtime_1: BeamFn = (_vm, _p, [dt]) => {
  const [y, m, d, h, min, s] = parseDateTime(dt);
  const date = new Date(Date.UTC(y, m - 1, d, h, min, s));
  return tuple(
    tuple(date.getFullYear(), date.getMonth() + 1, date.getDate()),
    tuple(date.getHours(), date.getMinutes(), date.getSeconds())
  );
};

export const bif_erlang_posixtime_to_universaltime_1: BeamFn = (_vm, _p, [secs]) => {
  if (!isInteger(secs)) throw new BeamError(atom("badarg"));
  const date = new Date(toNumber(secs) * 1000);
  return tuple(
    tuple(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()),
    tuple(date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds())
  );
};

export const bif_erlang_universaltime_to_posixtime_1: BeamFn = (_vm, _p, [dt]) => {
  const [y, m, d, h, min, s] = parseDateTime(dt);
  return Math.floor(Date.UTC(y, m - 1, d, h, min, s) / 1000);
};

// ---- Timers ----

function resolveTimerDest(dest: BeamTerm): BeamPid | string {
  if (isPid(dest)) return dest;
  if (isAtom(dest)) return dest.name;
  throw new BeamError(atom("badarg"));
}

function parseTimerDelay(time: BeamTerm, optsTerm?: BeamTerm): number {
  if (!isInteger(time)) throw new BeamError(atom("badarg"));
  let abs = false;
  if (optsTerm && optsTerm !== NIL) {
    const opts = listToArray(optsTerm);
    for (const o of opts) {
      if (isTuple(o) && o.elements.length === 2 && isAtom(o.elements[0]) && o.elements[0].name === "abs") {
        abs = isAtom(o.elements[1]) && o.elements[1].name === "true";
      }
    }
  }
  const t = toNumber(time);
  if (abs) {
    const nowMs = Math.floor(Number(nowMonotonicNs() / 1_000_000n));
    return Math.max(0, t - nowMs);
  }
  if (t < 0) throw new BeamError(atom("badarg"));
  return t;
}

export const bif_erlang_send_after_3: BeamFn = (vm, _p, [time, dest, msg]) => {
  const delay = parseTimerDelay(time);
  return vm.scheduler.scheduleTimer(delay, resolveTimerDest(dest), () => msg);
};

export const bif_erlang_send_after_4: BeamFn = (vm, _p, [time, dest, msg, opts]) => {
  const delay = parseTimerDelay(time, opts);
  return vm.scheduler.scheduleTimer(delay, resolveTimerDest(dest), () => msg);
};

export const bif_erlang_start_timer_3: BeamFn = (vm, _p, [time, dest, msg]) => {
  const delay = parseTimerDelay(time);
  return vm.scheduler.scheduleTimer(delay, resolveTimerDest(dest), (ref) =>
    tuple(atom("timeout"), ref, msg)
  );
};

export const bif_erlang_start_timer_4: BeamFn = (vm, _p, [time, dest, msg, opts]) => {
  const delay = parseTimerDelay(time, opts);
  return vm.scheduler.scheduleTimer(delay, resolveTimerDest(dest), (ref) =>
    tuple(atom("timeout"), ref, msg)
  );
};

export const bif_erlang_cancel_timer_1: BeamFn = (vm, _p, [ref]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  const rem = vm.scheduler.cancelTimer(ref);
  return rem === false ? ATOM_FALSE : rem;
};

export const bif_erlang_cancel_timer_2: BeamFn = (vm, proc, [ref, optsTerm]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  let asyncOpt = false;
  let infoOpt = true;
  const opts = listToArray(optsTerm);
  for (const o of opts) {
    if (isTuple(o) && o.elements.length === 2 && isAtom(o.elements[0])) {
      if (o.elements[0].name === "async") asyncOpt = isAtom(o.elements[1]) && o.elements[1].name === "true";
      if (o.elements[0].name === "info") infoOpt = isAtom(o.elements[1]) && o.elements[1].name === "true";
    }
  }
  const rem = vm.scheduler.cancelTimer(ref);
  const res = rem === false ? ATOM_FALSE : rem;
  if (asyncOpt) {
    if (infoOpt) {
      proc.enqueue(tuple(atom("cancel_timer"), ref, res));
    }
    return ATOM_OK;
  }
  return infoOpt ? res : ATOM_OK;
};

export const bif_erlang_read_timer_1: BeamFn = (vm, _p, [ref]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  const rem = vm.scheduler.readTimer(ref);
  return rem === false ? ATOM_FALSE : rem;
};

export const bif_erlang_read_timer_2: BeamFn = (vm, proc, [ref, optsTerm]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  let asyncOpt = false;
  const opts = listToArray(optsTerm);
  for (const o of opts) {
    if (isTuple(o) && o.elements.length === 2 && isAtom(o.elements[0]) && o.elements[0].name === "async") {
      asyncOpt = isAtom(o.elements[1]) && o.elements[1].name === "true";
    }
  }
  const rem = vm.scheduler.readTimer(ref);
  const res = rem === false ? ATOM_FALSE : rem;
  if (asyncOpt) {
    proc.enqueue(tuple(atom("read_timer"), ref, res));
    return ATOM_OK;
  }
  return res;
};

import {
  ATOM_ERROR,
  ATOM_FALSE,
  ATOM_OK,
  ATOM_TRUE,
  BeamMap,
  BeamTerm,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  isAtom,
  isBinary,
  isInteger,
  isMap,
  isTuple,
  listToArray,
  mapGet,
  normalizeInt,
  toBigInt,
  toNumber,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

const CALENDAR_ISO = /*#__PURE__*/ atom("Elixir.Calendar.ISO");
const GREGORIAN_EPOCH_UNIX_SECS = 62167219200n; // 1970-01-01T00:00:00Z in Gregorian seconds
const GREGORIAN_EPOCH_DAYS = 719528;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function pad4(n: number): string {
  return n < 0 ? `-${String(-n).padStart(4, "0")}` : String(n).padStart(4, "0");
}

function makeMicrosecond(us: number, prec: number): BeamTerm {
  return tuple(us, prec);
}

function readMicrosecond(m: BeamMap): [number, number] {
  const t = mapGet(m, atom("microsecond"));
  if (t && isTuple(t) && t.elements.length === 2) {
    return [Number(t.elements[0]), Number(t.elements[1])];
  }
  return [0, 0];
}

function formatUs(us: number, prec: number): string {
  if (prec <= 0) return "";
  return `.${String(us).padStart(6, "0").slice(0, prec)}`;
}

function parseMicrosecondTuple(t?: BeamTerm): [number, number] {
  if (!t) return [0, 0];
  if (isInteger(t)) {
    const v = Number(t);
    return [v, v === 0 ? 0 : 6];
  }
  if (isTuple(t) && t.elements.length === 2 && isInteger(t.elements[0]) && isInteger(t.elements[1])) {
    return [Number(t.elements[0]), Number(t.elements[1])];
  }
  throw new BeamError(atom("badarg"));
}

function parseFractionToUs(frac?: string): [number, number] {
  if (!frac) return [0, 0];
  const digits = frac.slice(1);
  const prec = Math.min(6, digits.length);
  const padded = (digits + "000000").slice(0, 6);
  return [Number(padded), prec];
}

function makeDateStruct(y: number, m: number, d: number, cal: BeamTerm = CALENDAR_ISO): BeamMap {
  return beamMap([
    [atom("__struct__"), atom("Elixir.Date")],
    [atom("year"), y],
    [atom("month"), m],
    [atom("day"), d],
    [atom("calendar"), cal]
  ]);
}

function makeTimeStruct(
  h: number,
  mi: number,
  s: number,
  us: [number, number] = [0, 0],
  cal: BeamTerm = CALENDAR_ISO
): BeamMap {
  return beamMap([
    [atom("__struct__"), atom("Elixir.Time")],
    [atom("hour"), h],
    [atom("minute"), mi],
    [atom("second"), s],
    [atom("microsecond"), makeMicrosecond(us[0], us[1])],
    [atom("calendar"), cal]
  ]);
}

function makeNaiveStruct(
  y: number,
  m: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  us: [number, number] = [0, 0],
  cal: BeamTerm = CALENDAR_ISO
): BeamMap {
  return beamMap([
    [atom("__struct__"), atom("Elixir.NaiveDateTime")],
    [atom("year"), y],
    [atom("month"), m],
    [atom("day"), d],
    [atom("hour"), h],
    [atom("minute"), mi],
    [atom("second"), s],
    [atom("microsecond"), makeMicrosecond(us[0], us[1])],
    [atom("calendar"), cal]
  ]);
}

function makeDateTimeStruct(
  y: number,
  m: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  us: [number, number],
  timeZone: string,
  zoneAbbr: string,
  utcOffset: number,
  stdOffset: number,
  cal: BeamTerm = CALENDAR_ISO
): BeamMap {
  return beamMap([
    [atom("__struct__"), atom("Elixir.DateTime")],
    [atom("year"), y],
    [atom("month"), m],
    [atom("day"), d],
    [atom("hour"), h],
    [atom("minute"), mi],
    [atom("second"), s],
    [atom("microsecond"), makeMicrosecond(us[0], us[1])],
    [atom("time_zone"), binaryFromString(timeZone)],
    [atom("zone_abbr"), binaryFromString(zoneAbbr)],
    [atom("utc_offset"), utcOffset],
    [atom("std_offset"), stdOffset],
    [atom("calendar"), cal]
  ]);
}

function getZoneAbbr(epochMs: number, timeZone: string): string {
  if (timeZone === "Etc/UTC" || timeZone === "UTC") return "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short"
    }).formatToParts(new Date(epochMs));
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

function zonedToDateTimeStruct(zdt: Temporal.ZonedDateTime, prec: number): BeamMap {
  const tz = zdt.timeZoneId === "UTC" ? "Etc/UTC" : zdt.timeZoneId;
  const totalOffsetSecs = Math.trunc(zdt.offsetNanoseconds / 1_000_000_000);
  // Estimate standard offset by comparing Jan 1 vs Jul 1 offsets in same zone
  let utcOffset = totalOffsetSecs;
  let stdOffset = 0;
  if (tz !== "Etc/UTC") {
    try {
      const jan = Temporal.Instant.fromEpochMilliseconds(Date.UTC(zdt.year, 0, 1)).toZonedDateTimeISO(tz);
      const jul = Temporal.Instant.fromEpochMilliseconds(Date.UTC(zdt.year, 6, 1)).toZonedDateTimeISO(tz);
      const minOff = Math.trunc(Math.min(jan.offsetNanoseconds, jul.offsetNanoseconds) / 1_000_000_000);
      utcOffset = minOff;
      stdOffset = totalOffsetSecs - minOff;
    } catch {
      // keep totalOffsetSecs as utcOffset
    }
  }
  const us = zdt.millisecond * 1000 + zdt.microsecond;
  return makeDateTimeStruct(
    zdt.year,
    zdt.month,
    zdt.day,
    zdt.hour,
    zdt.minute,
    zdt.second,
    [us, prec],
    tz,
    getZoneAbbr(zdt.epochMilliseconds, tz),
    utcOffset,
    stdOffset
  );
}

function dateTimeToEpochUs(m: BeamMap): bigint {
  const y = Number(mapGet(m, atom("year")));
  const mo = Number(mapGet(m, atom("month")));
  const d = Number(mapGet(m, atom("day")));
  const h = Number(mapGet(m, atom("hour")));
  const mi = Number(mapGet(m, atom("minute")));
  const s = Number(mapGet(m, atom("second")));
  const [us] = readMicrosecond(m);
  const utcOff = Number(mapGet(m, atom("utc_offset")) ?? 0);
  const stdOff = Number(mapGet(m, atom("std_offset")) ?? 0);
  const wallMs = BigInt(Date.UTC(y, mo - 1, d, h, mi, s));
  return (wallMs - BigInt(utcOff + stdOff) * 1000n) * 1000n + BigInt(us);
}

function naiveToEpochUs(m: BeamMap): bigint {
  const y = Number(mapGet(m, atom("year")));
  const mo = Number(mapGet(m, atom("month")));
  const d = Number(mapGet(m, atom("day")));
  const h = Number(mapGet(m, atom("hour")));
  const mi = Number(mapGet(m, atom("minute")));
  const s = Number(mapGet(m, atom("second")));
  const [us] = readMicrosecond(m);
  return BigInt(Date.UTC(y, mo - 1, d, h, mi, s)) * 1000n + BigInt(us);
}

function timeToUs(m: BeamMap): bigint {
  const h = BigInt(Number(mapGet(m, atom("hour"))));
  const mi = BigInt(Number(mapGet(m, atom("minute"))));
  const s = BigInt(Number(mapGet(m, atom("second"))));
  const [us] = readMicrosecond(m);
  return ((h * 60n + mi) * 60n + s) * 1_000_000n + BigInt(us);
}

function unitToUs(amount: bigint, unit: string): bigint {
  switch (unit) {
    case "day": return amount * 86_400_000_000n;
    case "hour": return amount * 3_600_000_000n;
    case "minute": return amount * 60_000_000n;
    case "second": return amount * 1_000_000n;
    case "millisecond": return amount * 1_000n;
    case "microsecond": return amount;
    case "nanosecond": return amount / 1_000n;
    default: throw new BeamError(atom("badarg"));
  }
}

function diffFromUs(deltaUs: bigint, unit: string): BeamTerm {
  switch (unit) {
    case "day": return normalizeInt(deltaUs / 86_400_000_000n);
    case "hour": return normalizeInt(deltaUs / 3_600_000_000n);
    case "minute": return normalizeInt(deltaUs / 60_000_000n);
    case "second": return normalizeInt(deltaUs / 1_000_000n);
    case "millisecond": return normalizeInt(deltaUs / 1_000n);
    case "microsecond": return normalizeInt(deltaUs);
    case "nanosecond": return normalizeInt(deltaUs * 1_000n);
    default: throw new BeamError(atom("badarg"));
  }
}

function cmpAtom(cmp: number): BeamTerm {
  return cmp < 0 ? atom("lt") : cmp > 0 ? atom("gt") : atom("eq");
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  return [0, 31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m] ?? 0;
}

function validDate(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

function validTime(h: number, mi: number, s: number, us = 0): boolean {
  return h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && s >= 0 && s <= 59 && us >= 0 && us <= 999999;
}

function dateToDays(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000) + GREGORIAN_EPOCH_DAYS;
}

function daysToDate(days: number): [number, number, number] {
  const dt = new Date((days - GREGORIAN_EPOCH_DAYS) * 86_400_000);
  return [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
}

function isoDateStr(m: BeamMap): string {
  return `${pad4(Number(mapGet(m, atom("year"))))}-${pad2(Number(mapGet(m, atom("month"))))}-${pad2(Number(mapGet(m, atom("day"))))}`;
}

function isoTimeStr(m: BeamMap): string {
  const [us, prec] = readMicrosecond(m);
  return `${pad2(Number(mapGet(m, atom("hour"))))}:${pad2(Number(mapGet(m, atom("minute"))))}:${pad2(Number(mapGet(m, atom("second"))))}${formatUs(us, prec)}`;
}

function formatZoneOffset(utcOff: number, stdOff: number, abbr: string): string {
  const tot = utcOff + stdOff;
  if (tot === 0 && (abbr === "UTC" || abbr === "Etc/UTC")) return "Z";
  const sign = tot >= 0 ? "+" : "-";
  const abs = Math.abs(tot);
  return `${sign}${pad2(Math.floor(abs / 3600))}:${pad2(Math.floor((abs % 3600) / 60))}`;
}

// ---- `Date` ----

export const bif_Elixir_Date_utc_today_0: BeamFn = () => {
  const pd = Temporal.Now.plainDateISO("UTC");
  return makeDateStruct(pd.year, pd.month, pd.day);
};

export const bif_Elixir_Date_new_3: BeamFn = (_vm, _p, [y, m, d]) => {
  if (!isInteger(y) || !isInteger(m) || !isInteger(d)) throw new BeamError(atom("badarg"));
  const yn = Number(y), mn = Number(m), dn = Number(d);
  if (!validDate(yn, mn, dn)) return tuple(ATOM_ERROR, atom("invalid_date"));
  return tuple(ATOM_OK, makeDateStruct(yn, mn, dn));
};
export const bif_Elixir_Date_new_4: BeamFn = (vm, p, [y, m, d, _cal]) =>
  bif_Elixir_Date_new_3(vm, p, [y, m, d]);

export const bif_Elixir_Date_new_bang_3: BeamFn = (vm, p, args) => {
  const r = bif_Elixir_Date_new_3(vm, p, args) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), "invalid date");
};
export const bif_Elixir_Date_new_bang_4: BeamFn = (vm, p, [y, m, d, _cal]) =>
  bif_Elixir_Date_new_bang_3(vm, p, [y, m, d]);

const ISO_DATE_RE = /^(-?\d{4})-(\d{2})-(\d{2})$/;

export const bif_Elixir_Date_from_iso8601_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const m = ISO_DATE_RE.exec(binaryToString(s));
  if (!m) return tuple(ATOM_ERROR, atom("invalid_format"));
  const yn = Number(m[1]), mn = Number(m[2]), dn = Number(m[3]);
  if (!validDate(yn, mn, dn)) return tuple(ATOM_ERROR, atom("invalid_date"));
  return tuple(ATOM_OK, makeDateStruct(yn, mn, dn));
};
export const bif_Elixir_Date_from_iso8601_2: BeamFn = (vm, p, [s]) =>
  bif_Elixir_Date_from_iso8601_1(vm, p, [s]);

export const bif_Elixir_Date_from_iso8601_bang_1: BeamFn = (vm, p, [s]) => {
  const r = bif_Elixir_Date_from_iso8601_1(vm, p, [s]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), "invalid ISO 8601 date");
};
export const bif_Elixir_Date_from_iso8601_bang_2: BeamFn = bif_Elixir_Date_from_iso8601_bang_1;

export const bif_Elixir_Date_to_iso8601_1: BeamFn = (_vm, _p, [d]) => {
  if (!isMap(d)) throw new BeamError(atom("badarg"));
  return binaryFromString(isoDateStr(d));
};
export const bif_Elixir_Date_to_string_1: BeamFn = bif_Elixir_Date_to_iso8601_1;

export const bif_Elixir_Date_add_2: BeamFn = (_vm, _p, [d, days]) => {
  if (!isMap(d) || !isInteger(days)) throw new BeamError(atom("badarg"));
  const pd = Temporal.PlainDate.from({
    year: Number(mapGet(d, atom("year"))),
    month: Number(mapGet(d, atom("month"))),
    day: Number(mapGet(d, atom("day")))
  }).add({ days: Number(days) });
  return makeDateStruct(pd.year, pd.month, pd.day);
};

export const bif_Elixir_Date_diff_2: BeamFn = (_vm, _p, [d1, d2]) => {
  if (!isMap(d1) || !isMap(d2)) throw new BeamError(atom("badarg"));
  const a = dateToDays(Number(mapGet(d1, atom("year"))), Number(mapGet(d1, atom("month"))), Number(mapGet(d1, atom("day"))));
  const b = dateToDays(Number(mapGet(d2, atom("year"))), Number(mapGet(d2, atom("month"))), Number(mapGet(d2, atom("day"))));
  return a - b;
};

export const bif_Elixir_Date_compare_2: BeamFn = (vm, p, [d1, d2]) =>
  cmpAtom(Number(bif_Elixir_Date_diff_2(vm, p, [d1, d2])));

export const bif_Elixir_Date_before_q_2: BeamFn = (vm, p, [d1, d2]) =>
  Number(bif_Elixir_Date_diff_2(vm, p, [d1, d2])) < 0 ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_Date_after_q_2: BeamFn = (vm, p, [d1, d2]) =>
  Number(bif_Elixir_Date_diff_2(vm, p, [d1, d2])) > 0 ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_Date_day_of_week_1: BeamFn = (_vm, _p, [d]) => {
  if (!isMap(d)) throw new BeamError(atom("badarg"));
  return Temporal.PlainDate.from({
    year: Number(mapGet(d, atom("year"))),
    month: Number(mapGet(d, atom("month"))),
    day: Number(mapGet(d, atom("day")))
  }).dayOfWeek;
};

export const bif_Elixir_Date_days_in_month_1: BeamFn = (_vm, _p, [d]) => {
  if (!isMap(d)) throw new BeamError(atom("badarg"));
  return daysInMonth(Number(mapGet(d, atom("year"))), Number(mapGet(d, atom("month"))));
};

export const bif_Elixir_Date_leap_year_q_1: BeamFn = (_vm, _p, [d]) => {
  if (!isMap(d)) throw new BeamError(atom("badarg"));
  return isLeapYear(Number(mapGet(d, atom("year")))) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_Elixir_Date_to_erl_1: BeamFn = (_vm, _p, [d]) => {
  if (!isMap(d)) throw new BeamError(atom("badarg"));
  return tuple(mapGet(d, atom("year"))!, mapGet(d, atom("month"))!, mapGet(d, atom("day"))!);
};

export const bif_Elixir_Date_from_erl_1: BeamFn = (vm, p, [erl]) => {
  if (!isTuple(erl) || erl.elements.length !== 3) throw new BeamError(atom("badarg"));
  return bif_Elixir_Date_new_3(vm, p, [...erl.elements]);
};

export const bif_Elixir_Date_from_erl_bang_1: BeamFn = (vm, p, [erl]) => {
  if (!isTuple(erl) || erl.elements.length !== 3) throw new BeamError(atom("badarg"));
  return bif_Elixir_Date_new_bang_3(vm, p, [...erl.elements]);
};

// ---- `Time` ----

export const bif_Elixir_Time_utc_now_0: BeamFn = () => {
  const pt = Temporal.Now.plainTimeISO("UTC");
  return makeTimeStruct(pt.hour, pt.minute, pt.second, [pt.millisecond * 1000 + pt.microsecond, 6]);
};

export const bif_Elixir_Time_new_3: BeamFn = (vm, p, [h, mi, s]) =>
  bif_Elixir_Time_new_4(vm, p, [h, mi, s, tuple(0, 0)]);

export const bif_Elixir_Time_new_4: BeamFn = (_vm, _p, [h, mi, s, usTerm]) => {
  if (!isInteger(h) || !isInteger(mi) || !isInteger(s)) throw new BeamError(atom("badarg"));
  const [us, prec] = parseMicrosecondTuple(usTerm);
  const hn = Number(h), min = Number(mi), sn = Number(s);
  if (!validTime(hn, min, sn, us)) return tuple(ATOM_ERROR, atom("invalid_time"));
  return tuple(ATOM_OK, makeTimeStruct(hn, min, sn, [us, prec]));
};
export const bif_Elixir_Time_new_5: BeamFn = (vm, p, [h, mi, s, us]) =>
  bif_Elixir_Time_new_4(vm, p, [h, mi, s, us]);

export const bif_Elixir_Time_new_bang_3: BeamFn = (vm, p, args) => {
  const r = bif_Elixir_Time_new_3(vm, p, args) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), "invalid time");
};
export const bif_Elixir_Time_new_bang_4: BeamFn = (vm, p, args) => {
  const r = bif_Elixir_Time_new_4(vm, p, args) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), "invalid time");
};
export const bif_Elixir_Time_new_bang_5: BeamFn = (vm, p, [h, mi, s, us]) =>
  bif_Elixir_Time_new_bang_4(vm, p, [h, mi, s, us]);

const ISO_TIME_RE = /^(\d{2}):(\d{2}):(\d{2})(\.\d+)?$/;

export const bif_Elixir_Time_from_iso8601_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const m = ISO_TIME_RE.exec(binaryToString(s));
  if (!m) return tuple(ATOM_ERROR, atom("invalid_format"));
  const hn = Number(m[1]), min = Number(m[2]), sn = Number(m[3]);
  const us = parseFractionToUs(m[4]);
  if (!validTime(hn, min, sn, us[0])) return tuple(ATOM_ERROR, atom("invalid_time"));
  return tuple(ATOM_OK, makeTimeStruct(hn, min, sn, us));
};
export const bif_Elixir_Time_from_iso8601_2: BeamFn = bif_Elixir_Time_from_iso8601_1;

export const bif_Elixir_Time_from_iso8601_bang_1: BeamFn = (vm, p, [s]) => {
  const r = bif_Elixir_Time_from_iso8601_1(vm, p, [s]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), "invalid ISO 8601 time");
};
export const bif_Elixir_Time_from_iso8601_bang_2: BeamFn = bif_Elixir_Time_from_iso8601_bang_1;

export const bif_Elixir_Time_to_iso8601_1: BeamFn = (_vm, _p, [t]) => {
  if (!isMap(t)) throw new BeamError(atom("badarg"));
  return binaryFromString(isoTimeStr(t));
};
export const bif_Elixir_Time_to_string_1: BeamFn = bif_Elixir_Time_to_iso8601_1;

export const bif_Elixir_Time_add_2: BeamFn = (vm, p, [t, amount]) =>
  bif_Elixir_Time_add_3(vm, p, [t, amount, atom("second")]);

export const bif_Elixir_Time_add_3: BeamFn = (_vm, _p, [t, amount, unit]) => {
  if (!isMap(t) || !isInteger(amount) || !isAtom(unit)) throw new BeamError(atom("badarg"));
  const dayUs = 86_400_000_000n;
  const [, prec] = readMicrosecond(t);
  let total = (timeToUs(t) + unitToUs(toBigInt(amount), unit.name)) % dayUs;
  if (total < 0n) total += dayUs;
  const totalSec = Number(total / 1_000_000n);
  const us = Number(total % 1_000_000n);
  const h = Math.floor(totalSec / 3600);
  const mi = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return makeTimeStruct(h, mi, s, [us, prec]);
};

export const bif_Elixir_Time_diff_2: BeamFn = (vm, p, [t1, t2]) =>
  bif_Elixir_Time_diff_3(vm, p, [t1, t2, atom("second")]);

export const bif_Elixir_Time_diff_3: BeamFn = (_vm, _p, [t1, t2, unit]) => {
  if (!isMap(t1) || !isMap(t2) || !isAtom(unit)) throw new BeamError(atom("badarg"));
  return diffFromUs(timeToUs(t1) - timeToUs(t2), unit.name);
};

export const bif_Elixir_Time_compare_2: BeamFn = (_vm, _p, [t1, t2]) => {
  if (!isMap(t1) || !isMap(t2)) throw new BeamError(atom("badarg"));
  const d = timeToUs(t1) - timeToUs(t2);
  return cmpAtom(d < 0n ? -1 : d > 0n ? 1 : 0);
};
export const bif_Elixir_Time_before_q_2: BeamFn = (_vm, _p, [t1, t2]) =>
  isMap(t1) && isMap(t2) && timeToUs(t1) < timeToUs(t2) ? ATOM_TRUE : ATOM_FALSE;
export const bif_Elixir_Time_after_q_2: BeamFn = (_vm, _p, [t1, t2]) =>
  isMap(t1) && isMap(t2) && timeToUs(t1) > timeToUs(t2) ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_Time_to_erl_1: BeamFn = (_vm, _p, [t]) => {
  if (!isMap(t)) throw new BeamError(atom("badarg"));
  return tuple(mapGet(t, atom("hour"))!, mapGet(t, atom("minute"))!, mapGet(t, atom("second"))!);
};

export const bif_Elixir_Time_from_erl_1: BeamFn = (vm, p, [erl]) => {
  if (!isTuple(erl) || erl.elements.length !== 3) throw new BeamError(atom("badarg"));
  return bif_Elixir_Time_new_3(vm, p, [...erl.elements]);
};
export const bif_Elixir_Time_from_erl_bang_1: BeamFn = (vm, p, [erl]) => {
  if (!isTuple(erl) || erl.elements.length !== 3) throw new BeamError(atom("badarg"));
  return bif_Elixir_Time_new_bang_3(vm, p, [...erl.elements]);
};

// ---- `NaiveDateTime` ----

export const bif_Elixir_NaiveDateTime_utc_now_0: BeamFn = () => {
  const p = Temporal.Now.plainDateTimeISO("UTC");
  return makeNaiveStruct(p.year, p.month, p.day, p.hour, p.minute, p.second, [p.millisecond * 1000 + p.microsecond, 6]);
};

export const bif_Elixir_NaiveDateTime_new_6: BeamFn = (vm, p, [y, mo, d, h, mi, s]) =>
  bif_Elixir_NaiveDateTime_new_7(vm, p, [y, mo, d, h, mi, s, tuple(0, 0)]);

export const bif_Elixir_NaiveDateTime_new_7: BeamFn = (_vm, _p, [y, mo, d, h, mi, s, usTerm]) => {
  const yn = Number(y), mon = Number(mo), dn = Number(d);
  const hn = Number(h), min = Number(mi), sn = Number(s);
  const [us, prec] = parseMicrosecondTuple(usTerm);
  if (!validDate(yn, mon, dn)) return tuple(ATOM_ERROR, atom("invalid_date"));
  if (!validTime(hn, min, sn, us)) return tuple(ATOM_ERROR, atom("invalid_time"));
  return tuple(ATOM_OK, makeNaiveStruct(yn, mon, dn, hn, min, sn, [us, prec]));
};
export const bif_Elixir_NaiveDateTime_new_8: BeamFn = (vm, p, args) =>
  bif_Elixir_NaiveDateTime_new_7(vm, p, args.slice(0, 7));

export const bif_Elixir_NaiveDateTime_new_bang_6: BeamFn = (vm, p, args) => {
  const r = bif_Elixir_NaiveDateTime_new_6(vm, p, args) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"));
};
export const bif_Elixir_NaiveDateTime_new_bang_7: BeamFn = (vm, p, args) => {
  const r = bif_Elixir_NaiveDateTime_new_7(vm, p, args) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"));
};
export const bif_Elixir_NaiveDateTime_new_bang_8: BeamFn = (vm, p, args) =>
  bif_Elixir_NaiveDateTime_new_bang_7(vm, p, args.slice(0, 7));

const ISO_NAIVE_RE = /^(-?\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/;

export const bif_Elixir_NaiveDateTime_from_iso8601_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const m = ISO_NAIVE_RE.exec(binaryToString(s));
  if (!m) return tuple(ATOM_ERROR, atom("invalid_format"));
  const yn = Number(m[1]), mon = Number(m[2]), dn = Number(m[3]);
  const hn = Number(m[4]), min = Number(m[5]), sn = Number(m[6]);
  const us = parseFractionToUs(m[7]);
  if (!validDate(yn, mon, dn)) return tuple(ATOM_ERROR, atom("invalid_date"));
  if (!validTime(hn, min, sn, us[0])) return tuple(ATOM_ERROR, atom("invalid_time"));
  return tuple(ATOM_OK, makeNaiveStruct(yn, mon, dn, hn, min, sn, us));
};
export const bif_Elixir_NaiveDateTime_from_iso8601_2: BeamFn = bif_Elixir_NaiveDateTime_from_iso8601_1;

export const bif_Elixir_NaiveDateTime_from_iso8601_bang_1: BeamFn = (vm, p, [s]) => {
  const r = bif_Elixir_NaiveDateTime_from_iso8601_1(vm, p, [s]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"));
};
export const bif_Elixir_NaiveDateTime_from_iso8601_bang_2: BeamFn = bif_Elixir_NaiveDateTime_from_iso8601_bang_1;

export const bif_Elixir_NaiveDateTime_to_iso8601_1: BeamFn = (_vm, _p, [ndt]) => {
  if (!isMap(ndt)) throw new BeamError(atom("badarg"));
  return binaryFromString(`${isoDateStr(ndt)}T${isoTimeStr(ndt)}`);
};

export const bif_Elixir_NaiveDateTime_to_string_1: BeamFn = (_vm, _p, [ndt]) => {
  if (!isMap(ndt)) throw new BeamError(atom("badarg"));
  return binaryFromString(`${isoDateStr(ndt)} ${isoTimeStr(ndt)}`);
};

export const bif_Elixir_NaiveDateTime_add_2: BeamFn = (vm, p, [ndt, amt]) =>
  bif_Elixir_NaiveDateTime_add_3(vm, p, [ndt, amt, atom("second")]);

export const bif_Elixir_NaiveDateTime_add_3: BeamFn = (_vm, _p, [ndt, amt, unit]) => {
  if (!isMap(ndt) || !isInteger(amt) || !isAtom(unit)) throw new BeamError(atom("badarg"));
  const [, prec] = readMicrosecond(ndt);
  const nextUs = naiveToEpochUs(ndt) + unitToUs(toBigInt(amt), unit.name);
  const inst = Temporal.Instant.fromEpochNanoseconds(nextUs * 1000n).toZonedDateTimeISO("UTC");
  return makeNaiveStruct(inst.year, inst.month, inst.day, inst.hour, inst.minute, inst.second, [
    inst.millisecond * 1000 + inst.microsecond,
    prec
  ]);
};

export const bif_Elixir_NaiveDateTime_diff_2: BeamFn = (vm, p, [a, b]) =>
  bif_Elixir_NaiveDateTime_diff_3(vm, p, [a, b, atom("second")]);

export const bif_Elixir_NaiveDateTime_diff_3: BeamFn = (_vm, _p, [a, b, unit]) => {
  if (!isMap(a) || !isMap(b) || !isAtom(unit)) throw new BeamError(atom("badarg"));
  return diffFromUs(naiveToEpochUs(a) - naiveToEpochUs(b), unit.name);
};

export const bif_Elixir_NaiveDateTime_compare_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isMap(a) || !isMap(b)) throw new BeamError(atom("badarg"));
  const d = naiveToEpochUs(a) - naiveToEpochUs(b);
  return cmpAtom(d < 0n ? -1 : d > 0n ? 1 : 0);
};
export const bif_Elixir_NaiveDateTime_before_q_2: BeamFn = (_vm, _p, [a, b]) =>
  isMap(a) && isMap(b) && naiveToEpochUs(a) < naiveToEpochUs(b) ? ATOM_TRUE : ATOM_FALSE;
export const bif_Elixir_NaiveDateTime_after_q_2: BeamFn = (_vm, _p, [a, b]) =>
  isMap(a) && isMap(b) && naiveToEpochUs(a) > naiveToEpochUs(b) ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_NaiveDateTime_to_date_1: BeamFn = (_vm, _p, [ndt]) => {
  if (!isMap(ndt)) throw new BeamError(atom("badarg"));
  return makeDateStruct(Number(mapGet(ndt, atom("year"))), Number(mapGet(ndt, atom("month"))), Number(mapGet(ndt, atom("day"))));
};
export const bif_Elixir_NaiveDateTime_to_time_1: BeamFn = (_vm, _p, [ndt]) => {
  if (!isMap(ndt)) throw new BeamError(atom("badarg"));
  return makeTimeStruct(
    Number(mapGet(ndt, atom("hour"))),
    Number(mapGet(ndt, atom("minute"))),
    Number(mapGet(ndt, atom("second"))),
    readMicrosecond(ndt)
  );
};
export const bif_Elixir_NaiveDateTime_to_erl_1: BeamFn = (_vm, _p, [ndt]) => {
  if (!isMap(ndt)) throw new BeamError(atom("badarg"));
  return tuple(
    tuple(mapGet(ndt, atom("year"))!, mapGet(ndt, atom("month"))!, mapGet(ndt, atom("day"))!),
    tuple(mapGet(ndt, atom("hour"))!, mapGet(ndt, atom("minute"))!, mapGet(ndt, atom("second"))!)
  );
};
export const bif_Elixir_NaiveDateTime_from_erl_1: BeamFn = (vm, p, [erl]) => {
  if (!isTuple(erl) || erl.elements.length !== 2 || !isTuple(erl.elements[0]) || !isTuple(erl.elements[1])) {
    throw new BeamError(atom("badarg"));
  }
  return bif_Elixir_NaiveDateTime_new_6(vm, p, [...erl.elements[0].elements, ...erl.elements[1].elements]);
};
export const bif_Elixir_NaiveDateTime_from_erl_bang_1: BeamFn = (vm, p, [erl]) => {
  const r = bif_Elixir_NaiveDateTime_from_erl_1(vm, p, [erl]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"));
};

// ---- `DateTime` (backed by ESNext `Temporal` + OS IANA TZ DB!) ----

export const bif_Elixir_DateTime_utc_now_0: BeamFn = () => {
  const zdt = Temporal.Now.instant().toZonedDateTimeISO("UTC");
  return zonedToDateTimeStruct(zdt, 6);
};

export const bif_Elixir_DateTime_now_1: BeamFn = (_vm, _p, [tzTerm]) => {
  if (!isBinary(tzTerm)) throw new BeamError(atom("badarg"));
  try {
    const zdt = Temporal.Now.instant().toZonedDateTimeISO(binaryToString(tzTerm));
    return tuple(ATOM_OK, zonedToDateTimeStruct(zdt, 6));
  } catch {
    return tuple(ATOM_ERROR, atom("time_zone_not_found"));
  }
};
export const bif_Elixir_DateTime_now_2: BeamFn = (vm, p, [tz]) => bif_Elixir_DateTime_now_1(vm, p, [tz]);

export const bif_Elixir_DateTime_new_3: BeamFn = (_vm, _p, [date, time, tzTerm]) => {
  if (!isMap(date) || !isMap(time) || !isBinary(tzTerm)) throw new BeamError(atom("badarg"));
  const tz = binaryToString(tzTerm);
  const [us, prec] = readMicrosecond(time);
  try {
    const pdt = Temporal.PlainDateTime.from({
      year: Number(mapGet(date, atom("year"))),
      month: Number(mapGet(date, atom("month"))),
      day: Number(mapGet(date, atom("day"))),
      hour: Number(mapGet(time, atom("hour"))),
      minute: Number(mapGet(time, atom("minute"))),
      second: Number(mapGet(time, atom("second"))),
      millisecond: Math.floor(us / 1000),
      microsecond: us % 1000
    });
    const zdt = pdt.toZonedDateTime(tz);
    return tuple(ATOM_OK, zonedToDateTimeStruct(zdt, prec));
  } catch {
    return tuple(ATOM_ERROR, atom("time_zone_not_found"));
  }
};
export const bif_Elixir_DateTime_new_4: BeamFn = (vm, p, [d, t, tz]) =>
  bif_Elixir_DateTime_new_3(vm, p, [d, t, tz]);

export const bif_Elixir_DateTime_new_bang_3: BeamFn = (vm, p, args) => {
  const r = bif_Elixir_DateTime_new_3(vm, p, args) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), "cannot create DateTime");
};
export const bif_Elixir_DateTime_new_bang_4: BeamFn = (vm, p, [d, t, tz]) =>
  bif_Elixir_DateTime_new_bang_3(vm, p, [d, t, tz]);

const ISO_DT_RE = /^(-?\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

export const bif_Elixir_DateTime_from_iso8601_1: BeamFn = (_vm, _p, [s]) => {
  if (!isBinary(s)) throw new BeamError(atom("badarg"));
  const m = ISO_DT_RE.exec(binaryToString(s));
  if (!m) return tuple(ATOM_ERROR, atom("invalid_format"));
  const yn = Number(m[1]), mon = Number(m[2]), dn = Number(m[3]);
  const hn = Number(m[4]), min = Number(m[5]), sn = Number(m[6]);
  const [us, prec] = parseFractionToUs(m[7]);
  if (!validDate(yn, mon, dn)) return tuple(ATOM_ERROR, atom("invalid_date"));
  if (!validTime(hn, min, sn, us)) return tuple(ATOM_ERROR, atom("invalid_time"));
  let offsetSecs = 0;
  if (m[8] !== "Z") {
    const sign = m[8][0] === "-" ? -1 : 1;
    const raw = m[8].slice(1).replace(":", "");
    offsetSecs = sign * (Number(raw.slice(0, 2)) * 3600 + Number(raw.slice(2, 4)) * 60);
  }
  const epochNs = (BigInt(Date.UTC(yn, mon - 1, dn, hn, min, sn)) - BigInt(offsetSecs) * 1000n) * 1_000_000n + BigInt(us) * 1000n;
  const zdt = Temporal.Instant.fromEpochNanoseconds(epochNs).toZonedDateTimeISO("UTC");
  return tuple(ATOM_OK, zonedToDateTimeStruct(zdt, prec), offsetSecs);
};
export const bif_Elixir_DateTime_from_iso8601_2: BeamFn = bif_Elixir_DateTime_from_iso8601_1;

export const bif_Elixir_DateTime_to_iso8601_1: BeamFn = (_vm, _p, [dt]) => {
  if (!isMap(dt)) throw new BeamError(atom("badarg"));
  const utcOff = Number(mapGet(dt, atom("utc_offset")) ?? 0);
  const stdOff = Number(mapGet(dt, atom("std_offset")) ?? 0);
  const abbrTerm = mapGet(dt, atom("zone_abbr"));
  const abbr = abbrTerm && isBinary(abbrTerm) ? binaryToString(abbrTerm) : "UTC";
  return binaryFromString(`${isoDateStr(dt)}T${isoTimeStr(dt)}${formatZoneOffset(utcOff, stdOff, abbr)}`);
};

export const bif_Elixir_DateTime_to_string_1: BeamFn = (_vm, _p, [dt]) => {
  if (!isMap(dt)) throw new BeamError(atom("badarg"));
  const utcOff = Number(mapGet(dt, atom("utc_offset")) ?? 0);
  const stdOff = Number(mapGet(dt, atom("std_offset")) ?? 0);
  const abbrTerm = mapGet(dt, atom("zone_abbr"));
  const abbr = abbrTerm && isBinary(abbrTerm) ? binaryToString(abbrTerm) : "UTC";
  const off = formatZoneOffset(utcOff, stdOff, abbr);
  const suffix = off === "Z" ? "Z" : `${off} ${abbr}`;
  return binaryFromString(`${isoDateStr(dt)} ${isoTimeStr(dt)}${suffix}`);
};

export const bif_Elixir_DateTime_from_unix_1: BeamFn = (vm, p, [unix]) =>
  bif_Elixir_DateTime_from_unix_2(vm, p, [unix, atom("second")]);

export const bif_Elixir_DateTime_from_unix_2: BeamFn = (_vm, _p, [unixTerm, unitTerm]) => {
  if (!isInteger(unixTerm) || !isAtom(unitTerm)) throw new BeamError(atom("badarg"));
  const v = toBigInt(unixTerm);
  let ns: bigint;
  let prec = 0;
  switch (unitTerm.name) {
    case "second": ns = v * 1_000_000_000n; prec = 0; break;
    case "millisecond": ns = v * 1_000_000n; prec = 3; break;
    case "microsecond": ns = v * 1_000n; prec = 6; break;
    case "nanosecond": ns = v; prec = 6; break;
    default: throw new BeamError(atom("badarg"));
  }
  const zdt = Temporal.Instant.fromEpochNanoseconds(ns).toZonedDateTimeISO("UTC");
  return tuple(ATOM_OK, zonedToDateTimeStruct(zdt, prec));
};

export const bif_Elixir_DateTime_from_unix_bang_1: BeamFn = (vm, p, [u]) => {
  const r = bif_Elixir_DateTime_from_unix_1(vm, p, [u]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"));
};
export const bif_Elixir_DateTime_from_unix_bang_2: BeamFn = (vm, p, [u, unit]) => {
  const r = bif_Elixir_DateTime_from_unix_2(vm, p, [u, unit]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"));
};

export const bif_Elixir_DateTime_to_unix_1: BeamFn = (vm, p, [dt]) =>
  bif_Elixir_DateTime_to_unix_2(vm, p, [dt, atom("second")]);

export const bif_Elixir_DateTime_to_unix_2: BeamFn = (_vm, _p, [dt, unitTerm]) => {
  if (!isMap(dt) || !isAtom(unitTerm)) throw new BeamError(atom("badarg"));
  return diffFromUs(dateTimeToEpochUs(dt), unitTerm.name);
};

export const bif_Elixir_DateTime_shift_zone_2: BeamFn = (_vm, _p, [dt, tzTerm]) => {
  if (!isMap(dt) || !isBinary(tzTerm)) throw new BeamError(atom("badarg"));
  const tz = binaryToString(tzTerm);
  const [, prec] = readMicrosecond(dt);
  const epochNs = dateTimeToEpochUs(dt) * 1000n;
  try {
    const zdt = Temporal.Instant.fromEpochNanoseconds(epochNs).toZonedDateTimeISO(tz);
    return tuple(ATOM_OK, zonedToDateTimeStruct(zdt, prec));
  } catch {
    return tuple(ATOM_ERROR, atom("time_zone_not_found"));
  }
};
export const bif_Elixir_DateTime_shift_zone_3: BeamFn = (vm, p, [dt, tz]) =>
  bif_Elixir_DateTime_shift_zone_2(vm, p, [dt, tz]);

export const bif_Elixir_DateTime_shift_zone_bang_2: BeamFn = (vm, p, [dt, tz]) => {
  const r = bif_Elixir_DateTime_shift_zone_2(vm, p, [dt, tz]) as { elements: readonly BeamTerm[] };
  if (r.elements[0] === ATOM_OK) return r.elements[1];
  throw new BeamError(atom("badarg"), `time zone not found: ${isBinary(tz) ? binaryToString(tz) : ""}`);
};
export const bif_Elixir_DateTime_shift_zone_bang_3: BeamFn = (vm, p, [dt, tz]) =>
  bif_Elixir_DateTime_shift_zone_bang_2(vm, p, [dt, tz]);

export const bif_Elixir_DateTime_add_2: BeamFn = (vm, p, [dt, amt]) =>
  bif_Elixir_DateTime_add_3(vm, p, [dt, amt, atom("second")]);

export const bif_Elixir_DateTime_add_3: BeamFn = (_vm, _p, [dt, amt, unit]) => {
  if (!isMap(dt) || !isInteger(amt) || !isAtom(unit)) throw new BeamError(atom("badarg"));
  const [, prec] = readMicrosecond(dt);
  const tzTerm = mapGet(dt, atom("time_zone"));
  const tz = tzTerm && isBinary(tzTerm) ? binaryToString(tzTerm) : "Etc/UTC";
  const nextNs = (dateTimeToEpochUs(dt) + unitToUs(toBigInt(amt), unit.name)) * 1000n;
  const zdt = Temporal.Instant.fromEpochNanoseconds(nextNs).toZonedDateTimeISO(tz);
  return zonedToDateTimeStruct(zdt, prec);
};

export const bif_Elixir_DateTime_diff_2: BeamFn = (vm, p, [a, b]) =>
  bif_Elixir_DateTime_diff_3(vm, p, [a, b, atom("second")]);

export const bif_Elixir_DateTime_diff_3: BeamFn = (_vm, _p, [a, b, unit]) => {
  if (!isMap(a) || !isMap(b) || !isAtom(unit)) throw new BeamError(atom("badarg"));
  return diffFromUs(dateTimeToEpochUs(a) - dateTimeToEpochUs(b), unit.name);
};

export const bif_Elixir_DateTime_compare_2: BeamFn = (_vm, _p, [a, b]) => {
  if (!isMap(a) || !isMap(b)) throw new BeamError(atom("badarg"));
  const d = dateTimeToEpochUs(a) - dateTimeToEpochUs(b);
  return cmpAtom(d < 0n ? -1 : d > 0n ? 1 : 0);
};
export const bif_Elixir_DateTime_before_q_2: BeamFn = (_vm, _p, [a, b]) =>
  isMap(a) && isMap(b) && dateTimeToEpochUs(a) < dateTimeToEpochUs(b) ? ATOM_TRUE : ATOM_FALSE;
export const bif_Elixir_DateTime_after_q_2: BeamFn = (_vm, _p, [a, b]) =>
  isMap(a) && isMap(b) && dateTimeToEpochUs(a) > dateTimeToEpochUs(b) ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_DateTime_to_date_1: BeamFn = bif_Elixir_NaiveDateTime_to_date_1;
export const bif_Elixir_DateTime_to_time_1: BeamFn = bif_Elixir_NaiveDateTime_to_time_1;
export const bif_Elixir_DateTime_to_naive_1: BeamFn = (_vm, _p, [dt]) => {
  if (!isMap(dt)) throw new BeamError(atom("badarg"));
  return makeNaiveStruct(
    Number(mapGet(dt, atom("year"))),
    Number(mapGet(dt, atom("month"))),
    Number(mapGet(dt, atom("day"))),
    Number(mapGet(dt, atom("hour"))),
    Number(mapGet(dt, atom("minute"))),
    Number(mapGet(dt, atom("second"))),
    readMicrosecond(dt)
  );
};

// ---- `Duration` ----

export const bif_Elixir_Duration_new_bang_1: BeamFn = (_vm, _p, [optsTerm]) => {
  const fields: Record<string, BeamTerm> = {
    year: 0, month: 0, week: 0, day: 0, hour: 0, minute: 0, second: 0, microsecond: tuple(0, 0)
  };
  for (const item of listToArray(optsTerm)) {
    if (!isTuple(item) || item.elements.length !== 2 || !isAtom(item.elements[0])) {
      throw new BeamError(atom("badarg"));
    }
    const k = item.elements[0].name;
    if (!(k in fields)) throw new BeamError(atom("badarg"), `unknown duration unit :${k}`);
    fields[k] = k === "microsecond" ? makeMicrosecond(...parseMicrosecondTuple(item.elements[1])) : item.elements[1];
  }
  return beamMap([
    [atom("__struct__"), atom("Elixir.Duration")],
    ...Object.entries(fields).map(([k, v]) => [atom(k), v] as const)
  ]);
};

export const bif_Elixir_Duration_new_1: BeamFn = (vm, p, [opts]) => {
  try {
    return tuple(ATOM_OK, bif_Elixir_Duration_new_bang_1(vm, p, [opts]) as BeamTerm);
  } catch {
    return tuple(ATOM_ERROR, atom("invalid_duration"));
  }
};

export const bif_Elixir_Duration_to_iso8601_1: BeamFn = (_vm, _p, [d]) => {
  if (!isMap(d)) throw new BeamError(atom("badarg"));
  const y = Number(mapGet(d, atom("year")) ?? 0);
  const mo = Number(mapGet(d, atom("month")) ?? 0);
  const w = Number(mapGet(d, atom("week")) ?? 0);
  const da = Number(mapGet(d, atom("day")) ?? 0);
  const h = Number(mapGet(d, atom("hour")) ?? 0);
  const mi = Number(mapGet(d, atom("minute")) ?? 0);
  const s = Number(mapGet(d, atom("second")) ?? 0);
  const [us, prec] = readMicrosecond(d);
  let dp = "";
  if (y) dp += `${y}Y`;
  if (mo) dp += `${mo}M`;
  if (w) dp += `${w}W`;
  if (da) dp += `${da}D`;
  let tp = "";
  if (h) tp += `${h}H`;
  if (mi) tp += `${mi}M`;
  if (s || us || (!dp && !tp)) tp += `${s}${formatUs(us, prec)}S`;
  return binaryFromString(`P${dp}${tp ? `T${tp}` : ""}`);
};

// ---- `Calendar.ISO` & `:calendar` ----

export const bif_Elixir_Calendar_ISO_leap_year_q_1: BeamFn = (_vm, _p, [y]) =>
  isInteger(y) && isLeapYear(Number(y)) ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_Calendar_ISO_days_in_month_2: BeamFn = (_vm, _p, [y, m]) => {
  if (!isInteger(y) || !isInteger(m)) throw new BeamError(atom("badarg"));
  return daysInMonth(Number(y), Number(m));
};

export const bif_Elixir_Calendar_ISO_day_of_week_3: BeamFn = (_vm, _p, [y, m, d]) => {
  const pd = Temporal.PlainDate.from({ year: Number(y), month: Number(m), day: Number(d) });
  return tuple(pd.dayOfWeek, 1, 7);
};

export const bif_Elixir_Calendar_ISO_valid_date_q_3: BeamFn = (_vm, _p, [y, m, d]) =>
  validDate(Number(y), Number(m), Number(d)) ? ATOM_TRUE : ATOM_FALSE;

export const bif_Elixir_Calendar_ISO_valid_time_q_4: BeamFn = (_vm, _p, [h, mi, s, usTerm]) => {
  const [us] = parseMicrosecondTuple(usTerm);
  return validTime(Number(h), Number(mi), Number(s), us) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_calendar_universal_time_0: BeamFn = () => {
  const d = new Date();
  return tuple(
    tuple(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()),
    tuple(d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds())
  );
};

export const bif_calendar_local_time_0: BeamFn = () => {
  const d = new Date();
  return tuple(
    tuple(d.getFullYear(), d.getMonth() + 1, d.getDate()),
    tuple(d.getHours(), d.getMinutes(), d.getSeconds())
  );
};

export const bif_calendar_is_leap_year_1: BeamFn = (_vm, _p, [y]) =>
  isInteger(y) && isLeapYear(Number(y)) ? ATOM_TRUE : ATOM_FALSE;

export const bif_calendar_last_day_of_the_month_2: BeamFn = (_vm, _p, [y, m]) => {
  if (!isInteger(y) || !isInteger(m)) throw new BeamError(atom("badarg"));
  return daysInMonth(Number(y), Number(m));
};

export const bif_calendar_day_of_the_week_1: BeamFn = (_vm, _p, [dateTuple]) => {
  if (!isTuple(dateTuple) || dateTuple.elements.length !== 3) throw new BeamError(atom("badarg"));
  const [y, m, d] = dateTuple.elements.map((x) => Number(x));
  return Temporal.PlainDate.from({ year: y, month: m, day: d }).dayOfWeek;
};

export const bif_calendar_day_of_the_week_3: BeamFn = (_vm, _p, [y, m, d]) =>
  Temporal.PlainDate.from({ year: Number(y), month: Number(m), day: Number(d) }).dayOfWeek;

export const bif_calendar_valid_date_1: BeamFn = (_vm, _p, [dateTuple]) => {
  if (!isTuple(dateTuple) || dateTuple.elements.length !== 3) return ATOM_FALSE;
  return validDate(Number(dateTuple.elements[0]), Number(dateTuple.elements[1]), Number(dateTuple.elements[2]))
    ? ATOM_TRUE
    : ATOM_FALSE;
};

export const bif_calendar_valid_date_3: BeamFn = (_vm, _p, [y, m, d]) =>
  validDate(Number(y), Number(m), Number(d)) ? ATOM_TRUE : ATOM_FALSE;

export const bif_calendar_date_to_gregorian_days_1: BeamFn = (_vm, _p, [dateTuple]) => {
  if (!isTuple(dateTuple) || dateTuple.elements.length !== 3) throw new BeamError(atom("badarg"));
  return dateToDays(Number(dateTuple.elements[0]), Number(dateTuple.elements[1]), Number(dateTuple.elements[2]));
};

export const bif_calendar_date_to_gregorian_days_3: BeamFn = (_vm, _p, [y, m, d]) =>
  dateToDays(Number(y), Number(m), Number(d));

export const bif_calendar_gregorian_days_to_date_1: BeamFn = (_vm, _p, [days]) => {
  if (!isInteger(days)) throw new BeamError(atom("badarg"));
  const [y, m, d] = daysToDate(toNumber(days));
  return tuple(y, m, d);
};

export const bif_calendar_datetime_to_gregorian_seconds_1: BeamFn = (_vm, _p, [dt]) => {
  if (!isTuple(dt) || dt.elements.length !== 2 || !isTuple(dt.elements[0]) || !isTuple(dt.elements[1])) {
    throw new BeamError(atom("badarg"));
  }
  const [y, mo, d] = dt.elements[0].elements.map(Number);
  const [h, mi, s] = dt.elements[1].elements.map(Number);
  const unixSecs = BigInt(Math.floor(Date.UTC(y, mo - 1, d, h, mi, s) / 1000));
  return normalizeInt(unixSecs + GREGORIAN_EPOCH_UNIX_SECS);
};

export const bif_calendar_gregorian_seconds_to_datetime_1: BeamFn = (_vm, _p, [secs]) => {
  if (!isInteger(secs)) throw new BeamError(atom("badarg"));
  const unixMs = Number(toBigInt(secs) - GREGORIAN_EPOCH_UNIX_SECS) * 1000;
  const d = new Date(unixMs);
  return tuple(
    tuple(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()),
    tuple(d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds())
  );
};

export function createStdlibCalendarExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-calendar",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.Date", {
        "utc_today/0": bif_Elixir_Date_utc_today_0,
        "new/3": bif_Elixir_Date_new_3,
        "new/4": bif_Elixir_Date_new_4,
        "new!/3": bif_Elixir_Date_new_bang_3,
        "new!/4": bif_Elixir_Date_new_bang_4,
        "from_iso8601/1": bif_Elixir_Date_from_iso8601_1,
        "from_iso8601/2": bif_Elixir_Date_from_iso8601_2,
        "from_iso8601!/1": bif_Elixir_Date_from_iso8601_bang_1,
        "from_iso8601!/2": bif_Elixir_Date_from_iso8601_bang_2,
        "to_iso8601/1": bif_Elixir_Date_to_iso8601_1,
        "to_string/1": bif_Elixir_Date_to_string_1,
        "add/2": bif_Elixir_Date_add_2,
        "diff/2": bif_Elixir_Date_diff_2,
        "compare/2": bif_Elixir_Date_compare_2,
        "before?/2": bif_Elixir_Date_before_q_2,
        "after?/2": bif_Elixir_Date_after_q_2,
        "day_of_week/1": bif_Elixir_Date_day_of_week_1,
        "days_in_month/1": bif_Elixir_Date_days_in_month_1,
        "leap_year?/1": bif_Elixir_Date_leap_year_q_1,
        "to_erl/1": bif_Elixir_Date_to_erl_1,
        "from_erl/1": bif_Elixir_Date_from_erl_1,
        "from_erl!/1": bif_Elixir_Date_from_erl_bang_1
      });
      vm.registerBifs("Elixir.Time", {
        "utc_now/0": bif_Elixir_Time_utc_now_0,
        "new/3": bif_Elixir_Time_new_3,
        "new/4": bif_Elixir_Time_new_4,
        "new/5": bif_Elixir_Time_new_5,
        "new!/3": bif_Elixir_Time_new_bang_3,
        "new!/4": bif_Elixir_Time_new_bang_4,
        "new!/5": bif_Elixir_Time_new_bang_5,
        "from_iso8601/1": bif_Elixir_Time_from_iso8601_1,
        "from_iso8601/2": bif_Elixir_Time_from_iso8601_2,
        "from_iso8601!/1": bif_Elixir_Time_from_iso8601_bang_1,
        "from_iso8601!/2": bif_Elixir_Time_from_iso8601_bang_2,
        "to_iso8601/1": bif_Elixir_Time_to_iso8601_1,
        "to_string/1": bif_Elixir_Time_to_string_1,
        "add/2": bif_Elixir_Time_add_2,
        "add/3": bif_Elixir_Time_add_3,
        "diff/2": bif_Elixir_Time_diff_2,
        "diff/3": bif_Elixir_Time_diff_3,
        "compare/2": bif_Elixir_Time_compare_2,
        "before?/2": bif_Elixir_Time_before_q_2,
        "after?/2": bif_Elixir_Time_after_q_2,
        "to_erl/1": bif_Elixir_Time_to_erl_1,
        "from_erl/1": bif_Elixir_Time_from_erl_1,
        "from_erl!/1": bif_Elixir_Time_from_erl_bang_1
      });
      vm.registerBifs("Elixir.NaiveDateTime", {
        "utc_now/0": bif_Elixir_NaiveDateTime_utc_now_0,
        "new/6": bif_Elixir_NaiveDateTime_new_6,
        "new/7": bif_Elixir_NaiveDateTime_new_7,
        "new/8": bif_Elixir_NaiveDateTime_new_8,
        "new!/6": bif_Elixir_NaiveDateTime_new_bang_6,
        "new!/7": bif_Elixir_NaiveDateTime_new_bang_7,
        "new!/8": bif_Elixir_NaiveDateTime_new_bang_8,
        "from_iso8601/1": bif_Elixir_NaiveDateTime_from_iso8601_1,
        "from_iso8601/2": bif_Elixir_NaiveDateTime_from_iso8601_2,
        "from_iso8601!/1": bif_Elixir_NaiveDateTime_from_iso8601_bang_1,
        "from_iso8601!/2": bif_Elixir_NaiveDateTime_from_iso8601_bang_2,
        "to_iso8601/1": bif_Elixir_NaiveDateTime_to_iso8601_1,
        "to_string/1": bif_Elixir_NaiveDateTime_to_string_1,
        "add/2": bif_Elixir_NaiveDateTime_add_2,
        "add/3": bif_Elixir_NaiveDateTime_add_3,
        "diff/2": bif_Elixir_NaiveDateTime_diff_2,
        "diff/3": bif_Elixir_NaiveDateTime_diff_3,
        "compare/2": bif_Elixir_NaiveDateTime_compare_2,
        "before?/2": bif_Elixir_NaiveDateTime_before_q_2,
        "after?/2": bif_Elixir_NaiveDateTime_after_q_2,
        "to_date/1": bif_Elixir_NaiveDateTime_to_date_1,
        "to_time/1": bif_Elixir_NaiveDateTime_to_time_1,
        "to_erl/1": bif_Elixir_NaiveDateTime_to_erl_1,
        "from_erl/1": bif_Elixir_NaiveDateTime_from_erl_1,
        "from_erl!/1": bif_Elixir_NaiveDateTime_from_erl_bang_1
      });
      vm.registerBifs("Elixir.DateTime", {
        "utc_now/0": bif_Elixir_DateTime_utc_now_0,
        "now/1": bif_Elixir_DateTime_now_1,
        "now/2": bif_Elixir_DateTime_now_2,
        "new/3": bif_Elixir_DateTime_new_3,
        "new/4": bif_Elixir_DateTime_new_4,
        "new!/3": bif_Elixir_DateTime_new_bang_3,
        "new!/4": bif_Elixir_DateTime_new_bang_4,
        "from_iso8601/1": bif_Elixir_DateTime_from_iso8601_1,
        "from_iso8601/2": bif_Elixir_DateTime_from_iso8601_2,
        "to_iso8601/1": bif_Elixir_DateTime_to_iso8601_1,
        "to_string/1": bif_Elixir_DateTime_to_string_1,
        "add/2": bif_Elixir_DateTime_add_2,
        "add/3": bif_Elixir_DateTime_add_3,
        "diff/2": bif_Elixir_DateTime_diff_2,
        "diff/3": bif_Elixir_DateTime_diff_3,
        "compare/2": bif_Elixir_DateTime_compare_2,
        "before?/2": bif_Elixir_DateTime_before_q_2,
        "after?/2": bif_Elixir_DateTime_after_q_2,
        "from_unix/1": bif_Elixir_DateTime_from_unix_1,
        "from_unix/2": bif_Elixir_DateTime_from_unix_2,
        "from_unix!/1": bif_Elixir_DateTime_from_unix_bang_1,
        "from_unix!/2": bif_Elixir_DateTime_from_unix_bang_2,
        "to_unix/1": bif_Elixir_DateTime_to_unix_1,
        "to_unix/2": bif_Elixir_DateTime_to_unix_2,
        "shift_zone/2": bif_Elixir_DateTime_shift_zone_2,
        "shift_zone/3": bif_Elixir_DateTime_shift_zone_3,
        "shift_zone!/2": bif_Elixir_DateTime_shift_zone_bang_2,
        "shift_zone!/3": bif_Elixir_DateTime_shift_zone_bang_3,
        "to_date/1": bif_Elixir_DateTime_to_date_1,
        "to_time/1": bif_Elixir_DateTime_to_time_1,
        "to_naive/1": bif_Elixir_DateTime_to_naive_1
      });
      vm.registerBifs("Elixir.Duration", {
        "new/1": bif_Elixir_Duration_new_1,
        "new!/1": bif_Elixir_Duration_new_bang_1,
        "to_iso8601/1": bif_Elixir_Duration_to_iso8601_1
      });
      vm.registerBifs("Elixir.Calendar.ISO", {
        "leap_year?/1": bif_Elixir_Calendar_ISO_leap_year_q_1,
        "days_in_month/2": bif_Elixir_Calendar_ISO_days_in_month_2,
        "day_of_week/3": bif_Elixir_Calendar_ISO_day_of_week_3,
        "valid_date?/3": bif_Elixir_Calendar_ISO_valid_date_q_3,
        "valid_time?/4": bif_Elixir_Calendar_ISO_valid_time_q_4
      });
      vm.registerBifs("calendar", {
        "universal_time/0": bif_calendar_universal_time_0,
        "local_time/0": bif_calendar_local_time_0,
        "is_leap_year/1": bif_calendar_is_leap_year_1,
        "last_day_of_the_month/2": bif_calendar_last_day_of_the_month_2,
        "day_of_the_week/1": bif_calendar_day_of_the_week_1,
        "day_of_the_week/3": bif_calendar_day_of_the_week_3,
        "valid_date/1": bif_calendar_valid_date_1,
        "valid_date/3": bif_calendar_valid_date_3,
        "date_to_gregorian_days/1": bif_calendar_date_to_gregorian_days_1,
        "date_to_gregorian_days/3": bif_calendar_date_to_gregorian_days_3,
        "gregorian_days_to_date/1": bif_calendar_gregorian_days_to_date_1,
        "datetime_to_gregorian_seconds/1": bif_calendar_datetime_to_gregorian_seconds_1,
        "gregorian_seconds_to_datetime/1": bif_calendar_gregorian_seconds_to_datetime_1
      });
    }
  };
}

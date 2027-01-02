// Ambient ESNext declarations for V8 / Node v26+ & Modern Browser built-ins
// not yet included in TypeScript 5.8 lib.esnext.d.ts.

interface Uint8ArrayToBase64Options {
  alphabet?: "base64" | "base64url";
  omitPadding?: boolean;
}

interface Uint8ArrayFromBase64Options {
  alphabet?: "base64" | "base64url";
  lastChunkHandling?: "loose" | "strict" | "stop-before-partial";
}

interface Uint8Array {
  toBase64(options?: Uint8ArrayToBase64Options): string;
  toHex(): string;
}

interface Uint8ArrayConstructor {
  fromBase64(str: string, options?: Uint8ArrayFromBase64Options): Uint8Array<ArrayBuffer>;
  fromHex(str: string): Uint8Array<ArrayBuffer>;
}

declare namespace Temporal {
  interface PlainDate {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly dayOfWeek: number;
    readonly dayOfYear: number;
    readonly daysInMonth: number;
    readonly daysInYear: number;
    readonly inLeapYear: boolean;
    add(durationLike: Record<string, number>): PlainDate;
    subtract(durationLike: Record<string, number>): PlainDate;
    until(other: PlainDate, options?: { largestUnit?: string }): Duration;
    since(other: PlainDate, options?: { largestUnit?: string }): Duration;
    toString(): string;
  }

  interface PlainTime {
    readonly hour: number;
    readonly minute: number;
    readonly second: number;
    readonly millisecond: number;
    readonly microsecond: number;
    readonly nanosecond: number;
    add(durationLike: Record<string, number>): PlainTime;
    toString(options?: Record<string, unknown>): string;
  }

  interface PlainDateTime {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
    readonly second: number;
    readonly millisecond: number;
    readonly microsecond: number;
    readonly nanosecond: number;
    readonly dayOfWeek: number;
    readonly daysInMonth: number;
    readonly inLeapYear: boolean;
    toZonedDateTime(timeZone: string, options?: { disambiguation?: string }): ZonedDateTime;
    add(durationLike: Record<string, number>): PlainDateTime;
    toString(options?: Record<string, unknown>): string;
  }

  interface Instant {
    readonly epochNanoseconds: bigint;
    readonly epochMilliseconds: number;
    toZonedDateTimeISO(timeZone: string): ZonedDateTime;
    add(durationLike: Record<string, number>): Instant;
    toString(options?: Record<string, unknown>): string;
  }

  interface ZonedDateTime {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
    readonly second: number;
    readonly millisecond: number;
    readonly microsecond: number;
    readonly nanosecond: number;
    readonly epochNanoseconds: bigint;
    readonly epochMilliseconds: number;
    readonly offsetNanoseconds: number;
    readonly offset: string;
    readonly timeZoneId: string;
    readonly dayOfWeek: number;
    readonly daysInMonth: number;
    readonly inLeapYear: boolean;
    toInstant(): Instant;
    withTimeZone(timeZone: string): ZonedDateTime;
    add(durationLike: Record<string, number>): ZonedDateTime;
    toString(options?: Record<string, unknown>): string;
  }

  interface Duration {
    readonly years: number;
    readonly months: number;
    readonly weeks: number;
    readonly days: number;
    readonly hours: number;
    readonly minutes: number;
    readonly seconds: number;
    readonly milliseconds: number;
    readonly microseconds: number;
    readonly nanoseconds: number;
    toString(): string;
  }

  const PlainDate: {
    from(item: string | Record<string, number>): PlainDate;
    compare(a: PlainDate, b: PlainDate): number;
  };

  const PlainTime: {
    from(item: string | Record<string, number>): PlainTime;
    compare(a: PlainTime, b: PlainTime): number;
  };

  const PlainDateTime: {
    from(item: string | Record<string, number>): PlainDateTime;
    compare(a: PlainDateTime, b: PlainDateTime): number;
  };

  const Instant: {
    from(item: string): Instant;
    fromEpochNanoseconds(ns: bigint): Instant;
    fromEpochMilliseconds(ms: number): Instant;
    compare(a: Instant, b: Instant): number;
  };

  const ZonedDateTime: {
    from(item: string | Record<string, unknown>): ZonedDateTime;
    compare(a: ZonedDateTime, b: ZonedDateTime): number;
  };

  const Now: {
    instant(): Instant;
    plainDateISO(timeZone?: string): PlainDate;
    plainTimeISO(timeZone?: string): PlainTime;
    plainDateTimeISO(timeZone?: string): PlainDateTime;
    zonedDateTimeISO(timeZone?: string): ZonedDateTime;
  };
}

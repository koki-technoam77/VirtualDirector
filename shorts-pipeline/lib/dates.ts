// Groups: 1 year, 3 month, 4 day, 5 hour, 7 minute, 8 second, 9 fraction, 10 offset.
// Accepts both extended (2026-12-05T12:00:00Z) and basic (20261205T120000Z) formats.
const ISO_8601 =
  /^(\d{4})(-?)(\d{2})\2(\d{2})(?:T(\d{2})(?:(:?)(\d{2})(?:\6(\d{2})(?:[.,](\d+))?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/;
const MAX_HOUR = 23;
const MAX_MINUTE_OR_SECOND = 59;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MS_DIGITS = 3;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Strict ISO 8601 parse. Date-times without an offset are read as UTC.
// Returns NaN for malformed input or impossible calendar dates (e.g. 2026-02-30).
export function parseIsoDate(value: unknown): number {
  if (typeof value !== "string") return Number.NaN;
  const m = ISO_8601.exec(value);
  if (!m) return Number.NaN;
  const year = Number(m[1]);
  const month = Number(m[3]);
  const day = Number(m[4]);
  const hour = Number(m[5] ?? 0);
  const minute = Number(m[7] ?? 0);
  const second = Number(m[8] ?? 0);
  if (month < 1 || month > 12) return Number.NaN;
  if (day < 1 || day > daysInMonth(year, month)) return Number.NaN;
  if (hour > MAX_HOUR || minute > MAX_MINUTE_OR_SECOND || second > MAX_MINUTE_OR_SECOND) {
    return Number.NaN;
  }
  const frac = m[9] ?? "";
  const msPart = Number(frac.slice(0, MS_DIGITS).padEnd(MS_DIGITS, "0"));
  let offsetMinutes = 0;
  const off = m[10];
  if (off && off !== "Z") {
    const digits = off.slice(1).replace(":", "");
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2) || 0);
    if (oh > MAX_HOUR || om > MAX_MINUTE_OR_SECOND) return Number.NaN;
    const sign = off[0] === "-" ? -1 : 1;
    offsetMinutes = sign * (oh * MINUTES_PER_HOUR + om);
  }
  return Date.UTC(year, month - 1, day, hour, minute, second, msPart) - offsetMinutes * MS_PER_MINUTE;
}

export function formatPublishedDate(iso: string): string {
  return new Date(parseIsoDate(iso)).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

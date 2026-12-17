/** Dates and times in the time zone of the business, whatever the device is set to. */

const partsIn = (instant: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
};

/** "2026-12-20T09:00" in a time zone, as an exact instant. */
export function toInstant(local: string, timeZone: string): string {
  const wall = Date.parse(`${local}Z`);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local) || Number.isNaN(wall)) throw new Error("Choose a date and time.");
  // Two passes settle the offset when the clock changes near this time.
  let guess = wall;
  for (let i = 0; i < 2; i++) guess = wall - (partsIn(new Date(guess), timeZone) - guess);
  return new Date(guess).toISOString();
}

/** The value a datetime-local input expects. */
export const toLocalInput = (instant: string | Date, timeZone: string) =>
  new Date(partsIn(new Date(instant), timeZone)).toISOString().slice(0, 16);

export const dayKey = (instant: string | Date, timeZone: string) => toLocalInput(instant, timeZone).slice(0, 10);

/** Every day shown for a month, from Monday to Sunday in whole weeks. */
export function monthDays(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  const start = first.getTime() - ((first.getUTCDay() + 6) % 7) * 864e5;
  const end = last.getTime() + ((7 - last.getUTCDay()) % 7) * 864e5;
  const days: string[] = [];
  for (let day = start; day <= end; day += 864e5) days.push(new Date(day).toISOString().slice(0, 10));
  return days;
}

export const showDateTime = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-PH", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));

export const showTime = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-PH", { timeZone, timeStyle: "short" }).format(new Date(instant));

/** "2026-12-31" and 1 give "2027-01-01". */
export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day) + count * 864e5).toISOString().slice(0, 10);

import { expect, test } from "vitest";
import { dayKey, monthDays, toInstant } from "@/lib/time";

test("a local time is read in the business time zone", () => {
  expect(toInstant("2026-12-20T09:00", "Asia/Manila")).toBe("2026-12-20T01:00:00.000Z");
});

test("daylight saving is respected on both sides of the change", () => {
  expect(toInstant("2026-03-07T09:00", "America/New_York")).toBe("2026-03-07T14:00:00.000Z");
  expect(toInstant("2026-03-08T09:00", "America/New_York")).toBe("2026-03-08T13:00:00.000Z");
});

test("an unreadable time is refused", () => {
  expect(() => toInstant("", "Asia/Manila")).toThrow("Choose a date and time.");
});

test("a late evening in UTC belongs to the next day in Manila", () => {
  expect(dayKey("2026-12-19T17:00:00Z", "Asia/Manila")).toBe("2026-12-20");
});

test("a month fills whole weeks starting on Monday", () => {
  const days = monthDays(2026, 12);
  expect(days[0]).toBe("2026-11-30");
  expect(days.at(-1)).toBe("2027-01-03");
  expect(days.length % 7).toBe(0);
});

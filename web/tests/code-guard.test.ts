import { expect, test, vi } from "vitest";
import {
  cancelSend,
  forgetCodes,
  isLockedOut,
  MAX_WRONG_CODES,
  noteWrongCode,
  refundAttempt,
  reserveAttempt,
  SEND_COOLDOWN_MS,
  startSend,
} from "@/lib/server/code-guard";

test("an email is locked after the fifth wrong code, not before", () => {
  const email = "lock@example.test";
  for (let i = 0; i < MAX_WRONG_CODES - 1; i++) noteWrongCode(email);
  expect(isLockedOut(email)).toBe(false);
  noteWrongCode(email);
  expect(isLockedOut(email)).toBe(true);
});

test("forgetting an email unlocks it", () => {
  const email = "forget@example.test";
  for (let i = 0; i < MAX_WRONG_CODES; i++) noteWrongCode(email);
  forgetCodes(email);
  expect(isLockedOut(email)).toBe(false);
});

test("emails are counted separately", () => {
  for (let i = 0; i < MAX_WRONG_CODES; i++) noteWrongCode("a@example.test");
  expect(isLockedOut("b@example.test")).toBe(false);
});

test("entries expire after an hour and the count starts again", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const email = "old@example.test";
    for (let i = 0; i < MAX_WRONG_CODES; i++) noteWrongCode(email);
    expect(isLockedOut(email)).toBe(true);
    vi.setSystemTime(new Date("2026-01-01T01:00:01Z"));
    expect(isLockedOut(email)).toBe(false);
    // Another email's wrong code sweeps the stale entry, so the count restarts at one.
    noteWrongCode("other@example.test");
    for (let i = 0; i < MAX_WRONG_CODES - 1; i++) noteWrongCode(email);
    expect(isLockedOut(email)).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test("an attempt is reserved up front and refused once five are reserved", () => {
  const email = "reserve@example.test";
  for (let i = 0; i < MAX_WRONG_CODES; i++) expect(reserveAttempt(email)).toBe(true);
  expect(reserveAttempt(email)).toBe(false);
  refundAttempt(email);
  expect(isLockedOut(email)).toBe(false);
  expect(reserveAttempt(email)).toBe(true);
});

test("refunding an email with nothing counted is harmless", () => {
  refundAttempt("never@example.test");
  expect(isLockedOut("never@example.test")).toBe(false);
});

test("a send starts a one minute wait for that email only", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    expect(startSend("wait@example.test")).toBe(true);
    expect(startSend("wait@example.test")).toBe(false);
    expect(startSend("else@example.test")).toBe(true);
    vi.setSystemTime(new Date(Date.parse("2026-01-01T00:00:00Z") + SEND_COOLDOWN_MS));
    expect(startSend("wait@example.test")).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test("a cancelled send does not hold the email", () => {
  expect(startSend("cancel@example.test")).toBe(true);
  cancelSend("cancel@example.test");
  expect(startSend("cancel@example.test")).toBe(true);
});

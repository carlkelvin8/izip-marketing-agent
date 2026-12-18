import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clearToasts, dismissToast, listToasts, showToast, subscribeToasts } from "@/lib/toasts";

beforeEach(() => {
  vi.useFakeTimers();
  clearToasts();
});
afterEach(() => vi.useRealTimers());

test("a toast shows, then goes away by itself after five seconds", () => {
  showToast("Post saved.");
  expect(listToasts().map((t) => t.message)).toEqual(["Post saved."]);
  vi.advanceTimersByTime(4_999);
  expect(listToasts()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(listToasts()).toHaveLength(0);
});

test("an error stays until it is closed", () => {
  const id = showToast("Could not save.", { tone: "bad" });
  vi.advanceTimersByTime(60_000);
  expect(listToasts()).toHaveLength(1);
  dismissToast(id);
  expect(listToasts()).toHaveLength(0);
});

test("only the three newest toasts are kept", () => {
  for (const n of [1, 2, 3, 4]) showToast(`Toast ${n}`);
  expect(listToasts().map((t) => t.message)).toEqual(["Toast 2", "Toast 3", "Toast 4"]);
});

test("a toast can carry a link", () => {
  showToast("Approved.", { href: "/app/x/content", linkText: "View" });
  expect(listToasts()[0]).toMatchObject({ href: "/app/x/content", linkText: "View", tone: "good" });
});

test("listeners hear every change and can stop listening", () => {
  const heard: number[] = [];
  const stop = subscribeToasts(() => heard.push(listToasts().length));
  const id = showToast("One");
  dismissToast(id);
  stop();
  showToast("Two");
  expect(heard).toEqual([1, 0]);
});

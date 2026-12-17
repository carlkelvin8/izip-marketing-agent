import { afterEach, expect, test, vi } from "vitest";
import { isSameOrigin, refreshOnce } from "@/lib/server/auth";

const request = (headers: Record<string, string>) => new Request("http://app.test/api", { method: "POST", headers });
afterEach(() => vi.unstubAllGlobals());

test("only requests made by our own pages may change data", () => {
  expect(isSameOrigin(request({ "sec-fetch-site": "same-origin" }))).toBe(true);
  expect(isSameOrigin(request({ "sec-fetch-site": "same-site", origin: "http://app.test", host: "app.test" }))).toBe(
    false,
  );
  expect(isSameOrigin(request({ "sec-fetch-site": "cross-site" }))).toBe(false);
  expect(isSameOrigin(request({ origin: "http://app.test", host: "app.test" }))).toBe(true);
  expect(isSameOrigin(request({ origin: "http://evil.test", host: "app.test" }))).toBe(false);
  expect(isSameOrigin(request({ host: "app.test" }))).toBe(false);
});

test("requests that arrive together spend a refresh token once", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ access_token: "a", refresh_token: "b", expires_in: 3600, user: { id: "1", email: "a@b.test" } }),
  );
  vi.stubGlobal("fetch", fetcher);
  const [first, second] = await Promise.all([refreshOnce("old"), refreshOnce("old")]);
  expect(first).toEqual(second);
  expect((await refreshOnce("old"))?.access_token).toBe("a");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a refused refresh token ends the session, an outage does not", async () => {
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 400 }));
  expect(await refreshOnce("revoked")).toBeNull();
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 503 }));
  await expect(refreshOnce("during-outage")).rejects.toThrow();
});

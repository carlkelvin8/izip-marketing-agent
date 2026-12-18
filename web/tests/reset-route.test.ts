import { afterEach, beforeEach, expect, test, vi } from "vitest";

const jar = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn(), get: vi.fn(), has: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));

import { POST } from "@/app/api/auth/[action]/route";

const session = { access_token: "acc", refresh_token: "ref", expires_in: 3600, user: { id: "1", email: "a@b.test" } };
type Call = { path: string; search: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let routes: Record<string, () => Response>;

const call = (action: string, body: unknown, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) =>
  POST(new Request(`http://app.test/api/auth/${action}`, { method: "POST", headers, body: JSON.stringify(body) }), {
    params: Promise.resolve({ action }),
  });
const reset = (email: string, code: string, password = "newpassword1") => call("reset", { email, code, password });
/** recover waits out a time floor, so the fake clock is moved on until it answers. */
async function recover(email: unknown) {
  let done = false;
  const answer = call("recover", { email }).finally(() => {
    done = true;
  });
  for (let i = 0; i < 100 && !done; i++) await vi.advanceTimersByTimeAsync(100);
  return answer;
}
const message = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;
const WRONG = "That code is wrong or has expired. Ask for a new one.";
const WAIT = "Wait a minute before asking for another code.";
const REFUSED =
  "That password was refused. It may be too common or found in a leak. Choose another and ask for a new code.";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  calls = [];
  routes = {
    "/verify": () => Response.json(session),
    "/user": () => Response.json({}),
    "/logout": () => new Response(null, { status: 204 }),
    "/recover": () => Response.json({}),
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { pathname: path, search } = new URL(url);
    calls.push({
      path,
      search,
      method: init.method as string,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    return routes[path]?.() ?? new Response(null, { status: 404 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("a wrong code is refused with the exact copy and sets no cookie", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  const res = await reset("wrong@example.test", "000000");
  expect(res.status).toBe(400);
  expect(await message(res)).toBe(WRONG);
  expect(jar.set).not.toHaveBeenCalled();
});

test("the sixth try is answered 429 without calling the auth service", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 5; i++) expect((await reset("six@example.test", "000000")).status).toBe(400);
  calls = [];
  const res = await reset("six@example.test", "123456");
  expect(res.status).toBe(429);
  expect(await message(res)).toBe("Too many wrong codes. Ask for a new one.");
  expect(calls).toHaveLength(0);
});

test("a new code request clears the wrong-code count", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 5; i++) await reset("again@example.test", "000000");
  expect((await recover("again@example.test")).status).toBe(200);
  expect((await reset("again@example.test", "000000")).status).toBe(400);
});

test("the right code changes the password, signs out other devices and saves the session", async () => {
  const res = await reset("ok@example.test", "123456", "brand-new-pass");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(calls.map((c) => c.path)).toEqual(["/verify", "/user", "/logout"]);
  expect(calls[2]?.search).toBe("?scope=others");
  expect(calls[1]).toMatchObject({ method: "PUT", body: { password: "brand-new-pass" } });
  expect(calls[1]?.headers.Authorization).toBe("Bearer acc");
  expect(calls[2]?.headers.Authorization).toBe("Bearer acc");
  expect(jar.set).toHaveBeenCalledTimes(2);
});

test("a failed sign out of other devices does not fail the reset", async () => {
  routes["/logout"] = () => Response.json({}, { status: 500 });
  expect((await reset("lo@example.test", "123456")).status).toBe(200);
  expect(jar.set).toHaveBeenCalledTimes(2);
});

test("email case and spaces, and spaces inside the code, are normalised", async () => {
  await reset(" Ana@Example.test ", "123 456");
  expect(calls[0]).toMatchObject({
    path: "/verify",
    body: { type: "recovery", email: "ana@example.test", token: "123456" },
  });
});

test("the wrong-code count is shared between spellings of one email", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 5; i++) await reset(i % 2 ? " CASE@example.test" : "case@Example.test ", "000000");
  expect((await reset("case@example.test", "123456")).status).toBe(429);
});

test("an unknown email gets the same wrong-or-expired message", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  const res = await reset("nobody@example.test", "123456");
  expect(res.status).toBe(400);
  expect(await message(res)).toBe(WRONG);
});

test("a code that is not six digits is refused before any call", async () => {
  for (const code of ["12345", "1234567", "12a456", ""]) expect((await reset("v@example.test", code)).status).toBe(422);
  expect((await reset("v@example.test", "123456", "short")).status).toBe(422);
  expect((await reset("v@example.test", "123456", "x".repeat(201))).status).toBe(422);
  expect(calls).toHaveLength(0);
});

test("the auth service failing after verify gives 503 and saves no session", async () => {
  routes["/user"] = () => Response.json({}, { status: 503 });
  const res = await reset("down@example.test", "123456");
  expect(res.status).toBe(503);
  expect(jar.set).not.toHaveBeenCalled();
});

test("the auth service being unreachable gives 503", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("down");
  });
  expect((await reset("net@example.test", "123456")).status).toBe(503);
});

test("recover answers the same for an unknown email", async () => {
  const res = await recover(" Nobody@Example.test ");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ sent: true });
  expect(calls[0]).toMatchObject({ path: "/recover", body: { email: "nobody@example.test" } });
});

test("recover reports only a network failure: an upstream rate limit or error looks like a sent code", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  routes["/recover"] = () => Response.json({ error_code: "over_email_send_rate_limit" }, { status: 429 });
  const limited = await recover("limited@example.test");
  expect(limited.status).toBe(200);
  expect(await limited.json()).toEqual({ sent: true });
  expect(warn).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(warn.mock.calls)).not.toContain("limited@example.test");
  routes["/recover"] = () => Response.json({}, { status: 500 });
  const failed = await recover("outage@example.test");
  expect(failed.status).toBe(200);
  expect(await failed.json()).toEqual({ sent: true });
  expect(warn).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(warn.mock.calls)).not.toContain("outage@example.test");
  routes["/recover"] = () => Response.json({ error_code: "user_not_found" }, { status: 404 });
  expect((await recover("missing@example.test")).status).toBe(200);
});

test("an upstream rate limit does not clear the wrong-code count", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 5; i++) await reset("held@example.test", "000000");
  routes["/recover"] = () => Response.json({}, { status: 429 });
  expect((await recover("held@example.test")).status).toBe(200);
  expect((await reset("held@example.test", "123456")).status).toBe(429);
});

test("a second send within a minute is refused the same way for any email, without calling upstream", async () => {
  routes["/recover"] = () => Response.json({});
  const answers = [];
  for (const email of ["known@example.test", "unknown@example.test"]) {
    expect((await recover(email)).status).toBe(200);
    calls = [];
    const started = Date.now();
    const res = await call("recover", { email: email.toUpperCase() });
    expect(Date.now() - started).toBeLessThan(100);
    expect(calls).toHaveLength(0);
    answers.push({ status: res.status, body: await res.json() });
  }
  expect(answers[0]).toEqual({ status: 429, body: { error: expect.objectContaining({ message: WAIT }) } });
  expect(answers[1]).toEqual(answers[0]);
});

test("a send is allowed again after a minute", async () => {
  expect((await recover("later@example.test")).status).toBe(200);
  await vi.advanceTimersByTimeAsync(57_000);
  expect((await call("recover", { email: "later@example.test" })).status).toBe(429);
  await vi.advanceTimersByTimeAsync(1_500);
  calls = [];
  expect((await recover("later@example.test")).status).toBe(200);
  expect(calls).toHaveLength(1);
});

test("an upstream error keeps the wait like a sent code", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  routes["/recover"] = () => Response.json({}, { status: 500 });
  expect((await recover("erred@example.test")).status).toBe(200);
  calls = [];
  routes["/recover"] = () => Response.json({});
  expect((await call("recover", { email: "erred@example.test" })).status).toBe(429);
  expect(calls).toHaveLength(0);
});

test("a network failure gives 503 and does not start the wait, so the user can try again", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("down");
  });
  expect((await recover("retry@example.test")).status).toBe(503);
  vi.stubGlobal("fetch", async () => Response.json({}));
  expect((await recover("retry@example.test")).status).toBe(200);
});

test("recover takes at least the time floor however fast the auth service is", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  for (const [email, upstream, status] of [
    ["fast@example.test", () => Response.json({}), 200],
    ["fastdown@example.test", () => Response.json({}, { status: 500 }), 200],
  ] as const) {
    routes["/recover"] = upstream;
    let done = false;
    const answer = call("recover", { email }).finally(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1_400);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
    expect((await answer).status).toBe(status);
  }
});

test("a bad email is refused at once, without the time floor", async () => {
  const started = Date.now();
  expect((await call("recover", { email: "nope" })).status).toBe(422);
  expect(Date.now() - started).toBeLessThan(100);
});

test("parallel resets cannot make more than five verify calls for one email", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  const answers = await Promise.all(Array.from({ length: 10 }, () => reset("burst@example.test", "000000")));
  const verifies = calls.filter((c) => c.path === "/verify").length;
  expect(verifies).toBeLessThanOrEqual(5);
  expect(answers.filter((r) => r.status === 400)).toHaveLength(verifies);
  expect(answers.filter((r) => r.status === 429)).toHaveLength(10 - verifies);
});

test("the same password as before still counts as a successful reset", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 4; i++) await reset("same@example.test", "000000");
  routes["/verify"] = () => Response.json(session);
  routes["/user"] = () => Response.json({ error_code: "same_password" }, { status: 422 });
  const res = await reset("same@example.test", "123456");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(calls.at(-1)).toMatchObject({ path: "/logout", search: "?scope=others" });
  expect(jar.set).toHaveBeenCalledTimes(2);
  // The count was cleared, so five more wrong codes are allowed before the lock.
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 5; i++) expect((await reset("same@example.test", "000000")).status).toBe(400);
});

test("a refused password after a good code explains itself and is not a wrong code", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 4; i++) await reset("weak@example.test", "000000");
  routes["/verify"] = () => Response.json(session);
  routes["/user"] = () => Response.json({ error_code: "weak_password" }, { status: 422 });
  const res = await reset("weak@example.test", "123456");
  expect(res.status).toBe(422);
  expect(await message(res)).toBe(REFUSED);
  expect(jar.set).not.toHaveBeenCalled();
  expect(calls.some((c) => c.path === "/logout")).toBe(false);
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  expect((await reset("weak@example.test", "000000")).status).toBe(400);
  expect((await reset("weak@example.test", "000000")).status).toBe(429);
});

test("a verify that succeeds does not use up an attempt", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 4; i++) await reset("refund@example.test", "000000");
  routes["/verify"] = () => Response.json(session);
  routes["/user"] = () => Response.json({}, { status: 503 });
  expect((await reset("refund@example.test", "123456")).status).toBe(503);
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  expect((await reset("refund@example.test", "000000")).status).toBe(400);
});

test("recover refuses a bad email", async () => {
  expect((await recover(5)).status).toBe(422);
  expect((await recover("x".repeat(255))).status).toBe(422);
});

test("cross-site requests are refused", async () => {
  expect((await call("reset", {}, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await call("recover", {}, { "sec-fetch-site": "cross-site" })).status).toBe(403);
});

test("a verify outage gives 503 and does not count as a wrong code", async () => {
  routes["/verify"] = () => Response.json({}, { status: 503 });
  for (let i = 0; i < 6; i++) expect((await reset("outage@example.test", "123456")).status).toBe(503);
  expect(calls.filter((c) => c.path === "/verify")).toHaveLength(6);
});

test("a verify rate limit passes through as 429", async () => {
  routes["/verify"] = () => Response.json({ error_code: "over_request_rate_limit" }, { status: 429 });
  for (let i = 0; i < 6; i++) expect((await reset("rate@example.test", "123456")).status).toBe(429);
  expect(calls.filter((c) => c.path === "/verify")).toHaveLength(6);
});

test("a failed recover does not clear the wrong-code count", async () => {
  routes["/verify"] = () => Response.json({ error_code: "otp_expired" }, { status: 403 });
  for (let i = 0; i < 5; i++) await reset("keep@example.test", "000000");
  routes["/recover"] = () => Response.json({ error_code: "user_not_found" }, { status: 404 });
  expect((await recover("keep@example.test")).status).toBe(200);
  expect((await reset("keep@example.test", "123456")).status).toBe(429);
});

test("a malformed email is refused with 422 in both routes", async () => {
  for (const email of ["abc", "a@b", "a@", "@b.test", "a b@c.test"]) {
    expect((await call("recover", { email })).status).toBe(422);
    expect((await reset(email, "123456")).status).toBe(422);
  }
  expect(calls).toHaveLength(0);
});

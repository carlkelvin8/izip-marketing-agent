/** Server only. Tokens live in httpOnly cookies; code in the browser never sees them. */
import "server-only";
import { cookies } from "next/headers";

const ACCESS = "izip_access";
const REFRESH = "izip_refresh";

export type Session = { access_token: string; refresh_token: string; expires_in: number };

export function env(name: "API_URL" | "AUTH_URL"): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value.replace(/\/$/, "");
}

/** Supabase Auth, or the local development server that speaks the same protocol. */
export function callAuth(
  path: string,
  body: unknown,
  token?: string,
  method: "POST" | "PUT" = "POST",
): Promise<Response> {
  const key = process.env.AUTH_API_KEY;
  return fetch(`${env("AUTH_URL")}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { apikey: key } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
}

/** Cross-site request protection for everything that changes data. Browsers do not let pages forge these headers. */
export function isSameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  try {
    return origin !== null && new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

/** Refresh tokens work once, so requests that arrive together share one refresh. */
const refreshing = new Map<string, Promise<Session | null>>();

export function refreshOnce(token: string): Promise<Session | null> {
  const running = refreshing.get(token);
  if (running) return running;
  const started = (async () => {
    const response = await callAuth("/token?grant_type=refresh_token", { refresh_token: token });
    if (response.ok) return (await response.json()) as Session;
    if (response.status >= 500 || response.status === 429) throw new Error("sign in service unavailable");
    return null;
  })();
  refreshing.set(token, started);
  const forget = () => refreshing.delete(token);
  started.then(() => setTimeout(forget, 10_000).unref(), forget);
  return started;
}

const options = { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" } as const;

export async function saveSession(session: Session) {
  const jar = await cookies();
  jar.set(ACCESS, session.access_token, { ...options, maxAge: Math.max(session.expires_in - 30, 1) });
  jar.set(REFRESH, session.refresh_token, { ...options, maxAge: 60 * 60 * 24 * 30 });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(ACCESS);
  jar.delete(REFRESH);
}

/** A usable access token, refreshed when needed. Call from route handlers only, because it may set cookies. */
export async function accessToken(): Promise<string | null> {
  const jar = await cookies();
  const access = jar.get(ACCESS)?.value;
  if (access) return access;
  const refresh = jar.get(REFRESH)?.value;
  if (!refresh) return null;
  const session = await refreshOnce(refresh);
  if (session) await saveSession(session);
  else await clearSession();
  return session?.access_token ?? null;
}

/** Only decides which page to show. The API checks the token itself on every request. */
export async function hasSession() {
  const jar = await cookies();
  return jar.has(ACCESS) || jar.has(REFRESH);
}

export const problem = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

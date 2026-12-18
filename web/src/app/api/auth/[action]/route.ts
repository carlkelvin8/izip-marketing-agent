import {
  accessToken,
  callAuth,
  clearSession,
  isSameOrigin,
  problem,
  saveSession,
  type Session,
} from "@/lib/server/auth";
import { cancelSend, forgetCodes, refundAttempt, reserveAttempt, startSend } from "@/lib/server/code-guard";

const MESSAGES = {
  invalid_credentials: "That email and password do not match.",
  user_already_exists: "That email already has an account. Sign in instead.",
  email_exists: "That email already has an account. Sign in instead.",
  weak_password: "Use a longer password, at least 8 characters.",
  email_not_confirmed: "Confirm your email first. The link is in your inbox.",
  email_address_invalid: "Enter a valid email address.",
  validation_failed: "Enter a valid email address.",
  over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
  over_email_send_rate_limit: "Too many attempts. Wait a minute and try again.",
  otp_expired: "That code is wrong or has expired. Ask for a new one.",
} as const;

const UNAVAILABLE = "Password reset is not available right now. Please try again.";
const WAIT_TO_SEND = "Wait a minute before asking for another code.";
const PASSWORD_REFUSED =
  "That password was refused. It may be too common or found in a leak. Choose another and ask for a new code.";
// Every answer that depends on the auth service takes at least this long, so its speed does not show who has an account.
const RECOVER_FLOOR_MS = 1500;
const validEmail = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const normalise = (email: string) => email.trim().toLowerCase();
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

async function askForCode(address: string): Promise<Response> {
  let response: Response;
  try {
    response = await callAuth("/recover", { email: address });
  } catch {
    cancelSend(address);
    return problem(503, "auth_unavailable", UNAVAILABLE);
  }
  // Supabase limits and sends email only for real accounts, so passing its 429 or a failed send on would tell
  // who has one. Both look like a sent code, and the wait stays. Only a network failure (above) is reported.
  if (response.status === 429) console.warn("auth recover: the auth service refused a send with a rate limit");
  if (response.status >= 500) console.warn(`auth recover: the auth service failed a send (${response.status})`);
  // Only a code that was really sent starts a fresh count.
  if (response.ok) forgetCodes(address);
  return Response.json({ sent: true });
}

async function recover(request: Request) {
  const started = Date.now();
  const body: unknown = await request.json().catch(() => null);
  const { email } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== "string" || !validEmail(email))
    return problem(422, "validation_error", MESSAGES.validation_failed);
  const address = normalise(email);
  // Checked before the auth service is asked, so the answer is the same whether or not the email has an account.
  if (!startSend(address)) return problem(429, "send_cooldown", WAIT_TO_SEND);
  const answer = await askForCode(address);
  await pause(started + RECOVER_FLOOR_MS - Date.now());
  return answer;
}

async function reset(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const { email, code, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== "string" || !validEmail(email) || typeof code !== "string")
    return problem(422, "validation_error", "Enter your email and the 6-digit code.");
  const digits = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return problem(422, "validation_error", "Enter the 6-digit code.");
  if (typeof password !== "string" || password.length < 8 || password.length > 200)
    return problem(422, "weak_password", MESSAGES.weak_password);

  const address = normalise(email);
  // Counted before the code is checked, so parallel requests cannot get past five; given back if it was not a wrong code.
  if (!reserveAttempt(address)) return problem(429, "too_many_codes", "Too many wrong codes. Ask for a new one.");

  let verified: Response;
  try {
    verified = await callAuth("/verify", { type: "recovery", email: address, token: digits });
  } catch {
    refundAttempt(address);
    return problem(503, "auth_unavailable", UNAVAILABLE);
  }
  if (!verified.ok && verified.status !== 429 && verified.status < 500)
    return problem(400, "invalid_code", MESSAGES.otp_expired);
  refundAttempt(address);
  if (verified.status === 429) return problem(429, "over_request_rate_limit", MESSAGES.over_request_rate_limit);
  if (!verified.ok) return problem(503, "auth_unavailable", UNAVAILABLE);

  try {
    const session = (await verified.json().catch(() => null)) as Session | null;
    if (!session?.access_token) return problem(503, "auth_unavailable", UNAVAILABLE);

    const changed = await callAuth("/user", { password }, session.access_token, "PUT");
    if (!changed.ok) {
      const data = (await changed.json().catch(() => ({}))) as { error_code?: string };
      // The code proved who this is, and the password is what they asked for, so an unchanged password is fine.
      const unchanged = changed.status === 422 && data.error_code === "same_password";
      if (!unchanged && changed.status === 422) return problem(422, "password_refused", PASSWORD_REFUSED);
      if (!unchanged) return problem(503, "auth_unavailable", UNAVAILABLE);
    }
    // Other devices must stop working with the old password. A failure here does not undo the change.
    await callAuth("/logout?scope=others", {}, session.access_token).catch(() => undefined);
    await saveSession(session);
  } catch {
    return problem(503, "auth_unavailable", UNAVAILABLE);
  }
  forgetCodes(address);
  return Response.json({ ok: true });
}

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!isSameOrigin(request)) return problem(403, "forbidden", "This request did not come from this site.");
  const { action } = await params;

  if (action === "logout") {
    try {
      const token = await accessToken();
      if (token) await callAuth("/logout", {}, token);
    } catch {
      // The cookies are cleared either way, which signs this browser out.
    }
    await clearSession();
    return Response.json({ ok: true });
  }
  if (action === "recover") return recover(request);
  if (action === "reset") return reset(request);
  if (action !== "login" && action !== "register") return problem(404, "not_found", "Not found.");

  const body: unknown = await request.json().catch(() => null);
  const { email, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string" || email.length > 254 || password.length > 200)
    return problem(422, "validation_error", "Enter your email and password.");
  if (action === "register" && password.length < 8)
    return problem(422, "weak_password", "Use a longer password, at least 8 characters.");

  let response: Response;
  try {
    response = await callAuth(action === "login" ? "/token?grant_type=password" : "/signup", {
      email: email.trim(),
      password,
    });
  } catch {
    return problem(503, "auth_unavailable", "Sign in is not available right now. Please try again.");
  }
  const data = (await response.json().catch(() => ({}))) as Partial<Session> & { error_code?: string };
  if (!response.ok) {
    const known = (MESSAGES as Record<string, string | undefined>)[data.error_code ?? ""];
    return problem(
      known ? response.status : 502,
      data.error_code ?? "auth_error",
      known ?? "Sign in failed. Please try again.",
    );
  }
  // Supabase sends no session until the email address is confirmed.
  if (!data.access_token) return Response.json({ needsConfirmation: true });
  await saveSession(data as Session);
  return Response.json({ needsConfirmation: false });
}

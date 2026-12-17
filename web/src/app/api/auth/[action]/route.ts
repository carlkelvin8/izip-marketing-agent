import {
  accessToken,
  callAuth,
  clearSession,
  isSameOrigin,
  problem,
  saveSession,
  type Session,
} from "@/lib/server/auth";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password do not match.",
  user_already_exists: "That email already has an account. Sign in instead.",
  email_exists: "That email already has an account. Sign in instead.",
  weak_password: "Use a longer password, at least 8 characters.",
  email_not_confirmed: "Confirm your email first. The link is in your inbox.",
  email_address_invalid: "Enter a valid email address.",
  validation_failed: "Enter a valid email address.",
  over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
  over_email_send_rate_limit: "Too many attempts. Wait a minute and try again.",
};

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
    const known = MESSAGES[data.error_code ?? ""];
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

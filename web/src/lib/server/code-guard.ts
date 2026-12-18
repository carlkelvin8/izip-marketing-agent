/**
 * Server only. Counts reset-code attempts per email so a 6-digit code cannot be guessed,
 * and spaces out code emails so a send cannot be used to find out who has an account.
 */
import "server-only";

export const MAX_WRONG_CODES = 5;
export const SEND_COOLDOWN_MS = 60 * 1000;
const KEEP_MS = 60 * 60 * 1000;

const wrong = new Map<string, { count: number; at: number }>();
const sends = new Map<string, number>();

function live(email: string) {
  const entry = wrong.get(email);
  if (entry && Date.now() - entry.at > KEEP_MS) {
    wrong.delete(email);
    return undefined;
  }
  return entry;
}

export function isLockedOut(email: string): boolean {
  return (live(email)?.count ?? 0) >= MAX_WRONG_CODES;
}

export function noteWrongCode(email: string): void {
  // Entries for emails that never come back would otherwise stay forever.
  const now = Date.now();
  for (const [key, entry] of wrong) if (now - entry.at > KEEP_MS) wrong.delete(key);
  wrong.set(email, { count: (live(email)?.count ?? 0) + 1, at: Date.now() });
}

/**
 * Counts an attempt before the code is checked, so requests sent in parallel cannot all get through.
 * Returns false when the email is locked. Call refundAttempt when the attempt turns out not to be a wrong code.
 */
export function reserveAttempt(email: string): boolean {
  if (isLockedOut(email)) return false;
  noteWrongCode(email);
  return true;
}

export function refundAttempt(email: string): void {
  const entry = live(email);
  if (!entry) return;
  if (entry.count <= 1) wrong.delete(email);
  else entry.count -= 1;
}

export function forgetCodes(email: string): void {
  wrong.delete(email);
}

/** Returns false when a code was asked for this email in the last minute, whether or not it has an account. */
export function startSend(email: string): boolean {
  const now = Date.now();
  // Like the wrong-code map, old entries are swept so the map stays small.
  for (const [key, at] of sends) if (now - at >= SEND_COOLDOWN_MS) sends.delete(key);
  if (sends.has(email)) return false;
  sends.set(email, now);
  return true;
}

/** Lifts the wait after a send that failed for everyone alike: the auth service could not be reached. */
export function cancelSend(email: string): void {
  sends.delete(email);
}

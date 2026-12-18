"use client";

import { Check, Eye, EyeOff, KeyRound, LockKeyhole, Mail } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { leaveTo, send, useAction } from "@/lib/api";
import s from "./auth.module.css";
import { Button, ErrorNote, Field, Notice } from "./ui";

const MIN_PASSWORD = 8;
const RESEND_SECONDS = 60;

/** Forgot password in two steps: ask for a 6-digit code by email, then use it to set a new password. */
export function ResetForm() {
  const { busy, error, run, clear } = useAction();
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const moveFocus = useRef(false);
  const [email, setEmail] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [shown, setShown] = useState(false);
  const [length, setLength] = useState(0);
  const longEnough = length >= MIN_PASSWORD;

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  // Focus follows the step: the Code field on step 2, the Email field when going back.
  // A new code on step 2 focuses the Code field directly in ask(), since the step does not change.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (email === null ? emailInput : codeInput).current?.focus();
  }, [email]);

  const ask = async (address: string) => {
    setSent(false);
    const ok = await run(async () => {
      await send("POST", "auth/recover", { email: address });
      setSent(true);
      setWait(RESEND_SECONDS);
      const code = codeInput.current;
      if (code) {
        // "Send a new code" is about to be disabled, so focus must not stay on it.
        code.value = "";
        code.focus();
      } else {
        moveFocus.current = true;
        setEmail(address);
      }
    });
    return ok;
  };

  const askSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { email: address } = Object.fromEntries(new FormData(event.currentTarget));
    void ask(String(address).trim());
  };

  const resetSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { code, password } = Object.fromEntries(new FormData(event.currentTarget));
    const digits = String(code).replace(/ /g, "");
    setSent(false);
    void run(async () => {
      if (!/^\d{6}$/.test(digits)) throw new Error("Enter the 6-digit code from your email.");
      await send("POST", "auth/reset", { email, code: digits, password });
      leaveTo("/app");
    });
  };

  const useAnother = () => {
    moveFocus.current = true;
    clear();
    setEmail(null);
    setSent(false);
    setWait(0);
    setLength(0);
    setShown(false);
  };

  return (
    <div className={s.panel}>
      {/* Always on the page in both steps, so screen readers announce the text when it appears. */}
      <div role="status" className={s.status}>
        {sent ? (
          <Notice tone="good" live={false}>
            If that email has an account, we sent a 6-digit code.
          </Notice>
        ) : null}
      </div>
      {email === null ? (
        <form onSubmit={askSubmit} className={s.form}>
          <Field label="Email">
            {(p) => (
              <div className={s.control}>
                <Mail aria-hidden className={s.lead} />
                <input
                  {...p}
                  ref={emailInput}
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@business.com"
                  required
                  maxLength={254}
                  className="field"
                />
              </div>
            )}
          </Field>
          <ErrorNote message={error} />
          <Button type="submit" look="primary" busy={busy} className={s.submit}>
            Send code
          </Button>
        </form>
      ) : (
        <form onSubmit={resetSubmit} className={s.form}>
          <p className={s.sentTo}>
            <span>
              Code sent to <strong>{email}</strong>
            </span>
            <button type="button" onClick={useAnother} className={s.linkButton}>
              Use another email
            </button>
          </p>
          <Field label="Code">
            {(p) => (
              <div className={s.control}>
                <KeyRound aria-hidden className={s.lead} />
                <input
                  {...p}
                  ref={codeInput}
                  name="code"
                  pattern="[0-9 ]*"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  required
                  minLength={6}
                  maxLength={7}
                  className="field"
                />
              </div>
            )}
          </Field>
          <Field label="New password">
            {(p) => (
              <>
                <div className={`${s.control} ${s.secret}`}>
                  <LockKeyhole aria-hidden className={s.lead} />
                  <input
                    {...p}
                    aria-describedby={`${p.id}-rule`}
                    name="password"
                    type={shown ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={MIN_PASSWORD}
                    maxLength={200}
                    onChange={(e) => setLength(e.currentTarget.value.length)}
                    className="field"
                  />
                  <button
                    type="button"
                    onClick={() => setShown((v) => !v)}
                    aria-controls={p.id}
                    aria-label={shown ? "Hide password" : "Show password"}
                  >
                    {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                    {shown ? "Hide" : "Show"}
                  </button>
                </div>
                <p id={`${p.id}-rule`} className={s.rule} data-met={longEnough || undefined}>
                  <Check aria-hidden />
                  At least {MIN_PASSWORD} characters
                </p>
              </>
            )}
          </Field>
          <ErrorNote message={error} />
          <Button type="submit" look="primary" busy={busy} className={s.submit}>
            Set new password
          </Button>
          <button type="button" disabled={wait > 0 || busy} onClick={() => void ask(email)} className={s.linkButton}>
            {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
          </button>
        </form>
      )}
    </div>
  );
}

"use client";

import { Check, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { leaveTo, send, useAction } from "@/lib/api";
import s from "./auth.module.css";
import { Button, ErrorNote, Field, Notice } from "./ui";

const MIN_PASSWORD = 8;

/** The form alone; AuthPage gives it a heading and the blue side panel. */
export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { busy, error, run } = useAction();
  const [confirm, setConfirm] = useState(false);
  const [shown, setShown] = useState(false);
  const [length, setLength] = useState(0);
  const register = mode === "register";
  const longEnough = length >= MIN_PASSWORD;
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      const result = await send<{ needsConfirmation: boolean }>("POST", `auth/${mode}`, { email, password });
      if (result.needsConfirmation) setConfirm(true);
      else leaveTo("/app");
    });
  };
  return (
    <div className={s.panel}>
      {confirm ? (
        <Notice tone="good">Check your inbox and open the link to confirm your email. Then sign in.</Notice>
      ) : (
        <form onSubmit={submit} className={s.form}>
          <Field label="Email">
            {(p) => (
              <div className={s.control}>
                <Mail aria-hidden className={s.lead} />
                <input
                  {...p}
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
          <Field label="Password">
            {(p) => (
              <>
                <div className={`${s.control} ${s.secret}`}>
                  <LockKeyhole aria-hidden className={s.lead} />
                  <input
                    {...p}
                    aria-describedby={register ? `${p.id}-rule` : undefined}
                    name="password"
                    type={shown ? "text" : "password"}
                    autoComplete={register ? "new-password" : "current-password"}
                    required
                    minLength={register ? MIN_PASSWORD : undefined}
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
                {register ? (
                  <p id={`${p.id}-rule`} className={s.rule} data-met={longEnough || undefined}>
                    <Check aria-hidden />
                    At least {MIN_PASSWORD} characters
                  </p>
                ) : null}
              </>
            )}
          </Field>
          {register ? null : (
            <Link href="/forgot" className={s.forgot}>
              Forgot password?
            </Link>
          )}
          <ErrorNote message={error} />
          <Button type="submit" look="primary" busy={busy} className={s.submit}>
            {register ? "Create account" : "Sign in"}
          </Button>
        </form>
      )}
    </div>
  );
}

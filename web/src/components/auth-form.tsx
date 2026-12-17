"use client";

import Link from "next/link";
import { useState } from "react";
import { leaveTo, send, useAction } from "@/lib/api";
import s from "./auth.module.css";
import { Button, ErrorNote, Field, Notice } from "./ui";

/** The form alone; AuthPage puts the blueprint around it. */
export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { busy, error, run } = useAction();
  const [confirm, setConfirm] = useState(false);
  const register = mode === "register";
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
        <form onSubmit={submit} className="grid gap-5">
          <Field label="Email">
            {(p) => (
              <input {...p} name="email" type="email" autoComplete="email" required maxLength={254} className="field" />
            )}
          </Field>
          <Field label="Password" hint={register ? "At least 8 characters" : undefined}>
            {(p) => (
              <input
                {...p}
                name="password"
                type="password"
                autoComplete={register ? "new-password" : "current-password"}
                required
                minLength={register ? 8 : undefined}
                maxLength={200}
                className="field"
              />
            )}
          </Field>
          <ErrorNote message={error} />
          <Button type="submit" look="primary" busy={busy}>
            {register ? "Create account" : "Sign in"}
          </Button>
        </form>
      )}
      <p className="text-soft">
        {register ? "Already have an account?" : "New here?"}{" "}
        <Link href={register ? "/login" : "/register"} className="font-semibold text-lagoon underline">
          {register ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}

import Link from "next/link";
import { AuthForm } from "./auth-form";
import s from "./auth.module.css";
import { blueprint, BrandMark, brandFonts, Izi } from "./brand";

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  return (
    <div className={`${brandFonts} ${s.page}`}>
      <div className={`${blueprint} ${s.sheet}`}>
        <Link href="/" className={s.logo}>
          <BrandMark /> Izip
        </Link>
        <main className={s.body}>
          <div className={s.say}>
            <h1>{mode === "register" ? "Create your account" : "Sign in"}</h1>
            {mode === "register" ? (
              <Izi pose="superhero" width={440} height={409} className={s.izi} />
            ) : (
              <Izi pose="developer" width={448} height={480} className={s.izi} />
            )}
          </div>
          <AuthForm mode={mode} />
        </main>
      </div>
    </div>
  );
}

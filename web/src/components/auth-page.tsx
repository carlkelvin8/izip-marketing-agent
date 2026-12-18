import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { AuthForm } from "./auth-form";
import s from "./auth.module.css";
import { blueprint, BrandMark, brandFonts, Izi } from "./brand";
import { ResetForm } from "./reset-form";

/* The example month on the blue side. It is a picture, not data: it is hidden from
   screen readers and labelled "Picture only" for everyone else. */
const PLANNED = new Set([3, 6, 10, 13, 17]);
const WAITING = 19;
const DAYS = Array.from({ length: 21 }, (_, i) => i + 1);

const COPY = {
  login: {
    title: "Sign in",
    lede: "Your plan, posts and approvals are where you left them.",
    pitch: "Izi plans your month. You approve each post.",
    other: ["New here?", "/register", "Create an account"],
  },
  register: {
    title: "Get started",
    lede: "Set up Izip in a few minutes. It plans your month and writes the posts for you to approve.",
    pitch: "Tell Izi about your business. Get a month of posts to approve.",
    other: ["Already have an account?", "/login", "Sign in"],
  },
  forgot: {
    title: "Reset password",
    lede: "We will email you a 6-digit code.",
    pitch: "Izi plans your month. You approve each post.",
    other: ["Remembered it?", "/login", "Sign in"],
  },
} as const;

export function AuthPage({ mode }: { mode: "login" | "register" | "forgot" }) {
  const copy = COPY[mode];
  const [ask, href, label] = copy.other;
  return (
    <div className={`${brandFonts} ${s.page}`}>
      <main className={s.layout}>
        <div className={s.side}>
          <Link href="/" className={s.logo}>
            <BrandMark /> Izip
          </Link>
          <div className={s.main}>
            <h1>{copy.title}</h1>
            <p className={s.lede}>{copy.lede}</p>
            {mode === "forgot" ? <ResetForm /> : <AuthForm mode={mode} />}
            <p className={s.switch}>
              {ask} <Link href={href}>{label}</Link>
            </p>
            <p className={s.promise}>
              <ShieldCheck aria-hidden />
              Nothing is posted until you approve it.
            </p>
          </div>
        </div>

        <aside className={`${blueprint} ${s.board}`} aria-label="What Izip does">
          {mode === "register" ? (
            <Izi pose="superhero" width={440} height={409} className={s.izi} />
          ) : (
            <Izi pose="working" width={256} height={256} className={s.izi} />
          )}
          <p className={s.pitch}>{copy.pitch}</p>
          <div className={s.month} aria-hidden="true">
            <div className={s.monthTop}>
              <span>Example month</span>
              <span className={s.badge}>Picture only</span>
            </div>
            <div className={s.days}>
              {DAYS.map((day) => (
                <span key={day} data-kind={day === WAITING ? "waiting" : PLANNED.has(day) ? "planned" : undefined}>
                  {day}
                </span>
              ))}
            </div>
            <div className={s.key}>
              <span data-kind="planned">Planned post</span>
              <span data-kind="waiting">Waiting for you</span>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

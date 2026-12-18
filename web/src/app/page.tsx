import type { Viewport } from "next";
import Link from "next/link";
import { blueprint, BrandMark, brandFonts, Izi } from "@/components/brand";
import { HeroGlow } from "@/components/hero-glow";
import s from "./landing.module.css";

/* The front page wears the IzipCore website's look: blueprint hero, Anton headlines, Izi.
   Its styles live in landing.module.css so the app behind the sign-in keeps its own. */
export const viewport: Viewport = { themeColor: "#1f4fd6" };

const NOTES = [
  ["Plans your month", "A strategy you can read and change"],
  ["Writes the posts", "In English, Filipino or Taglish"],
  ["Waits for your yes", "You approve before it schedules"],
];

const BLOCK = [
  ["Izip", "Marketing agent"],
  ["For", "Small businesses"],
  ["You keep", "The final say"],
  ["Made by", "IzipCore"],
];

/* An example month. Day 1 falls on a Friday. Labelled as an example on the page. */
const PLAN: Record<number, [string, string]> = {
  2: ["Facebook", "Weekend hours"],
  5: ["Instagram", "New bread, behind the scenes"],
  8: ["Facebook", "Customer question of the week"],
  12: ["Email", "Holiday pre-orders open"],
  14: ["TikTok", "How ensaymada is made"],
  18: ["Facebook", "Pre-order reminder"],
  21: ["Instagram", "Team photo"],
  27: ["Blog", "Baking with ube"],
};
const CELLS = Array.from({ length: 35 }, (_, i) => i - 3);

const DOES: { title: string; text: string; points: string[] }[] = [
  {
    title: "Learns the business",
    text: "You describe your products, customers, tone and the topics to avoid. It keeps that as memory you can read, correct and delete.",
    points: ["Products", "Customers", "Tone", "Topics to avoid"],
  },
  {
    title: "Plans, then writes",
    text: "A strategist sets the direction and lists what it assumed. A content writer turns that into posts.",
    points: ["Facebook", "Instagram", "TikTok", "LinkedIn", "X", "Email", "Blog"],
  },
  {
    title: "Asks before it acts",
    text: "Scheduling and strategy changes wait for your approval until you decide otherwise. One button stops everything.",
    points: ["Approvals", "Stop button"],
  },
  {
    title: "Stays within budget",
    text: "You set what AI may cost. It checks before each step and stops at the limit.",
    points: ["Per task", "Per day", "Per month"],
  },
];

const NOT_YET = [
  ["Post to your accounts", "It prepares the text and the time. You publish, then mark it as posted."],
  ["Buy ads", "It never spends money on ads for you."],
  ["Read your page statistics", "So it never reports results it cannot see."],
];

const WAVE = "intelligence.";

function ExampleMonth() {
  return (
    <figure className={s.month}>
      <div className={s.cells}>
        {CELLS.map((day) => {
          const item = PLAN[day];
          return (
            <div key={day} className={item ? `${s.cell} ${s.lit}` : s.cell}>
              {day > 0 && day < 32 ? <span className={s.day}>{day}</span> : null}
              {item ? (
                <span className={s.post}>
                  <b>{item[0]}</b> <span>{item[1]}</span>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <figcaption>An example month for a bakery, with a post on each blue day. Yours starts empty.</figcaption>
    </figure>
  );
}

export default function Landing() {
  return (
    <div className={`${brandFonts} ${s.page}`}>
      <div className={s.progress} aria-hidden="true" />
      <a href="#main" className={s.skip}>
        Skip to content
      </a>
      <header className={s.nav}>
        <p className={s.logo}>
          <BrandMark /> Izip
        </p>
        <nav aria-label="Main" className={s.links}>
          <a href="#month" className={s.anchor}>
            Example
          </a>
          <a href="#does" className={s.anchor}>
            What it does
          </a>
          <a href="#not-yet" className={s.anchor}>
            Not yet
          </a>
          <Link href="/login" className={s.signin}>
            Sign in
          </Link>
        </nav>
      </header>

      <main id="main">
        <section className={s.hero}>
          <div className={`${blueprint} ${s.sheet}`}>
            <HeroGlow className={s.glow} />
            <div className={s.drawing}>
              <div className={s.type}>
                <h1>
                  <span className={s.line}>Your marketing</span> <span className={s.line}>team. Powered</span>{" "}
                  <span className={s.line}>
                    by <span className={s.srOnly}>{WAVE}</span>
                    <span aria-hidden="true">
                      {WAVE.split("").map((letter, i) => (
                        <span key={i} className={s.letter} style={{ "--i": i } as React.CSSProperties}>
                          {letter}
                        </span>
                      ))}
                    </span>
                  </span>
                </h1>
                <p className={s.dim} aria-hidden="true">
                  <span>One month, start to finish</span>
                </p>
              </div>
              <ul className={s.notes}>
                {NOTES.map(([title, text]) => (
                  <li key={title}>
                    <p>
                      <b>{title}</b> {text}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
            <div className={s.foot}>
              <div className={s.intro}>
                <p>Izip plans your month, writes the posts and brings them to you for approval.</p>
                <div className={s.actions}>
                  <Link href="/register" className={`${s.btn} ${s.btnSheet}`}>
                    Create an account
                  </Link>
                  <a href="#month" className={s.textLink}>
                    See an example month
                  </a>
                </div>
              </div>
              <div className={s.corner}>
                <Izi pose="working" width={256} height={256} className={s.iziDesk} />
                <dl className={s.block}>
                  {BLOCK.map(([term, value]) => (
                    <div key={term}>
                      <dt>{term}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </section>

        <section id="month" className={s.example}>
          <div className={s.container}>
            <h2 className={s.mega}>
              <span className={s.outline}>Blank calendar,</span> <span>full month.</span>
            </h2>
            <ExampleMonth />
          </div>
        </section>

        <section id="does" className={s.does}>
          <div className={s.container}>
            <div className={s.doesHead}>
              <h2 className={s.mega}>
                <span>It does the work.</span> <span>You decide.</span>
              </h2>
              <div className={s.aside}>
                <Izi pose="developer" width={448} height={480} className={s.iziAside} />
                <p>From knowing your business to a post that is ready to publish, with you in charge at every step.</p>
              </div>
            </div>
            <ol className={s.rows}>
              {DOES.map((item, i) => (
                <li key={item.title} className={s.row}>
                  <span className={s.num} aria-hidden="true">
                    0{i + 1}
                  </span>
                  <h3>{item.title}</h3>
                  <div>
                    <p>{item.text}</p>
                    <ul className={s.chips}>
                      {item.points.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ul>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="not-yet" className={s.notYet}>
          <div className={s.container}>
            <div className={s.card}>
              <div className={s.cardHead}>
                <h2>What it does not do yet</h2>
                <Izi pose="sleepy" width={508} height={518} className={s.iziSleep} />
              </div>
              <dl>
                {NOT_YET.map(([title, text]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd>{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.container}>
          <div className={s.footHero}>
            <div>
              <h2 className={s.mega}>
                <span>Ready when</span> <span className={s.gradient}>you are.</span>
              </h2>
              <Link href="/register" className={`${s.btn} ${s.btnSheet}`}>
                Create an account
              </Link>
            </div>
            <Izi pose="superhero" width={440} height={409} className={s.iziHero} />
          </div>
          <div className={s.footRow}>
            <p>Izip Marketing Agent by IzipCore</p>
            <Link href="/login">Sign in</Link>
          </div>
        </div>
        <svg className={s.word} viewBox="0 0 1000 210" aria-hidden="true">
          <text x="4" y="236" fontSize="250" textLength="992" lengthAdjust="spacingAndGlyphs">
            IZIPCORE
          </text>
        </svg>
      </footer>
    </div>
  );
}

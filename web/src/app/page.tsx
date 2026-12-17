import Link from "next/link";
import { Mark } from "@/components/shell";
import { ButtonLink } from "@/components/ui";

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

function ExampleMonth() {
  let lit = 0;
  return (
    <figure className="grid gap-3">
      <div className="grid grid-cols-7 gap-1 bg-lattice p-1">
        {CELLS.map((day) => {
          const item = PLAN[day];
          if (!item)
            return (
              <div key={day} className="aspect-square bg-pane p-1 text-xs text-soft sm:aspect-auto sm:min-h-24 sm:p-2">
                {day > 0 && day < 32 ? day : null}
              </div>
            );
          return (
            <div
              key={day}
              style={{ "--i": lit++ } as React.CSSProperties}
              className="pane-lit aspect-square min-w-0 bg-lit p-1 text-xs text-on-lit sm:aspect-auto sm:min-h-24 sm:p-2 sm:text-sm"
            >
              <span className="font-bold">{day}</span>
              <span className="hidden leading-tight sm:mt-1 sm:block">
                <span className="block font-semibold">{item[0]}</span>
                <span className="hidden lg:block">{item[1]}</span>
              </span>
            </div>
          );
        })}
      </div>
      <figcaption className="text-sm text-soft">An example month for a bakery. Yours starts empty.</figcaption>
    </figure>
  );
}

const DOES = [
  [
    "It learns the business first",
    "You describe your products, customers, tone and the topics to avoid. It keeps that as memory you can read, correct and delete.",
  ],
  [
    "It plans, then writes",
    "A strategist sets the direction and lists what it assumed. A content writer turns that into posts for Facebook, Instagram, TikTok, LinkedIn, X, email and your blog, in English, Filipino or Taglish.",
  ],
  [
    "It asks before it acts",
    "Scheduling and strategy changes wait for your approval until you decide otherwise. One button stops everything.",
  ],
  [
    "It stays within budget",
    "You set what AI may cost per task, per day and per month. It checks before each step and stops at the limit.",
  ],
];

export default function Landing() {
  return (
    <div className="mx-auto grid max-w-6xl gap-16 px-4 py-6 sm:px-8 lg:gap-24">
      <header className="flex items-center justify-between gap-4">
        <p className="flex items-center gap-2.5 text-lg font-bold">
          <Mark /> Izip
        </p>
        <ButtonLink href="/login">Sign in</ButtonLink>
      </header>
      <main className="grid gap-16 lg:gap-24">
        <section className="grid items-end gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <div className="grid justify-items-start gap-5">
            <h1 className="text-[clamp(2.5rem,6vw,4.25rem)] leading-[0.98] tracking-[-0.035em]">
              Your marketing team. Powered by intelligence.
            </h1>
            <p className="max-w-[34ch] text-lg text-soft">
              Izip plans your month, writes the posts and brings them to you for approval.
            </p>
            <ButtonLink href="/register" look="primary" className="px-6 text-lg">
              Create an account
            </ButtonLink>
          </div>
          <ExampleMonth />
        </section>

        <section className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
          <h2 className="text-2xl sm:col-span-2">What it does for you</h2>
          {DOES.map(([title, text]) => (
            <div key={title} className="grid content-start gap-1.5">
              <h3 className="text-lg">{title}</h3>
              <p className="max-w-prose text-soft">{text}</p>
            </div>
          ))}
        </section>

        <section className="grid justify-items-start gap-3 bg-wash p-6 sm:p-10">
          <h2 className="text-2xl">What it does not do yet</h2>
          <p className="max-w-prose text-soft">
            Izip does not post to your accounts or buy ads. It prepares the text and the time, you publish and mark it
            as posted. It also does not read your page statistics, so it never reports results it cannot see.
          </p>
          <Link href="/register" className="font-semibold text-lagoon underline">
            Create an account
          </Link>
        </section>
      </main>
      <footer className="border-t border-lattice py-6 text-sm text-soft">Izip Marketing Agent by Izipcore</footer>
    </div>
  );
}

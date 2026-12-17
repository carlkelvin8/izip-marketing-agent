import { channelName, type StrategyBody } from "@/lib/api";

const Part = ({ title, rows }: { title: string; rows: [string, string][] }) =>
  rows.length ? (
    <section className="grid gap-2">
      <h3>{title}</h3>
      <dl className="grid gap-2">
        {rows.map(([name, text], i) => (
          <div key={i} className="grid gap-x-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <dt className="font-medium break-words">{name}</dt>
            <dd className="break-words text-soft">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  ) : null;

export function StrategyPlan({ body }: { body: StrategyBody }) {
  return (
    <div className="grid gap-5">
      <Part
        title="Who to reach"
        rows={(body.segments ?? []).map((s) => [s.name, `Needs: ${s.need}. Message: ${s.message}`])}
      />
      <Part
        title="Where to post"
        rows={(body.channels ?? []).map((c) => [channelName(c.channel), `${c.posts_per_week} a week. ${c.purpose}`])}
      />
      {body.pillars?.length ? (
        <section className="grid gap-2">
          <h3>Recurring themes</h3>
          <p className="text-soft">{body.pillars.join(", ")}</p>
        </section>
      ) : null}
      <Part
        title="Campaigns"
        rows={(body.campaigns ?? []).map((c) => [
          c.name,
          `${c.weeks} ${c.weeks === 1 ? "week" : "weeks"}. ${c.objective}`,
        ])}
      />
      <Part
        title="How to measure it"
        rows={(body.kpis ?? []).map((k) => [k.name, `${k.target}. Check it with: ${k.how_measured}`])}
      />
      {body.assumptions?.length ? (
        <section className="grid gap-2">
          <h3>Assumed, not known</h3>
          <ul className="list-disc pl-5 text-soft">
            {body.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

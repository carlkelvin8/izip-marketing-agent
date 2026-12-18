import { Flag, Gauge, type LucideIcon, Megaphone, Repeat, TriangleAlert, Users } from "lucide-react";
import { channelName, type StrategyBody } from "@/lib/api";

const Panel = ({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: React.ReactNode }) => (
  <section className="grid content-start gap-3 rounded-sm border border-[#e4e8f3] bg-pane p-4">
    <h3 className="flex items-center gap-2">
      <Icon aria-hidden className="size-5 text-lagoon" />
      {title}
    </h3>
    {children}
  </section>
);

const Part = ({ title, icon, rows }: { title: string; icon: LucideIcon; rows: [string, string][] }) =>
  rows.length ? (
    <Panel title={title} icon={icon}>
      <dl className="grid gap-3">
        {rows.map(([name, text], i) => (
          <div key={i} className="grid gap-0.5">
            <dt className="font-semibold break-words">{name}</dt>
            <dd className="text-sm break-words text-soft">{text}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  ) : null;

export function StrategyPlan({ body }: { body: StrategyBody }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Part
        title="Who to reach"
        icon={Users}
        rows={(body.segments ?? []).map((s) => [s.name, `Needs: ${s.need}. Message: ${s.message}`])}
      />
      <Part
        title="Where to post"
        icon={Megaphone}
        rows={(body.channels ?? []).map((c) => [channelName(c.channel), `${c.posts_per_week} a week. ${c.purpose}`])}
      />
      {body.pillars?.length ? (
        <Panel title="Recurring themes" icon={Repeat}>
          <ul className="flex flex-wrap gap-2">
            {body.pillars.map((p, i) => (
              <li key={i} className="rounded-full bg-[#eaf0ff] px-3 py-1 text-sm font-semibold text-lagoon">
                {p}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <Part
        title="Campaigns"
        icon={Flag}
        rows={(body.campaigns ?? []).map((c) => [
          c.name,
          `${c.weeks} ${c.weeks === 1 ? "week" : "weeks"}. ${c.objective}`,
        ])}
      />
      <Part
        title="How to measure it"
        icon={Gauge}
        rows={(body.kpis ?? []).map((k) => [k.name, `${k.target}. Check it with: ${k.how_measured}`])}
      />
      {body.assumptions?.length ? (
        <section className="grid content-start gap-2 rounded-sm border border-[#f0d48a] bg-[#fff8e6] p-4 lg:col-span-2">
          <h3 className="flex items-center gap-2 text-[#5a4410]">
            <TriangleAlert aria-hidden className="size-5" />
            Assumed, not known
          </h3>
          <ul className="list-disc pl-5 text-sm text-[#5a4410]">
            {body.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

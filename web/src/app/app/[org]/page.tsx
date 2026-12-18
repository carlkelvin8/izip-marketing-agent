"use client";

import {
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CircleDollarSign,
  ClipboardList,
  Compass,
  type LucideIcon,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { ApprovalRequest, plannedTime } from "@/components/approval-request";
import { Ask } from "@/components/ask";
import { ContentEditor } from "@/components/content-editor";
import { Lattice } from "@/components/lattice";
import { RunList } from "@/components/run-list";
import { useOrg } from "@/components/shell";
import { ButtonLink, Empty, IconTile, Loaded, Notice, TINT } from "@/components/ui";
import { type Approval, can, type Content, type Me, type Page, type Run, usd, useApi } from "@/lib/api";
import { addDays, dayKey, showDateTime, toInstant } from "@/lib/time";

/** A request for a decision that opens in place, so it can be decided without leaving the page. */
function Waiting({ item, onDone }: { item: Approval; onDone: () => void }) {
  const { org } = useOrg();
  const [open, setOpen] = useState(false);
  const id = useId();
  const time = plannedTime(item);
  return (
    <li
      className={`rounded-sm border border-l-4 border-[#f0d48a] border-l-[#e0a512] ${open ? "bg-pane shadow-lg" : "bg-[#fff8e6]"}`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-4 px-4 py-3 text-left"
      >
        <span className="grid min-w-0 gap-0.5">
          <span className="font-semibold break-words">{item.title}</span>
          <span className="text-sm text-soft">
            {time ? `Planned for ${showDateTime(time, "UTC")}, ` : ""}asked {showDateTime(item.createdAt, org.timezone)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-lagoon">
          {open ? "Close" : "Review"}
          <ChevronDown aria-hidden className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open ? (
        <div id={id} className="border-t border-lattice px-4 pt-4 pb-5">
          <ApprovalRequest item={item} bare onDone={onDone} />
        </div>
      ) : null}
    </li>
  );
}

/** One number from the organization's real counts, linking to where it can be acted on. */
function Stat({
  href,
  icon,
  tone,
  value,
  label,
  children,
}: {
  href: string;
  icon: LucideIcon;
  tone: keyof typeof TINT;
  value: string;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <Link href={href} className="card grid content-start gap-1 p-4 hover:border-lagoon sm:p-5">
      <IconTile icon={icon} tone={tone} />
      <span className="mt-2 text-3xl font-extrabold">{value}</span>
      <span className="text-sm font-semibold text-soft">{label}</span>
      {children}
    </Link>
  );
}

const MODES = {
  manual: "Asks before every action",
  semi: "Asks before anything risky",
  autonomous: "Works within what you allowed",
};

export default function CommandCenter() {
  const { org } = useOrg();
  const base = `/app/${org.id}`;
  const today = dayKey(new Date(), org.timezone);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const from = toInstant(`${today}T00:00`, org.timezone);
  const to = toInstant(`${addDays(today, 7)}T00:00`, org.timezone);

  const week = useApi<Page<Content>>(`orgs/${org.id}/content?from=${from}&to=${to}&pageSize=100`, {
    refreshInterval: 15_000,
  });
  const runs = useApi<Page<Run>>(`orgs/${org.id}/runs?pageSize=5`, { refreshInterval: 5_000 });
  const approvals = useApi<Page<Approval>>(`orgs/${org.id}/approvals?status=pending&pageSize=4`, {
    refreshInterval: 10_000,
  });
  const me = useApi<Me>("me");
  const [open, setOpen] = useState<Content | null>(null);
  const setup = me.data?.organizations.find((o) => o.id === org.id)?.isOnboarded === false && can(org.role, "manager");

  // A limit of zero allows no AI work at all, so it counts as reached.
  const limit = org.usage.monthLimitMicros;
  const used = limit > 0 ? Math.min(100, (org.usage.monthMicros / limit) * 100) : 100;
  const shownShare = used > 0 && used < 1 ? "Under 1%" : `${Math.round(used)}%`;

  return (
    <>
      <header className="grid gap-1">
        <h1>Command center</h1>
        <p className="text-soft">
          {new Intl.DateTimeFormat("en-PH", {
            timeZone: org.timezone,
            weekday: "long",
            day: "numeric",
            month: "long",
          }).format(new Date())}
        </p>
      </header>
      {setup ? (
        <Notice
          action={
            <ButtonLink href={`/onboarding?org=${org.id}`} look="primary">
              Finish setup
            </ButtonLink>
          }
        >
          The agent knows little about {org.name} yet. Finish the setup for content that fits.
        </Notice>
      ) : null}
      <Ask />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          href={`${base}/approvals`}
          icon={CircleCheck}
          tone="amber"
          value={String(org.counts.pendingApprovals)}
          label="Waiting for your decision"
        />
        <Stat
          href={`${base}/content?view=calendar`}
          icon={CalendarDays}
          tone="blue"
          value={String(org.counts.upcomingContent)}
          label="Scheduled in the next 7 days"
        />
        <Stat
          href={`${base}/work?state=active`}
          icon={ClipboardList}
          tone="green"
          value={String(org.counts.activeRuns)}
          label="Work running now"
        />
        <Stat
          href={`${base}/settings#spending`}
          icon={CircleDollarSign}
          tone="violet"
          value={usd(org.usage.monthMicros)}
          label="AI spent this month"
        >
          <span
            role="meter"
            aria-label="Share of the monthly AI limit used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(used)}
            aria-valuetext={`${shownShare} of the ${usd(org.usage.monthLimitMicros)} monthly limit`}
            className="mt-2 block h-2 overflow-hidden rounded-full bg-wash"
          >
            <span
              className={`block h-full rounded-full ${used >= 100 ? "bg-bad" : used >= 80 ? "bg-[#d99a00]" : "bg-lagoon"}`}
              style={{ width: `${used}%` }}
            />
          </span>
          <span className={`text-xs font-semibold ${used >= 100 ? "text-bad" : "text-soft"}`}>
            {used >= 100
              ? "Limit reached. Raise it in Settings."
              : `${shownShare} of the ${usd(org.usage.monthLimitMicros)} limit`}
          </span>
        </Stat>
      </div>

      <section className="card grid gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2>The next seven days</h2>
          <Link
            href={`${base}/content?view=calendar`}
            className="font-bold whitespace-nowrap text-lagoon hover:underline"
          >
            Open the calendar
          </Link>
        </div>
        <Loaded data={week.data} error={week.error} retry={() => void week.mutate()} rows={2}>
          {(page) => <Lattice days={days} items={page.data} timeZone={org.timezone} onOpen={setOpen} />}
        </Loaded>
        {org.counts.overdueContent > 0 ? (
          <Notice tone="warn" action={<ButtonLink href={`${base}/content?status=scheduled`}>Review them</ButtonLink>}>
            {org.counts.overdueContent} scheduled {org.counts.overdueContent === 1 ? "item is" : "items are"} past the
            planned time. Post and mark them, or plan a new time.
          </Notice>
        ) : null}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="card grid content-start gap-8 p-4 sm:p-5">
          <section className="grid gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2>Waiting for your decision</h2>
              <Link href={`${base}/approvals`} className="font-bold whitespace-nowrap text-lagoon hover:underline">
                All approvals
              </Link>
            </div>
            <Loaded
              data={approvals.data}
              error={approvals.error}
              retry={() => void approvals.mutate()}
              rows={1}
              empty={
                approvals.data?.data.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-sm border border-dashed border-[#cfd7ec] bg-pearl p-4">
                    <IconTile icon={CircleCheck} tone="green" />
                    <p className="grid text-sm">
                      <strong className="text-base">Nothing is waiting</strong>
                      <span className="text-soft">
                        You are all caught up. New requests from the agent show up here.
                      </span>
                    </p>
                  </div>
                ) : (
                  false
                )
              }
            >
              {(page) => (
                <ul className="grid gap-2">
                  {page.data.map((a) => (
                    <Waiting key={a.id} item={a} onDone={() => void approvals.mutate()} />
                  ))}
                </ul>
              )}
            </Loaded>
          </section>

          <section className="grid gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2>Latest work</h2>
              <Link href={`${base}/work`} className="font-bold whitespace-nowrap text-lagoon hover:underline">
                All work
              </Link>
            </div>
            <Loaded
              data={runs.data}
              error={runs.error}
              retry={() => void runs.mutate()}
              empty={
                runs.data?.data.length === 0 ? (
                  <Empty title="No work yet" icon={ClipboardList}>
                    Describe a goal above. A marketing strategy is a good first task.
                  </Empty>
                ) : (
                  false
                )
              }
            >
              {(page) => <RunList runs={page.data} orgId={org.id} timeZone={org.timezone} />}
            </Loaded>
          </section>
        </div>

        <aside aria-label="How the agent is set up" className="grid content-start gap-4">
          <div className="card grid justify-items-start gap-1 p-5">
            <IconTile icon={ShieldCheck} />
            <h2 className="mt-2">Freedom to act</h2>
            <p className="text-soft">{MODES[org.autonomyMode]}</p>
            <Link href={`${base}/settings`} className="mt-1 font-bold text-lagoon hover:underline">
              Change the rules
            </Link>
          </div>
          <div className="grid justify-items-start gap-1 rounded-[1.125rem] bg-lagoon p-5 text-on-lagoon">
            <span className="grid size-10 place-items-center rounded-sm bg-[#ffffff26]">
              <Compass aria-hidden className="size-5" />
            </span>
            <h2 className="mt-2">Active strategy</h2>
            <p className="text-[#e3ebff]">
              {org.activeStrategy
                ? org.activeStrategy.title
                : "None yet. Ask for one above, and every post will follow one goal."}
            </p>
            <Link
              href={`${base}/strategy`}
              className="mt-2 inline-flex min-h-11 items-center rounded-sm bg-pane px-4 font-bold text-lagoon hover:bg-wash"
            >
              See strategies
            </Link>
          </div>
        </aside>
      </div>
      {open ? (
        <ContentEditor key={open.id} item={open} onClose={() => setOpen(null)} onSaved={() => void week.mutate()} />
      ) : null}
    </>
  );
}

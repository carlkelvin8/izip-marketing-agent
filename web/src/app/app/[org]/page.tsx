"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { ApprovalRequest, plannedTime } from "@/components/approval-request";
import { Ask } from "@/components/ask";
import { ContentEditor } from "@/components/content-editor";
import { Lattice } from "@/components/lattice";
import { RunList } from "@/components/run-list";
import { useOrg } from "@/components/shell";
import { ButtonLink, Empty, Loaded, Notice } from "@/components/ui";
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

  const used = Math.min(100, (org.usage.monthMicros / Math.max(org.usage.monthLimitMicros, 1)) * 100);

  return (
    <>
      <h1>Command center</h1>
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

      <section className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2>The next seven days</h2>
          <Link href={`${base}/content?view=calendar`} className="text-lagoon underline">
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

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start gap-8">
          <section className="grid gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2>Waiting for your decision</h2>
              <Link href={`${base}/approvals`} className="text-lagoon underline">
                All approvals
              </Link>
            </div>
            <Loaded
              data={approvals.data}
              error={approvals.error}
              retry={() => void approvals.mutate()}
              rows={1}
              empty={approvals.data?.data.length === 0 ? <p className="text-soft">Nothing is waiting.</p> : false}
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
              <Link href={`${base}/work`} className="text-lagoon underline">
                All work
              </Link>
            </div>
            <Loaded
              data={runs.data}
              error={runs.error}
              retry={() => void runs.mutate()}
              empty={
                runs.data?.data.length === 0 ? (
                  <Empty title="No work yet">Describe a goal above. A marketing strategy is a good first task.</Empty>
                ) : (
                  false
                )
              }
            >
              {(page) => <RunList runs={page.data} orgId={org.id} timeZone={org.timezone} />}
            </Loaded>
          </section>
        </div>

        <aside aria-label="How the agent is set up" className="grid content-start gap-5 bg-wash p-5">
          <div className="grid gap-1.5">
            <h2>AI spending this month</h2>
            <p>
              <strong>{usd(org.usage.monthMicros)}</strong> of {usd(org.usage.monthLimitMicros)}
            </p>
            <div
              role="meter"
              aria-label="Share of the monthly limit used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(used)}
              className="h-3 border border-edge bg-pane"
            >
              <div className="h-full bg-lagoon" style={{ width: `${used}%` }} />
            </div>
            <p className="text-sm text-soft">Work stops when the limit is reached.</p>
          </div>
          <div className="grid gap-1">
            <h2>Freedom to act</h2>
            <p>{MODES[org.autonomyMode]}</p>
            <Link href={`${base}/settings`} className="text-lagoon underline">
              Change the rules
            </Link>
          </div>
          <div className="grid gap-1">
            <h2>Active strategy</h2>
            <p>{org.activeStrategy ? org.activeStrategy.title : "None yet"}</p>
            <Link href={`${base}/strategy`} className="text-lagoon underline">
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

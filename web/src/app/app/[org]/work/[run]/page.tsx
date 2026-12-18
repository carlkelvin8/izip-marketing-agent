"use client";

import {
  ArrowLeft,
  Ban,
  CalendarDays,
  ClipboardCheck,
  Compass,
  FileText,
  Info,
  ListTodo,
  type LucideIcon,
  Wallet,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useOrg } from "@/components/shell";
import { Button, ButtonLink, ErrorNote, IconTile, Loaded, Notice, Status } from "@/components/ui";
import { agentName, can, channelName, type RunDetail, send, type Step, usd, useAction, useApi } from "@/lib/api";
import { type Progress, runProgress } from "@/lib/progress";
import { showDateTime, showTime } from "@/lib/time";

const ICONS: Record<Step["kind"], LucideIcon> = {
  plan: ListTodo,
  tool: Wrench,
  result: FileText,
  evaluation: ClipboardCheck,
  notice: Info,
};
function StepDetail({ detail }: { detail: Step["detail"] }) {
  const lines = [...(detail.tasks ?? []).map((t) => `${agentName(t.agent)}: ${t.objective}`), ...(detail.issues ?? [])];
  if (lines.length)
    return (
      <ul className="mt-1 max-w-prose list-disc pl-5 break-words">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    );
  // The agent needs these references, people do not.
  const result = detail.result?.replace(/ with (content|strategy)_id [0-9a-f-]{36}/g, "");
  if (!result) return null;
  return result.length > 280 ? (
    <details className="mt-1">
      <summary className="text-lagoon underline">Show the result</summary>
      <p className="mt-1 max-w-prose break-words whitespace-pre-wrap">{result}</p>
    </details>
  ) : (
    <p className="mt-1 max-w-prose break-words whitespace-pre-wrap">{result}</p>
  );
}

function Steps({ steps, timeZone }: { steps: Step[]; timeZone: string }) {
  return (
    <ol className="grid">
      {steps.map((step) => {
        const Icon = step.ok ? ICONS[step.kind] : Ban;
        return (
          <li
            key={step.seq}
            className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 pb-5 before:absolute before:top-10 before:bottom-1 before:left-[1.07rem] before:w-px before:bg-[#dfe4f1] last:pb-0 last:before:hidden"
          >
            <span
              className={`relative grid size-9 place-items-center rounded-sm ${step.ok ? "bg-[#eaf0ff] text-lagoon" : "bg-[#fde8e8] text-bad"}`}
            >
              <Icon aria-hidden className="size-4" />
            </span>
            <div className="min-w-0 pt-1">
              <p
                className={`break-words whitespace-pre-wrap ${step.kind === "plan" || step.kind === "tool" ? "font-semibold" : "max-w-prose"}`}
              >
                {step.title}
                {step.ok ? null : <span className="text-bad"> (did not work)</span>}
              </p>
              <p className="text-sm text-soft">
                {agentName(step.agent)}, {showTime(step.createdAt, timeZone)}
              </p>
              <StepDetail detail={step.detail} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The bar and the count, from the steps the agent really recorded. */
function ProgressBar({ progress }: { progress: Progress }) {
  if (progress.total === null) return null;
  const share = Math.round((progress.done / Math.max(progress.total, 1)) * 100);
  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-semibold text-lagoon">
        Step {Math.min(progress.done + 1, progress.total)} of {progress.total}
      </p>
      <div
        role="progressbar"
        aria-label="Progress of this work"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share}
        className="h-2.5 overflow-hidden rounded-full bg-wash"
      >
        <div className="h-full rounded-full bg-lagoon transition-[width] duration-500" style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

/** What the agent is doing now and what is still planned. */
function Ahead({ progress }: { progress: Progress }) {
  return (
    <ol className="grid" aria-label="Still to do">
      <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 pb-5">
        <span className="grid size-9 place-items-center">
          <span className="size-3 animate-ping rounded-full bg-lagoon motion-reduce:animate-none" />
        </span>
        <p className="working pt-1.5 font-semibold break-words">{progress.current}</p>
      </li>
      {progress.upcoming.map((next, i) => (
        <li key={i} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0">
          <span className="grid size-9 place-items-center">
            <span className="size-3 rounded-full border-2 border-dashed border-edge" />
          </span>
          <p className="pt-1.5 break-words text-soft">{next}</p>
        </li>
      ))}
    </ol>
  );
}

const Made = ({ href, text, status, icon }: { href: string; text: string; status: string; icon: LucideIcon }) => (
  <li>
    <Link href={href} className="flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-pearl">
      <IconTile icon={icon} tone={icon === Compass ? "violet" : "blue"} />
      <span className="min-w-0 flex-1 font-semibold break-words">{text}</span>
      <Status value={status} />
    </Link>
  </li>
);

export default function WorkDetail() {
  const { org } = useOrg();
  const { run: id } = useParams<{ run: string }>();
  const { busy, error: failed, run: act } = useAction();
  const { data, error, mutate } = useApi<RunDetail>(`orgs/${org.id}/runs/${id}`, {
    refreshInterval: (latest) => (latest && latest.status !== "queued" && latest.status !== "running" ? 10_000 : 1_500),
  });
  const base = `/app/${org.id}`;
  const stop = () =>
    act(async () => {
      await send("PATCH", `v1/orgs/${org.id}/runs/${id}`, { isCancelled: true });
      await mutate();
    });

  return (
    <Loaded data={data} error={error} retry={() => void mutate()} rows={5}>
      {(run) => {
        const live = run.status === "queued" || run.status === "running";
        const progress = runProgress(run.steps, run.status);
        const waiting = run.approvals.filter((a) => a.status === "pending").length;
        return (
          <>
            <header className="grid gap-3">
              <Link
                href={`${base}/work`}
                className="flex min-h-11 items-center gap-1.5 justify-self-start font-semibold text-lagoon hover:underline"
              >
                <ArrowLeft aria-hidden className="size-4" />
                All work
              </Link>
              <h1 className="max-w-4xl break-words">{run.objective}</h1>
              <div className="flex flex-wrap items-center gap-2 text-sm text-soft">
                <span aria-live="polite">
                  <Status value={run.status} label={run.cancelRequested && live ? "Stopping" : undefined} />
                </span>
                <span className="flex items-center gap-1.5 rounded-full bg-pane px-3 py-1 ring-1 ring-[#e4e8f3]">
                  <CalendarDays aria-hidden className="size-4" />
                  Requested {showDateTime(run.createdAt, org.timezone)}
                </span>
                <span className="flex items-center gap-1.5 rounded-full bg-pane px-3 py-1 ring-1 ring-[#e4e8f3]">
                  <Wallet aria-hidden className="size-4" />
                  AI cost {usd(run.costMicros)}
                </span>
                {live && can(org.role, "editor") ? (
                  <Button look="danger" busy={busy} disabled={run.cancelRequested} onClick={stop}>
                    Stop this work
                  </Button>
                ) : null}
              </div>
              {progress && !run.cancelRequested ? <ProgressBar progress={progress} /> : null}
            </header>
            <ErrorNote message={failed} />
            {run.errorMessage ? <Notice tone="bad">{run.errorMessage}</Notice> : null}
            {waiting > 0 ? (
              <Notice tone="warn" action={<ButtonLink href={`${base}/approvals`}>Review</ButtonLink>}>
                {waiting} {waiting === 1 ? "action waits" : "actions wait"} for a decision and{" "}
                {waiting === 1 ? "has" : "have"} not happened yet.
              </Notice>
            ) : null}
            {run.status === "succeeded" && run.isObjectiveMet === false ? (
              <Notice tone="warn">
                The agent’s own check found this goal was not fully met. The last steps say why.
              </Notice>
            ) : null}
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
              <div className="grid gap-5">
                {run.reply ? (
                  <section className="card grid gap-2 border-[#c9d6fb] p-5 sm:p-6">
                    <h2>{live ? "Plan" : "Summary"}</h2>
                    <p className="max-w-prose break-words whitespace-pre-wrap">{run.reply}</p>
                  </section>
                ) : null}
                <section className="card grid gap-4 p-5 sm:p-6">
                  <h2>What happened</h2>
                  {run.steps.length ? <Steps steps={run.steps} timeZone={org.timezone} /> : null}
                  {progress && !run.cancelRequested ? <Ahead progress={progress} /> : null}
                  {!run.steps.length && !live ? <p className="text-soft">No steps were recorded.</p> : null}
                </section>
              </div>
              {run.strategies.length + run.content.length > 0 ? (
                <section className="card grid overflow-hidden xl:sticky xl:top-8">
                  <h2 className="px-5 pt-5 pb-3">What it made</h2>
                  <ul className="divide-y divide-[#edf0f7] border-t border-[#edf0f7]">
                    {run.strategies.map((s) => (
                      <Made
                        key={s.id}
                        icon={Compass}
                        href={`${base}/strategy`}
                        text={`Strategy: ${s.title}`}
                        status={s.status}
                      />
                    ))}
                    {run.content.map((c) => (
                      <Made
                        key={c.id}
                        icon={FileText}
                        href={`${base}/content`}
                        text={`${channelName(c.channel)}: ${c.title}`}
                        status={c.status}
                      />
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          </>
        );
      }}
    </Loaded>
  );
}

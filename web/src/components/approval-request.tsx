"use client";

import { Brain, CalendarClock, Compass, type LucideIcon, ShieldQuestion } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Approval, can, postText, send, useAction } from "@/lib/api";
import { showDateTime } from "@/lib/time";
import { showToast } from "@/lib/toasts";
import { PostPreview } from "./post-preview";
import { useOrg } from "./shell";
import { StrategyPlan } from "./strategy-plan";
import { Button, ErrorNote, Field, IconTile, Status, type TINT } from "./ui";

// The agent plans in the local time of the business, without an offset.
export const plannedTime = (item: Approval) =>
  typeof item.args.local_time === "string" ? `${item.args.local_time.slice(0, 16)}Z` : null;

const EFFECT: Record<string, string> = {
  schedule_content: "Puts this content on your calendar. Izip does not post it; your team does, at that time.",
  activate_strategy: "Replaces the active strategy and guides everything written from now on.",
  remember: "Adds this to business memory, where it guides later work.",
};

const KIND: Record<string, [LucideIcon, keyof typeof TINT]> = {
  schedule_content: [CalendarClock, "blue"],
  activate_strategy: [Compass, "violet"],
  remember: [Brain, "green"],
};

function Preview({ item }: { item: Approval }) {
  const { org } = useOrg();
  const { preview } = item;
  const time = plannedTime(item);
  if (preview?.plan)
    return (
      <div className="grid max-w-3xl gap-4 rounded-sm border border-[#e4e8f3] bg-pearl p-5">
        <p className="break-words whitespace-pre-wrap">{preview.summary}</p>
        <details>
          <summary className="text-lagoon underline">Read the full strategy</summary>
          <div className="mt-3">
            <StrategyPlan body={preview.plan} />
          </div>
        </details>
      </div>
    );
  if (preview?.channel)
    return (
      <div className="max-w-2xl">
        <PostPreview
          orgName={org.name}
          channel={preview.channel}
          text={postText(preview)}
          visualBrief={preview.visualBrief}
          when={time ? showDateTime(time, "UTC") : "Not planned yet"}
        />
      </div>
    );
  return typeof item.args.text === "string" ? (
    <p className="max-w-3xl rounded-sm border border-[#e4e8f3] bg-pearl p-5 break-words whitespace-pre-wrap">
      {item.args.text}
    </p>
  ) : null;
}

/** One request for a decision. `bare` leaves out the title, for a list that shows it already. */
export function ApprovalRequest({
  item,
  onDone,
  bare = false,
}: {
  item: Approval;
  onDone: () => void;
  bare?: boolean;
}) {
  const { org, refresh } = useOrg();
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const decide = async (decision: "approve" | "reject") => {
    const done = await run(() =>
      send("PATCH", `v1/orgs/${org.id}/approvals/${item.id}`, { decision, note: note || null }),
    );
    if (done)
      showToast(
        decision === "reject" ? `Rejected: ${item.title}` : `Approved: ${item.title}`,
        decision === "approve" && item.tool === "schedule_content"
          ? { href: `/app/${org.id}/content?view=calendar`, linkText: "See the calendar" }
          : {},
      );
    onDone();
    refresh();
  };
  const time = plannedTime(item);
  const risky = item.risk === "high" || item.risk === "critical";
  const [icon, tone] = KIND[item.tool] ?? [ShieldQuestion, "grey"];
  return (
    <div className="grid gap-4">
      {bare ? null : (
        <div className="flex items-start gap-3">
          <IconTile icon={icon} tone={tone} />
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1.5">
            <h2 className="break-words">{item.title}</h2>
            <Status value={item.status} />
          </div>
        </div>
      )}
      <p className="max-w-prose text-soft">
        {EFFECT[item.tool]} Requested {showDateTime(item.createdAt, org.timezone)}
        {risky ? `, ${item.risk} risk` : ""}.{" "}
        {item.runId ? (
          <Link href={`/app/${org.id}/work/${item.runId}`} className="text-lagoon underline">
            See the work behind it
          </Link>
        ) : null}
      </p>
      {time && !bare ? (
        <p className="flex w-fit items-center gap-2 rounded-full bg-[#eaf0ff] px-3 py-1 text-sm font-semibold text-lagoon">
          <CalendarClock aria-hidden className="size-4" />
          Planned for {showDateTime(time, "UTC")}
        </p>
      ) : null}
      <Preview item={item} />
      {item.decisionNote ? <p className="text-soft">Note: {item.decisionNote}</p> : null}
      {item.result ? <p className={item.status === "failed" ? "text-bad" : "text-soft"}>{item.result}</p> : null}
      <ErrorNote message={error} />
      {item.status !== "pending" ? null : can(org.role, "manager") ? (
        <div className="grid items-end gap-3 rounded-sm border border-[#e4e8f3] bg-pearl p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field label="Note (optional)">
            {(p) => (
              <input {...p} className="field" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} onClick={() => decide("reject")}>
              Reject
            </Button>
            <Button look="primary" busy={busy} onClick={() => decide("approve")}>
              Approve
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-soft">A manager decides about this.</p>
      )}
    </div>
  );
}

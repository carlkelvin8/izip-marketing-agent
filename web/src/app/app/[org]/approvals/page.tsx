"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useOrg } from "@/components/shell";
import { StrategyPlan } from "@/components/strategy-plan";
import { Button, Empty, ErrorNote, Field, Loaded, Pager, Status, Tabs, Title } from "@/components/ui";
import { type Approval, can, channelName, type Page, postText, send, useAction, useApi } from "@/lib/api";
import { showDateTime } from "@/lib/time";

const EFFECT: Record<string, string> = {
  schedule_content: "Puts this content on your calendar. Izip does not post it; your team does, at that time.",
  activate_strategy: "Replaces the active strategy and guides everything written from now on.",
  remember: "Adds this to business memory, where it guides later work.",
};

function Preview({ item }: { item: Approval }) {
  const { preview } = item;
  if (preview?.plan)
    return (
      <div className="grid max-w-3xl gap-4 bg-pane p-5">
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
      <div className="grid max-w-3xl gap-4 bg-pane p-5">
        <p className="font-semibold">{channelName(preview.channel)}</p>
        <p className="break-words whitespace-pre-wrap">{postText(preview)}</p>
        {preview.visualBrief ? <p className="text-sm text-soft">Picture or video: {preview.visualBrief}</p> : null}
      </div>
    );
  return typeof item.args.text === "string" ? (
    <p className="max-w-3xl bg-pane p-5 break-words whitespace-pre-wrap">{item.args.text}</p>
  ) : null;
}

function Request({ item, onDone }: { item: Approval; onDone: () => void }) {
  const { org, refresh } = useOrg();
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const decide = async (decision: "approve" | "reject") => {
    await run(() => send("PATCH", `v1/orgs/${org.id}/approvals/${item.id}`, { decision, note: note || null }));
    onDone();
    refresh();
  };
  // The agent plans in the local time of the business, without an offset.
  const time = typeof item.args.local_time === "string" ? `${item.args.local_time.slice(0, 16)}Z` : null;
  const risky = item.risk === "high" || item.risk === "critical";
  return (
    <li className="grid gap-4 border-t border-lattice pt-5 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="break-words">{item.title}</h2>
        <Status value={item.status} />
      </div>
      <p className="max-w-prose text-soft">
        {EFFECT[item.tool]} Requested {showDateTime(item.createdAt, org.timezone)}
        {risky ? `, ${item.risk} risk` : ""}.{" "}
        {item.runId ? (
          <Link href={`/app/${org.id}/work/${item.runId}`} className="text-lagoon underline">
            See the work behind it
          </Link>
        ) : null}
      </p>
      {time ? (
        <p>
          Planned for <strong>{showDateTime(time, "UTC")}</strong>
        </p>
      ) : null}
      <Preview item={item} />
      {item.decisionNote ? <p className="text-soft">Note: {item.decisionNote}</p> : null}
      {item.result ? <p className={item.status === "failed" ? "text-bad" : "text-soft"}>{item.result}</p> : null}
      <ErrorNote message={error} />
      {item.status !== "pending" ? null : can(org.role, "manager") ? (
        <div className="grid max-w-3xl gap-3">
          <Field label="Note (optional)">
            {(p) => (
              <input {...p} className="field" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button look="primary" busy={busy} onClick={() => decide("approve")}>
              Approve
            </Button>
            <Button busy={busy} onClick={() => decide("reject")}>
              Reject
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-soft">A manager decides about this.</p>
      )}
    </li>
  );
}

function List({ all }: { all: boolean }) {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<Page<Approval>>(
    `orgs/${org.id}/approvals?page=${page}&pageSize=20${all ? "" : "&status=pending"}`,
    { refreshInterval: 5_000 },
  );
  return (
    <Loaded
      data={data}
      error={error}
      retry={() => void mutate()}
      empty={
        data?.pagination.totalItems === 0 ? (
          <Empty title={all ? "No requests yet" : "Nothing is waiting"}>
            When the agent wants to schedule content or change the strategy, it asks here first.
          </Empty>
        ) : (
          false
        )
      }
    >
      {(list) => (
        <>
          <ul className="grid gap-8">
            {list.data.map((a) => (
              <Request key={a.id} item={a} onDone={() => void mutate()} />
            ))}
          </ul>
          <Pager page={page} size={20} total={list.pagination.totalItems} onPage={setPage} />
        </>
      )}
    </Loaded>
  );
}

export default function Approvals() {
  const { org } = useOrg();
  const current = useSearchParams().get("show") === "all" ? "all" : "pending";
  const base = `/app/${org.id}/approvals`;
  return (
    <>
      <Title text="Actions the agent prepared but may not take without you.">Approvals</Title>
      <Tabs
        current={current}
        items={[
          { id: "pending", label: "Needs a decision", href: base },
          { id: "all", label: "All", href: `${base}?show=all` },
        ]}
      />
      <List key={current} all={current === "all"} />
    </>
  );
}

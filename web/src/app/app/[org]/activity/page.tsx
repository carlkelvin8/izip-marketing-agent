"use client";

import { useState } from "react";
import { useOrg } from "@/components/shell";
import { Empty, Loaded, Pager, Title } from "@/components/ui";
import { type Activity, type Me, type Page, useApi } from "@/lib/api";
import { showDateTime } from "@/lib/time";

const WORDS: Record<string, string> = { run: "work", automation: "agent", profile: "business profile" };

/** "approval.approved" becomes "Approval approved". */
const sentence = (action: string) => {
  const [thing = "", verb = ""] = action.split(".");
  const text = `${WORDS[thing] ?? thing.replaceAll("_", " ")} ${verb.replaceAll("_", " ")}`.trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export default function ActivityPage() {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const me = useApi<Me>("me");
  const { data, error, mutate } = useApi<Page<Activity>>(`orgs/${org.id}/activity?page=${page}&pageSize=50`);
  const who = (a: Activity) =>
    ({ agent: "Agent", system: "System", user: a.actorId === me.data?.id ? "You" : "Team member" })[a.actorType];
  return (
    <>
      <Title text="A permanent record of what people and the agent did. It cannot be edited.">Activity</Title>
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        rows={6}
        empty={
          data?.pagination.totalItems === 0 ? (
            <Empty title="No activity yet">Actions show up here as they happen.</Empty>
          ) : (
            false
          )
        }
      >
        {(list) => (
          <>
            <ul className="divide-y divide-lattice border-y border-lattice">
              {list.data.map((a) => (
                <li key={a.id} className="grid gap-x-6 py-2.5 sm:grid-cols-[12rem_7rem_minmax(0,1fr)]">
                  <span className="text-soft">{showDateTime(a.createdAt, org.timezone)}</span>
                  <span>{who(a)}</span>
                  <span className="break-words">
                    {sentence(a.action)}
                    {typeof a.detail.title === "string" ? `: ${a.detail.title}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <Pager page={page} size={50} total={list.pagination.totalItems} onPage={setPage} />
          </>
        )}
      </Loaded>
    </>
  );
}

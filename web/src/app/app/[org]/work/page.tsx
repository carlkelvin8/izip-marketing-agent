"use client";

import { ClipboardList } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Ask } from "@/components/ask";
import { RunList } from "@/components/run-list";
import { useOrg } from "@/components/shell";
import { Empty, Loaded, Pager, Tabs, Title } from "@/components/ui";
import { type Page, type Run, useApi } from "@/lib/api";

const STATES = [
  ["all", "All"],
  ["active", "Working"],
  ["done", "Done"],
  ["stopped", "Failed or stopped"],
] as const;
type State = (typeof STATES)[number][0];

const NONE: Record<State, string> = {
  all: "Describe a goal above. The agent plans it, does the steps and shows each one here.",
  active: "Nothing is running right now.",
  done: "No work has finished yet.",
  stopped: "No work failed or was stopped.",
};

export default function Work() {
  const { org } = useOrg();
  const asked = useSearchParams().get("state");
  const state: State = STATES.some(([id]) => id === asked) ? (asked as State) : "all";
  const [paging, setPaging] = useState({ state, page: 1 });
  // A new filter starts again at the first page.
  const page = paging.state === state ? paging.page : 1;
  const filter = state === "all" ? "" : `&state=${state}`;
  const { data, error, mutate } = useApi<Page<Run>>(`orgs/${org.id}/runs?page=${page}&pageSize=25${filter}`, {
    refreshInterval: 5_000,
  });
  return (
    <>
      <Title text="Everything the agent was asked to do, and what came of it.">Work</Title>
      <Ask />
      <Tabs
        look="pills"
        label="Show work"
        current={state}
        items={STATES.map(([id, label]) => ({
          id,
          label,
          href: id === "all" ? `/app/${org.id}/work` : `/app/${org.id}/work?state=${id}`,
        }))}
      />
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        empty={
          data?.pagination.totalItems === 0 ? (
            <Empty title={state === "all" ? "No work yet" : "Nothing here"} icon={ClipboardList}>
              {NONE[state]}
            </Empty>
          ) : (
            false
          )
        }
      >
        {(list) => (
          <>
            <section className="card px-2 py-1 sm:px-3">
              <RunList runs={list.data} orgId={org.id} timeZone={org.timezone} />
            </section>
            <Pager
              page={page}
              size={25}
              total={list.pagination.totalItems}
              onPage={(p) => setPaging({ state, page: p })}
            />
          </>
        )}
      </Loaded>
    </>
  );
}

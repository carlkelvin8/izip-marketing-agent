"use client";

import { useState } from "react";
import { useOrg } from "@/components/shell";
import { StrategyPlan } from "@/components/strategy-plan";
import { Empty, Loaded, Pager, Status, Title } from "@/components/ui";
import { type Page, type Strategy, useApi } from "@/lib/api";
import { showDateTime } from "@/lib/time";

export default function Strategies() {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<Page<Strategy>>(`orgs/${org.id}/strategies?page=${page}&pageSize=10`, {
    refreshInterval: 5_000,
  });
  return (
    <>
      <Title text="The active strategy guides everything the agent writes. A new one takes over when you approve it.">
        Strategy
      </Title>
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        empty={
          data?.pagination.totalItems === 0 ? (
            <Empty title="No strategy yet">
              Ask for one in the command center, for example for the next three months.
            </Empty>
          ) : (
            false
          )
        }
      >
        {(list) => (
          <>
            {list.data.map((s) => (
              <details key={s.id} open={s.status === "active"} className="group border-t border-lattice pt-4">
                <summary className="grid list-none gap-1">
                  <span className="flex flex-wrap items-center justify-between gap-x-4">
                    <h2 className="underline decoration-edge underline-offset-4 group-open:no-underline">{s.title}</h2>
                    <Status value={s.status} />
                  </span>
                  <span className="text-sm text-soft">{showDateTime(s.createdAt, org.timezone)}</span>
                </summary>
                <div className="mt-4 grid max-w-3xl gap-5">
                  <p className="break-words whitespace-pre-wrap">{s.summary}</p>
                  <StrategyPlan body={s.body} />
                </div>
              </details>
            ))}
            <Pager page={page} size={10} total={list.pagination.totalItems} onPage={setPage} />
          </>
        )}
      </Loaded>
    </>
  );
}

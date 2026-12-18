"use client";

import { ChevronDown, Compass } from "lucide-react";
import { useState } from "react";
import { useOrg } from "@/components/shell";
import { StrategyPlan } from "@/components/strategy-plan";
import { Empty, IconTile, Loaded, Pager, Status, Title } from "@/components/ui";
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
            <div className="grid gap-4">
              {list.data.map((s) => {
                const active = s.status === "active";
                return (
                  <details
                    key={s.id}
                    open={active}
                    className={`group card overflow-hidden ${active ? "border-lagoon shadow-[0_0_0_3px_rgb(31_79_214/0.1)]" : ""}`}
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-3 p-5 hover:bg-pearl sm:p-6">
                      <IconTile icon={Compass} tone={active ? "blue" : "grey"} />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <h2 className="break-words">{s.title}</h2>
                        <span className="text-sm text-soft">{showDateTime(s.createdAt, org.timezone)}</span>
                      </span>
                      <Status value={s.status} />
                      <ChevronDown
                        aria-hidden
                        className="size-5 shrink-0 text-soft transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <div className="grid gap-4 border-t border-[#edf0f7] bg-pearl p-5 sm:p-6">
                      <p className="max-w-3xl break-words whitespace-pre-wrap">{s.summary}</p>
                      <StrategyPlan body={s.body} />
                    </div>
                  </details>
                );
              })}
            </div>
            <Pager page={page} size={10} total={list.pagination.totalItems} onPage={setPage} />
          </>
        )}
      </Loaded>
    </>
  );
}

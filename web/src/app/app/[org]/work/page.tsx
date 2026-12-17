"use client";

import { useState } from "react";
import { Ask } from "@/components/ask";
import { RunList } from "@/components/run-list";
import { useOrg } from "@/components/shell";
import { Empty, Loaded, Pager, Title } from "@/components/ui";
import { type Page, type Run, useApi } from "@/lib/api";

export default function Work() {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<Page<Run>>(`orgs/${org.id}/runs?page=${page}&pageSize=25`, {
    refreshInterval: 5_000,
  });
  return (
    <>
      <Title text="Everything the agent was asked to do, and what came of it.">Work</Title>
      <Ask />
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        empty={
          data?.pagination.totalItems === 0 ? <Empty title="No work yet">Describe a goal above to start.</Empty> : false
        }
      >
        {(list) => (
          <>
            <RunList runs={list.data} orgId={org.id} timeZone={org.timezone} />
            <Pager page={page} size={25} total={list.pagination.totalItems} onPage={setPage} />
          </>
        )}
      </Loaded>
    </>
  );
}

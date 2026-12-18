"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ApprovalRequest } from "@/components/approval-request";
import { useOrg } from "@/components/shell";
import { Empty, Loaded, Pager, Tabs, Title } from "@/components/ui";
import { type Approval, type Page, useApi } from "@/lib/api";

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
          <ul className="grid gap-4">
            {list.data.map((a) => (
              <li key={a.id} className="card min-w-0 p-5 sm:p-6">
                <ApprovalRequest item={a} onDone={() => void mutate()} />
              </li>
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
        look="pills"
        label="Show"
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

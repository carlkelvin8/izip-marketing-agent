"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ContentEditor } from "@/components/content-editor";
import { Lattice } from "@/components/lattice";
import { useOrg } from "@/components/shell";
import { Button, Empty, Loaded, Pager, Status, Tabs, Title } from "@/components/ui";
import { channelName, type Content, type Page, useApi } from "@/lib/api";
import { addDays, dayKey, monthDays, showDateTime, toInstant } from "@/lib/time";

type Opener = (item: Content, saved: () => void) => void;

function List({ status, onOpen }: { status: string; onOpen: Opener }) {
  const { org } = useOrg();
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<Page<Content>>(
    `orgs/${org.id}/content?page=${page}&pageSize=25${status === "all" ? "" : `&status=${status}`}`,
    { refreshInterval: 15_000 },
  );
  return (
    <Loaded
      data={data}
      error={error}
      retry={() => void mutate()}
      empty={
        data?.pagination.totalItems === 0 ? (
          <Empty title="Nothing here">Ask the agent for posts in the command center. New drafts show up here.</Empty>
        ) : (
          false
        )
      }
    >
      {(list) => (
        <>
          <ul className="card divide-y divide-[#edf0f7] overflow-hidden">
            {list.data.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpen(item, () => void mutate())}
                  className="grid w-full gap-x-5 gap-y-2 px-5 py-4 text-left hover:bg-pearl sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-start"
                >
                  <span className="w-fit rounded-full bg-[#eaf0ff] px-2.5 py-0.5 text-sm font-bold text-lagoon">
                    {channelName(item.channel)}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold break-words">{item.title}</span>
                    <span className="line-clamp-2 break-words text-soft">{item.body}</span>
                  </span>
                  <span className="grid content-start justify-items-start gap-1 sm:justify-items-end">
                    <Status value={item.status} />
                    {item.scheduledFor && item.status === "scheduled" ? (
                      <span className="text-sm text-soft">{showDateTime(item.scheduledFor, org.timezone)}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pager page={page} size={25} total={list.pagination.totalItems} onPage={setPage} />
        </>
      )}
    </Loaded>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Calendar({ onOpen }: { onOpen: Opener }) {
  const { org } = useOrg();
  const [month, setMonth] = useState(() => dayKey(new Date(), org.timezone).slice(0, 7));
  const [year = 0, number = 1] = month.split("-").map(Number);
  const days = monthDays(year, number);
  const from = toInstant(`${days[0]}T00:00`, org.timezone);
  const to = toInstant(`${addDays(days.at(-1) ?? "", 1)}T00:00`, org.timezone);
  const { data, error, mutate } = useApi<Page<Content>>(`orgs/${org.id}/content?from=${from}&to=${to}&pageSize=100`);
  const move = (by: number) => setMonth(new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7));
  const planned = data?.data.filter((c) => c.status !== "archived").length;
  return (
    <section className="card grid gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 aria-live="polite">
          {new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(
            new Date(`${month}-01`),
          )}
        </h2>
        <div className="flex items-center gap-2">
          {planned ? (
            <span className="mr-1 rounded-full bg-[#eaf0ff] px-3 py-1 text-sm font-bold text-lagoon">
              {planned} planned
            </span>
          ) : null}
          <Button onClick={() => move(-1)} aria-label="Previous month">
            <ChevronLeft aria-hidden className="size-5" />
          </Button>
          <Button onClick={() => move(1)} aria-label="Next month">
            <ChevronRight aria-hidden className="size-5" />
          </Button>
        </div>
      </div>
      <div aria-hidden className="hidden grid-cols-7 gap-1 px-1 text-xs font-bold text-soft uppercase sm:grid">
        {WEEKDAYS.map((d) => (
          <span key={d} className="px-2">
            {d}
          </span>
        ))}
      </div>
      <Loaded data={data} error={error} retry={() => void mutate()} rows={5}>
        {(page) => (
          <>
            {planned === 0 ? <p className="text-soft">Nothing is planned in this month.</p> : null}
            <div className={planned === 0 ? "hidden sm:block" : ""}>
              <Lattice
                days={days}
                month={month}
                items={page.data}
                timeZone={org.timezone}
                onOpen={(item) => onOpen(item, () => void mutate())}
              />
            </div>
            {page.pagination.totalItems > 100 ? (
              <p className="text-soft">Only the first 100 items of this month are shown. Use the list for the rest.</p>
            ) : null}
          </>
        )}
      </Loaded>
    </section>
  );
}

const LABELS = { all: "All", draft: "Drafts", scheduled: "Scheduled", posted: "Posted", archived: "Archived" };

export default function ContentPage() {
  const { org } = useOrg();
  const params = useSearchParams();
  const status = params.get("status") ?? "all";
  const current = params.get("view") === "calendar" ? "calendar" : status in LABELS ? status : "all";
  const [open, setOpen] = useState<{ item: Content; saved: () => void } | null>(null);
  const base = `/app/${org.id}/content`;
  const onOpen: Opener = (item, saved) => setOpen({ item, saved });
  return (
    <>
      <Title text="Drafts, planned posts and what went out.">Content</Title>
      <Tabs
        look="pills"
        label="Show"
        current={current}
        items={[
          { id: "calendar", label: "Calendar", href: `${base}?view=calendar` },
          ...Object.entries(LABELS).map(([id, label]) => ({
            id,
            label,
            href: id === "all" ? base : `${base}?status=${id}`,
          })),
        ]}
      />
      {current === "calendar" ? <Calendar onOpen={onOpen} /> : <List key={current} status={current} onOpen={onOpen} />}
      {open ? (
        <ContentEditor key={open.item.id} item={open.item} onClose={() => setOpen(null)} onSaved={open.saved} />
      ) : null}
    </>
  );
}

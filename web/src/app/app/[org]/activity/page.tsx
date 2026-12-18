"use client";

import {
  Brain,
  Building2,
  CircleCheck,
  ClipboardList,
  Compass,
  Download,
  FileText,
  History,
  Lock,
  type LucideIcon,
  Pause,
  Play,
  Settings,
  SquarePen,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useOrg } from "@/components/shell";
import { Empty, IconTile, Loaded, Pager, type TINT, Tabs, Title } from "@/components/ui";
import { type Activity, type Me, type Page, useApi } from "@/lib/api";
import { addDays, dayKey, showTime } from "@/lib/time";

const WORDS: Record<string, string> = { run: "work", automation: "agent", profile: "business profile" };

/** "approval.approved" becomes "Approval approved". */
const sentence = (action: string) => {
  const [thing = "", verb = ""] = action.split(".");
  const text = `${WORDS[thing] ?? thing.replaceAll("_", " ")} ${verb.replaceAll("_", " ")}`.trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const ICONS: Record<string, [LucideIcon, keyof typeof TINT]> = {
  run: [ClipboardList, "blue"],
  approval: [CircleCheck, "amber"],
  content: [SquarePen, "blue"],
  memory: [Brain, "violet"],
  document: [FileText, "violet"],
  strategy: [Compass, "blue"],
  organization: [Building2, "violet"],
  profile: [SquarePen, "blue"],
  settings: [Settings, "grey"],
  schedule: [Settings, "grey"],
  data: [Download, "grey"],
};
const icon = (action: string): [LucideIcon, keyof typeof TINT] => {
  const [thing = "", verb = ""] = action.split(".");
  if (thing === "automation") return verb === "paused" ? [Pause, "amber"] : [Play, "green"];
  return ICONS[thing] ?? [History, "grey"];
};

const ACTORS = [
  ["all", "Everything"],
  ["people", "People"],
  ["agent", "Agent and system"],
] as const;
type Actor = (typeof ACTORS)[number][0];

export default function ActivityPage() {
  const { org } = useOrg();
  const asked = useSearchParams().get("actor");
  const actor: Actor = ACTORS.some(([id]) => id === asked) ? (asked as Actor) : "all";
  const [paging, setPaging] = useState({ actor, page: 1 });
  const page = paging.actor === actor ? paging.page : 1;
  const me = useApi<Me>("me");
  const filter = actor === "all" ? "" : `&actor=${actor}`;
  const { data, error, mutate } = useApi<Page<Activity>>(`orgs/${org.id}/activity?page=${page}&pageSize=50${filter}`);
  const who = (a: Activity) =>
    ({ agent: "Agent", system: "System", user: a.actorId === me.data?.id ? "You" : "Team member" })[a.actorType];

  const today = dayKey(new Date(), org.timezone);
  const dayName = (day: string) =>
    day === today
      ? "Today"
      : day === addDays(today, -1)
        ? "Yesterday"
        : new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(
            new Date(`${day}T00:00:00Z`),
          );

  return (
    <>
      <Title
        text="A permanent record of what people and the agent did. It cannot be edited."
        action={
          <span className="inline-flex items-center gap-2 rounded-full border border-lattice bg-pane px-3 py-1.5 text-sm font-semibold text-soft">
            <Lock aria-hidden className="size-4" />
            Read-only record
          </span>
        }
      >
        Activity
      </Title>
      <Tabs
        look="pills"
        label="Show activity by"
        current={actor}
        items={ACTORS.map(([id, label]) => ({
          id,
          label,
          href: id === "all" ? `/app/${org.id}/activity` : `/app/${org.id}/activity?actor=${id}`,
        }))}
      />
      <Loaded
        data={data}
        error={error}
        retry={() => void mutate()}
        rows={6}
        empty={
          data?.pagination.totalItems === 0 ? (
            <Empty title="No activity yet" icon={History}>
              Actions show up here as they happen.
            </Empty>
          ) : (
            false
          )
        }
      >
        {(list) => {
          const days = new Map<string, Activity[]>();
          for (const a of list.data) {
            const key = dayKey(a.createdAt, org.timezone);
            days.set(key, [...(days.get(key) ?? []), a]);
          }
          return (
            <>
              <section className="card grid gap-5 p-4 sm:p-5">
                {[...days].map(([day, items]) => (
                  <section key={day} className="grid gap-1">
                    <h2 className="text-xs font-extrabold tracking-wide text-soft uppercase">{dayName(day)}</h2>
                    <ul className="divide-y divide-[#edf0f7]">
                      {items.map((a) => {
                        const [Icon, tone] = icon(a.action);
                        const person = who(a);
                        return (
                          <li
                            key={a.id}
                            className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]"
                          >
                            <IconTile icon={Icon} tone={tone} />
                            <p className="font-semibold break-words">
                              {sentence(a.action)}
                              {typeof a.detail.title === "string" ? (
                                <span className="font-normal text-soft">: {a.detail.title}</span>
                              ) : null}
                            </p>
                            <p className="col-start-2 flex items-center gap-3 text-sm sm:col-start-auto">
                              <span
                                className={`rounded-full px-2.5 py-0.5 font-bold ${person === "You" ? "bg-wash text-[#1f3fa8]" : person === "Agent" ? "bg-[#efe7ff] text-[#5b3cc4]" : "bg-[#eceef4] text-soft"}`}
                              >
                                {person}
                              </span>
                              <time dateTime={a.createdAt} className="text-soft">
                                {showTime(a.createdAt, org.timezone)}
                              </time>
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </section>
              <Pager
                page={page}
                size={50}
                total={list.pagination.totalItems}
                onPage={(p) => setPaging({ actor, page: p })}
              />
            </>
          );
        }}
      </Loaded>
    </>
  );
}

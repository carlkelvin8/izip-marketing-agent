"use client";

import { channelName, type Content } from "@/lib/api";
import { dayKey, showTime } from "@/lib/time";

const name = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", ...options }).format(new Date(`${day}T00:00:00Z`));

/** Days as window panes. A pane lights up when something is planned or was posted on it. */
export function Lattice({
  days,
  items,
  timeZone,
  onOpen,
  month,
}: {
  days: string[];
  items: Content[];
  timeZone: string;
  onOpen: (item: Content) => void;
  month?: string;
}) {
  const today = dayKey(new Date(), timeZone);
  const byDay = new Map<string, Content[]>();
  for (const item of items) {
    if (!item.scheduledFor || item.status === "archived") continue;
    const key = dayKey(item.scheduledFor, timeZone);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }
  return (
    <ol className="grid gap-2 sm:grid-cols-7">
      {days.map((day) => {
        const list = byDay.get(day) ?? [];
        const outside = month !== undefined && !day.startsWith(month);
        const isToday = day === today;
        const look = isToday
          ? "bg-lagoon text-on-lagoon"
          : list.length
            ? "border border-lattice bg-pane"
            : "border border-dashed border-lattice bg-pearl";
        return (
          <li
            key={day}
            className={`min-w-0 gap-3 rounded-sm p-2.5 sm:grid sm:min-h-32 sm:content-start sm:gap-2 ${look} ${list.length || isToday || !month ? "flex" : "hidden"} ${outside ? "opacity-60" : ""}`}
          >
            <p className="flex w-24 shrink-0 items-baseline justify-between gap-1 sm:w-auto">
              <span
                className={`text-xs font-bold uppercase ${isToday ? "text-[#dbe5ff]" : "text-soft"} ${month ? "sm:sr-only" : ""}`}
              >
                {name(day, { weekday: "short" })}{" "}
              </span>
              <span className="text-xl leading-none font-extrabold">{name(day, { day: "numeric" })}</span>
              <span className="sr-only"> {name(day, { month: "short" })}</span>
              {isToday ? <span className="sr-only"> (today)</span> : null}
            </p>
            <ul className="grid min-w-0 flex-1 gap-1.5">
              {list.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="block min-h-11 w-full rounded-xs border-l-3 border-lagoon bg-pane px-2 py-1.5 text-left text-xs leading-snug text-ink shadow-sm hover:bg-wash sm:min-h-0"
                  >
                    <span className="block font-bold">
                      {item.scheduledFor ? showTime(item.scheduledFor, timeZone) : null} {channelName(item.channel)}
                      {item.status === "posted" ? ", posted" : ""}
                    </span>
                    <span className="line-clamp-2 break-words">{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

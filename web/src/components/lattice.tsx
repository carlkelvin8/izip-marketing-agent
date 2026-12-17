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
    <ol className="grid gap-1 bg-lattice p-1 sm:grid-cols-7">
      {days.map((day) => {
        const list = byDay.get(day) ?? [];
        const outside = month !== undefined && !day.startsWith(month);
        return (
          <li
            key={day}
            className={`min-w-0 gap-3 p-2 sm:block sm:min-h-32 ${list.length ? "flex bg-lit text-on-lit" : `bg-pane ${month ? "hidden" : "flex"}`} ${outside ? "opacity-60" : ""}`}
          >
            <p className={`w-24 shrink-0 text-sm sm:w-auto ${day === today ? "font-bold" : ""}`}>
              <span className={month ? "sm:sr-only" : ""}>{name(day, { weekday: "short" })} </span>
              <span className={day === today ? "rounded-xs bg-ink px-1.5 text-pearl" : ""}>
                {name(day, { day: "numeric" })}
              </span>
              <span className={month ? "sm:sr-only" : ""}> {name(day, { month: "short" })}</span>
              {day === today ? <span className="sr-only"> (today)</span> : null}
            </p>
            <ul className="grid min-w-0 flex-1 gap-1 sm:mt-1">
              {list.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="block min-h-11 w-full rounded-xs px-1 py-1 text-left text-sm leading-tight hover:bg-on-lit hover:text-lit sm:min-h-0"
                  >
                    <span className="block font-semibold">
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

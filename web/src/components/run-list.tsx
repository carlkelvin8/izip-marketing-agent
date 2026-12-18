import { CalendarClock, ClipboardList } from "lucide-react";
import Link from "next/link";
import type { Run } from "@/lib/api";
import { showDateTime } from "@/lib/time";
import { IconTile, Status } from "./ui";

export function RunList({ runs, orgId, timeZone }: { runs: Run[]; orgId: string; timeZone: string }) {
  return (
    <ul className="divide-y divide-[#edf0f7]">
      {runs.map((run) => (
        <li key={run.id}>
          <Link
            href={`/app/${orgId}/work/${run.id}`}
            className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-1 rounded-sm px-2 py-3 hover:bg-pearl sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]"
          >
            <IconTile icon={run.trigger === "schedule" ? CalendarClock : ClipboardList} />
            <span className="grid min-w-0 gap-0.5">
              <span className="line-clamp-2 font-semibold break-words">{run.objective}</span>
              <span className="text-sm text-soft">
                {run.trigger === "schedule" ? "On schedule, " : ""}
                {showDateTime(run.createdAt, timeZone)}
              </span>
            </span>
            <span className="col-start-2 sm:col-start-auto">
              <Status
                value={run.status}
                label={run.isObjectiveMet === false && run.status === "succeeded" ? "Partly done" : undefined}
              />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

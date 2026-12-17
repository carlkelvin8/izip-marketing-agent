import Link from "next/link";
import type { Run } from "@/lib/api";
import { showDateTime } from "@/lib/time";
import { Status } from "./ui";

export function RunList({ runs, orgId, timeZone }: { runs: Run[]; orgId: string; timeZone: string }) {
  return (
    <ul className="divide-y divide-lattice border-y border-lattice">
      {runs.map((run) => (
        <li key={run.id}>
          <Link
            href={`/app/${orgId}/work/${run.id}`}
            className="grid gap-x-6 gap-y-1 px-1 py-3 hover:bg-wash sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          >
            <span className="line-clamp-2 font-medium break-words">{run.objective}</span>
            <span className="flex flex-wrap items-center gap-x-4">
              <span className="text-sm text-soft">
                {run.trigger === "schedule" ? "On schedule, " : ""}
                {showDateTime(run.createdAt, timeZone)}
              </span>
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

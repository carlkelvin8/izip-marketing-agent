"use client";

import { CircleAlert, CircleCheck, X } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { dismissToast, listToasts, subscribeToasts, type Toast } from "@/lib/toasts";

const none: Toast[] = [];

/**
 * Where toasts appear. Both live regions stay on the page, so screen readers hear each new message:
 * good news politely, errors at once.
 */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, listToasts, () => none);
  const region = (tone: Toast["tone"]) => (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className="pointer-events-none fixed right-4 bottom-4 left-4 z-50 grid justify-items-end gap-2 sm:left-auto"
    >
      {toasts
        .filter((t) => t.tone === tone)
        .map((t) => (
          <div
            key={t.id}
            className={`toast-in pointer-events-auto flex max-w-md items-center gap-3 rounded-sm py-2.5 pr-2 pl-4 font-semibold shadow-xl ${
              t.tone === "bad" ? "bg-bad text-[#fff]" : "bg-ink text-[#fff]"
            }`}
          >
            {t.tone === "bad" ? (
              <CircleAlert aria-hidden className="size-5 shrink-0" />
            ) : (
              <CircleCheck aria-hidden className="size-5 shrink-0 text-[#34d399]" />
            )}
            <p className="min-w-0 break-words">
              {t.message}
              {t.href ? (
                <>
                  {" "}
                  <Link href={t.href} className="text-[#8fb0ff] underline" onClick={() => dismissToast(t.id)}>
                    {t.linkText ?? "View"}
                  </Link>
                </>
              ) : null}
            </p>
            <button
              type="button"
              aria-label="Close message"
              onClick={() => dismissToast(t.id)}
              className="grid size-10 shrink-0 place-items-center rounded-sm text-[#ffffffb3] hover:bg-[#ffffff1a] hover:text-[#fff]"
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        ))}
    </div>
  );
  return (
    <>
      {region("good")}
      {region("bad")}
    </>
  );
}

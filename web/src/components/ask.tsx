"use client";

import { Compass, type LucideIcon, Play, Sparkles, SquarePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { can, type Run, send, useAction } from "@/lib/api";
import { useOrg } from "./shell";
import { Button, ErrorNote } from "./ui";

const IDEAS: [string, LucideIcon][] = [
  ["Create a marketing strategy for the next three months", Compass],
  ["Draft five Facebook posts for next week and schedule them", SquarePen],
  ["What do you still need to know about our business?", Sparkles],
];

export function Ask() {
  const { org } = useOrg();
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [objective, setObjective] = useState("");
  // Same key for a retry of the same words, so a lost reply never starts the work twice.
  const intent = useRef({ text: "", key: "" });
  const id = useId();

  if (!can(org.role, "editor")) return null;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = objective.trim();
    if (intent.current.text !== text) intent.current = { text, key: crypto.randomUUID() };
    void run(async () => {
      const started = await send<Run>(
        "POST",
        `v1/orgs/${org.id}/runs`,
        { objective: text },
        { "Idempotency-Key": intent.current.key },
      );
      router.push(`/app/${org.id}/work/${started.id}`);
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="grid gap-3 rounded-[1.125rem] border-2 border-lagoon bg-pane p-4 shadow-[0_10px_30px_rgb(31_79_214/0.12)] focus-within:shadow-[0_0_0_4px_rgb(31_79_214/0.18)] sm:p-5">
        <label htmlFor={id} className="font-bold">
          What should your marketing team do?
        </label>
        <textarea
          id={id}
          required
          maxLength={4000}
          placeholder="For example: plan our posts for the school opening"
          className="min-h-20 w-full resize-y bg-transparent text-lg outline-none placeholder:text-[#8a92ad]"
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-1 basis-80 flex-wrap gap-2">
            {IDEAS.map(([idea, Icon]) => (
              <button
                key={idea}
                type="button"
                onClick={() => setObjective(idea)}
                className="inline-flex min-h-10 items-center gap-2 rounded-full bg-wash px-3.5 py-1.5 text-left text-sm font-semibold text-[#1f3fa8] hover:bg-[#d5e0ff]"
              >
                <Icon aria-hidden className="size-4 shrink-0" />
                {idea}
              </button>
            ))}
          </div>
          <Button
            type="submit"
            look="primary"
            busy={busy}
            disabled={!objective.trim() || org.aiMode === "not_configured"}
          >
            {busy ? null : <Play aria-hidden className="size-4" />}
            Start work
          </Button>
        </div>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { can, type Run, send, useAction } from "@/lib/api";
import { useOrg } from "./shell";
import { Button, ErrorNote, Field } from "./ui";

const IDEAS = [
  "Create a marketing strategy for the next three months",
  "Draft five Facebook posts for next week and schedule them",
  "What do you still need to know about our business?",
];

export function Ask() {
  const { org } = useOrg();
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [objective, setObjective] = useState("");
  // Same key for a retry of the same words, so a lost reply never starts the work twice.
  const intent = useRef({ text: "", key: "" });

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
      <Field label="What should your marketing team do?">
        {(p) => (
          <textarea
            {...p}
            required
            maxLength={4000}
            className="field min-h-24 text-lg"
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
            }}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-start gap-3">
        <Button
          type="submit"
          look="primary"
          busy={busy}
          disabled={!objective.trim() || org.aiMode === "not_configured"}
        >
          Start work
        </Button>
        <div className="flex flex-1 flex-wrap gap-2">
          {IDEAS.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => setObjective(idea)}
              className="min-h-11 rounded-sm border border-lattice px-3 py-2 text-left text-sm text-soft hover:bg-wash hover:text-ink"
            >
              {idea}
            </button>
          ))}
        </div>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}

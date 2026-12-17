"use client";

import { useState } from "react";
import { useOrg } from "@/components/shell";
import { Button, Dialog, ErrorNote, Field, Loaded, Notice, Title } from "@/components/ui";
import { agentName, can, leaveTo, type Org, type Schedule, send, usd, type Usage, useAction, useApi } from "@/lib/api";
import { showDateTime } from "@/lib/time";

const MODES: [Org["autonomyMode"], string, string][] = [
  ["manual", "Ask before every action", "The agent writes drafts. Everything else waits for you."],
  ["semi", "Ask before anything risky", "It may note what it learned. Scheduling and strategy changes wait for you."],
  ["autonomous", "Act within what you allow", "What you tick below happens without asking. The rest still waits."],
];
const ACTIONS: Record<string, string> = {
  schedule_content: "Put content on the calendar",
  activate_strategy: "Activate a new strategy",
};

function Autonomy() {
  const { org, refresh } = useOrg();
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState(org.autonomyMode);
  const [allowed, setAllowed] = useState(org.autoActions);
  const [saved, setSaved] = useState(false);
  const admin = can(org.role, "admin");
  const save = () =>
    run(async () => {
      await send("PATCH", `v1/orgs/${org.id}`, { autonomyMode: mode, autoActions: allowed });
      setSaved(true);
      refresh();
    });
  return (
    <section className="grid gap-4">
      <h2>Freedom to act</h2>
      <fieldset disabled={!admin} className="grid gap-1" onChange={() => setSaved(false)}>
        <legend className="sr-only">How much the agent may do alone</legend>
        {MODES.map(([id, label, text]) => (
          <label key={id} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 bg-pane p-4 has-checked:bg-wash">
            <input
              type="radio"
              name="mode"
              className="mt-0.5 size-5 accent-lagoon"
              checked={mode === id}
              onChange={() => setMode(id)}
            />
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="text-soft">{text}</span>
            </span>
          </label>
        ))}
        {mode === "autonomous" ? (
          <div className="grid gap-1 p-4">
            <p className="font-semibold">Without asking, the agent may</p>
            {org.authorizableActions.map((a) => (
              <label key={a.name} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 accent-lagoon"
                  checked={allowed.includes(a.name)}
                  onChange={(e) =>
                    setAllowed(e.target.checked ? [...allowed, a.name] : allowed.filter((x) => x !== a.name))
                  }
                />
                {ACTIONS[a.name] ?? a.description}
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>
      <ErrorNote message={error} />
      {saved ? <Notice tone="good">Saved. This applies from the next action.</Notice> : null}
      {admin ? (
        <Button look="primary" busy={busy} className="justify-self-start" onClick={save}>
          Save
        </Button>
      ) : (
        <p className="text-soft">Only admins can change this.</p>
      )}
    </section>
  );
}

const LIMITS = [
  ["runLimitMicros", "Per task", 0.01, 20],
  ["dailyLimitMicros", "Per day", 0, 1000],
  ["monthlyLimitMicros", "Per month", 0, 1000],
] as const;

type Row = {
  agent: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
};

function Spending() {
  const { org, refresh } = useOrg();
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const usage = useApi<Usage & { last30Days: Row[] }>(`orgs/${org.id}/usage`);
  const admin = can(org.role, "admin");
  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const limits = LIMITS.map(([key]) => [key, Math.round(Number(form.get(key)) * 1e6)]);
      await send("PATCH", `v1/orgs/${org.id}`, Object.fromEntries(limits));
      setSaved(true);
      refresh();
      await usage.mutate();
    });
  };
  return (
    <section className="grid gap-4">
      <h2>AI spending limits</h2>
      <p className="max-w-prose text-soft">
        In US dollars, because AI providers charge in dollars. The agent checks the highest possible cost before each
        step and stops instead of going over. The {org.usage.planName} plan allows up to {usd(org.usage.planCapMicros)}{" "}
        a month.
      </p>
      <form onSubmit={save} onChange={() => setSaved(false)} className="grid gap-4">
        <fieldset disabled={!admin} className="grid gap-4 sm:grid-cols-3">
          {LIMITS.map(([key, label, min, max]) => (
            <Field key={key} label={label}>
              {(p) => (
                <input
                  {...p}
                  name={key}
                  type="number"
                  inputMode="decimal"
                  min={min}
                  max={max}
                  step="0.01"
                  required
                  className="field"
                  defaultValue={org[key] / 1e6}
                />
              )}
            </Field>
          ))}
        </fieldset>
        <ErrorNote message={error} />
        {saved ? <Notice tone="good">Limits saved.</Notice> : null}
        {admin ? (
          <Button type="submit" look="primary" busy={busy} className="justify-self-start">
            Save limits
          </Button>
        ) : null}
      </form>
      <h3 className="mt-2">Last 30 days</h3>
      <Loaded
        data={usage.data}
        error={usage.error}
        retry={() => void usage.mutate()}
        rows={1}
        empty={usage.data?.last30Days.length === 0 ? <p className="text-soft">No AI use yet.</p> : false}
      >
        {(u) => (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="AI use in the last 30 days">
            <table className="w-full min-w-xl text-left">
              <thead className="border-b border-edge text-sm text-soft">
                <tr>
                  {["Agent", "Model", "Calls", "Input tokens", "Output tokens", "Cost"].map((h, i) => (
                    <th key={h} scope="col" className={`py-2 pr-4 font-semibold ${i > 1 ? "text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-lattice">
                {u.last30Days.map((r) => (
                  <tr key={r.agent + r.model}>
                    <td className="py-2 pr-4">{agentName(r.agent)}</td>
                    <td className="py-2 pr-4">{r.model}</td>
                    {[r.calls, r.inputTokens, r.outputTokens].map((n, i) => (
                      <td key={i} className="py-2 pr-4 text-right">
                        {n.toLocaleString()}
                      </td>
                    ))}
                    <td className="py-2 pr-4 text-right">{usd(r.costMicros)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
    </section>
  );
}

const ROUTINES: Record<Schedule["kind"], [string, string]> = {
  daily_summary: ["Daily summary", "Counts what was made, what waits and what is due. Uses no AI."],
  weekly_plan: ["Weekly content plan", "Every Monday the agent plans and drafts the next seven days."],
  monthly_review: ["Monthly strategy review", "On the first of the month the agent reviews the strategy."],
};

function Routines() {
  const { org } = useOrg();
  const { busy, error, run } = useAction();
  const { data, error: failed, mutate } = useApi<{ data: Schedule[] }>(`orgs/${org.id}/schedules`);
  const locked = busy || !can(org.role, "manager");
  // The control answers at once and returns to the saved value if saving fails.
  const change = (kind: string, body: Partial<Schedule>) =>
    run(() =>
      mutate(
        async (list) => {
          const saved = await send<Schedule>("PATCH", `v1/orgs/${org.id}/schedules/${kind}`, body);
          return { data: (list?.data ?? []).map((s) => (s.kind === kind ? saved : s)) };
        },
        {
          optimisticData: (list) => ({
            data: (list?.data ?? []).map((s) => (s.kind === kind ? { ...s, nextRunAt: null, ...body } : s)),
          }),
          revalidate: false,
        },
      ),
    );
  return (
    <section className="grid gap-4">
      <h2>Routines</h2>
      <ErrorNote message={error} />
      <Loaded data={data} error={failed} retry={() => void mutate()}>
        {(list) => (
          <ul className="divide-y divide-lattice border-y border-lattice">
            {list.data.map((s) => {
              const [name, text] = ROUTINES[s.kind];
              return (
                <li key={s.kind} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
                  <label className="flex flex-1 basis-72 gap-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-5 shrink-0 accent-lagoon"
                      checked={s.isEnabled}
                      disabled={locked}
                      onChange={(e) => change(s.kind, { isEnabled: e.target.checked })}
                    />
                    <span>
                      <span className="block font-semibold">{name}</span>
                      <span className="text-soft">{text}</span>
                      {s.isEnabled && s.nextRunAt ? (
                        <span className="block text-sm">Next: {showDateTime(s.nextRunAt, org.timezone)}</span>
                      ) : null}
                    </span>
                  </label>
                  <select
                    aria-label={`Hour for ${name}`}
                    className="field w-32!"
                    value={s.hour}
                    disabled={locked}
                    onChange={(e) => change(s.kind, { hour: Number(e.target.value) })}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {h % 12 || 12}:00 {h < 12 ? "AM" : "PM"}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
    </section>
  );
}

function DeleteOrganization({ onClose }: { onClose: () => void }) {
  const { org } = useOrg();
  const { busy, error, run } = useAction();
  const [typed, setTyped] = useState("");
  const remove = () =>
    run(async () => {
      await send("DELETE", `v1/orgs/${org.id}`, { confirmName: typed });
      leaveTo("/app");
    });
  return (
    <Dialog title="Delete this organization?" onClose={onClose}>
      <p>
        The memory, documents, strategies, content and history of {org.name} will be gone for good. Download everything
        first if you may need it.
      </p>
      <Field label={`Type “${org.name}” to confirm`}>
        {(p) => (
          <input {...p} className="field" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        )}
      </Field>
      <ErrorNote message={error} />
      <div className="flex flex-wrap gap-2">
        <Button look="danger" busy={busy} disabled={typed !== org.name} onClick={remove}>
          Delete for good
        </Button>
        <Button onClick={onClose}>Keep it</Button>
      </div>
    </Dialog>
  );
}

function YourData() {
  const { org } = useOrg();
  const { busy, error, run } = useAction();
  const [deleting, setDeleting] = useState(false);
  if (!can(org.role, "admin")) return null;
  const download = () =>
    run(async () => {
      const data = await send<object>("GET", `v1/orgs/${org.id}/export`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "izip-export.json";
      link.click();
      URL.revokeObjectURL(url);
    });
  return (
    <section className="grid gap-4">
      <h2>Your data</h2>
      <ErrorNote message={error} />
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={download}>
          Download everything
        </Button>
        {org.role === "owner" ? (
          <Button look="danger" onClick={() => setDeleting(true)}>
            Delete this organization
          </Button>
        ) : null}
      </div>
      {deleting ? <DeleteOrganization onClose={() => setDeleting(false)} /> : null}
    </section>
  );
}

export default function SettingsPage() {
  return (
    <>
      <Title>Settings</Title>
      <div className="grid max-w-3xl gap-12">
        <Autonomy />
        <Spending />
        <Routines />
        <YourData />
      </div>
    </>
  );
}

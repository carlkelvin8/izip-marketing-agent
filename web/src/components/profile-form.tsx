"use client";

import { useState } from "react";
import { send, useAction } from "@/lib/api";
import { Button, ErrorNote, Field, Notice } from "./ui";

export type Profile = {
  industry: string | null;
  description: string | null;
  products: string | null;
  website: string | null;
  targetCustomers: string | null;
  location: string | null;
  objectives: string | null;
  monthlyBudgetPhp: number | null;
  personality: string | null;
  colors: string[];
  typography: string | null;
  language: "en" | "fil" | "taglish";
  competitors: string[];
  prohibitedTopics: string[];
  socialAccounts: string[];
  contentPreferences: string | null;
};

type Key = keyof Profile;
type Input = { key: Key; label: string; hint?: string; long?: boolean; list?: boolean; type?: string; max?: number };

const GROUPS: { title: string; more?: boolean; fields: Input[] }[] = [
  {
    title: "The business",
    fields: [
      { key: "industry", label: "Industry", hint: "For example: coffee shop, dental clinic, hardware store", max: 200 },
      { key: "description", label: "What the business does", long: true },
      {
        key: "products",
        label: "Products and services",
        long: true,
        hint: "Include prices only if the agent may use them in posts.",
      },
      { key: "location", label: "Location", max: 200 },
      { key: "website", label: "Website", type: "url", hint: "Starts with https://" },
    ],
  },
  {
    title: "Who it is for",
    fields: [
      { key: "targetCustomers", label: "Target customers", long: true },
      { key: "objectives", label: "What marketing should achieve", long: true },
      { key: "monthlyBudgetPhp", label: "Monthly marketing budget in pesos", type: "number" },
    ],
  },
  {
    title: "How it sounds and looks",
    more: true,
    fields: [
      { key: "personality", label: "Brand personality", long: true, hint: "For example: warm, playful, never pushy" },
      { key: "contentPreferences", label: "Content preferences", long: true },
      {
        key: "prohibitedTopics",
        label: "Never write about",
        list: true,
        long: true,
        hint: "One per line. Content that mentions these is refused.",
      },
      { key: "colors", label: "Brand colours", list: true, hint: "Like #0B5A76, separated by commas" },
      { key: "typography", label: "Fonts", max: 200 },
      { key: "competitors", label: "Competitors", list: true, long: true, hint: "One per line" },
      { key: "socialAccounts", label: "Social media accounts", list: true, long: true, hint: "One per line" },
    ],
  },
];

const show = (value: Profile[Key], long?: boolean) =>
  Array.isArray(value) ? value.join(long ? "\n" : ", ") : value === null ? "" : String(value);

export function ProfileForm({
  orgId,
  profile,
  finish = false,
  onSaved,
  readOnly = false,
}: {
  orgId: string;
  profile: Profile;
  finish?: boolean;
  onSaved: () => void;
  readOnly?: boolean;
}) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = { language: form.get("language") };
    for (const { key, list, long, type } of GROUPS.flatMap((g) => g.fields)) {
      const text = String(form.get(key) ?? "").trim();
      if (list)
        body[key] = text
          .split(long ? "\n" : ",")
          .map((t) => t.trim())
          .filter(Boolean);
      else body[key] = text === "" ? null : type === "number" ? Number(text) : text;
    }
    if (finish) body.isOnboarded = true;
    if (await run(() => send("PATCH", `v1/orgs/${orgId}/profile`, body))) {
      setSaved(true);
      onSaved();
    }
  };

  const fields = (inputs: Input[]) =>
    inputs.map(({ key, label, hint, long, type, max }) => (
      <Field key={key} label={label} hint={hint}>
        {(p) =>
          long ? (
            <textarea
              {...p}
              name={key}
              maxLength={4000}
              className="field min-h-24"
              defaultValue={show(profile[key], true)}
            />
          ) : (
            <input
              {...p}
              name={key}
              type={type ?? "text"}
              min={type === "number" ? 0 : undefined}
              step={type === "number" ? 1 : undefined}
              maxLength={max ?? 2000}
              className="field"
              defaultValue={show(profile[key])}
            />
          )
        }
      </Field>
    ));

  return (
    <form onSubmit={save} onChange={() => setSaved(false)}>
      <fieldset disabled={readOnly} className="grid max-w-2xl gap-8">
        {GROUPS.map((group) => {
          const language = group.more ? (
            <Field label="Language for content">
              {(p) => (
                <select {...p} name="language" className="field" defaultValue={profile.language}>
                  <option value="en">English</option>
                  <option value="fil">Filipino</option>
                  <option value="taglish">Taglish</option>
                </select>
              )}
            </Field>
          ) : null;
          return (
            <section key={group.title} className="grid gap-5">
              <h2>{group.title}</h2>
              {language}
              {fields(group.fields)}
            </section>
          );
        })}
        <ErrorNote message={error} />
        {saved && !finish ? <Notice tone="good">Saved. The agent uses this from its next task.</Notice> : null}
        {readOnly ? null : (
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" look="primary" busy={busy}>
              {finish ? "Save and open the command center" : "Save changes"}
            </Button>
            {finish ? <p className="text-sm text-soft">Nothing here is required. You can change it later.</p> : null}
          </div>
        )}
      </fieldset>
    </form>
  );
}

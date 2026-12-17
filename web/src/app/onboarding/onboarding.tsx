"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { type Profile, ProfileForm } from "@/components/profile-form";
import { Button, ErrorNote, Field, Loaded } from "@/components/ui";
import { send, useAction, useApi } from "@/lib/api";

const ZONES = Intl.supportedValuesOf("timeZone");
const deviceZone = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return ZONES.includes(zone) ? zone : "Asia/Manila";
};
const never = () => () => {};

function CreateOrg() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const zone = useSyncExternalStore(never, deviceZone, () => "Asia/Manila");
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { name, timezone } = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      const org = await send<{ id: string }>("POST", "v1/orgs", { name, timezone });
      router.replace(`/onboarding?org=${org.id}`);
    });
  };
  return (
    <form onSubmit={submit} className="grid max-w-xl gap-5">
      <Field label="Business name">
        {(p) => <input {...p} name="name" required maxLength={120} autoComplete="organization" className="field" />}
      </Field>
      <Field label="Time zone" hint="Posts and reports follow this time.">
        {(p) => (
          <select {...p} key={zone} name="timezone" defaultValue={zone} className="field">
            {ZONES.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        )}
      </Field>
      <ErrorNote message={error} />
      <Button type="submit" look="primary" busy={busy} className="justify-self-start">
        Continue
      </Button>
    </form>
  );
}

function Details({ org }: { org: string }) {
  const router = useRouter();
  const { data, error, mutate } = useApi<Profile>(`orgs/${org}/profile`, { revalidateOnFocus: false });
  return (
    <Loaded data={data} error={error} retry={() => void mutate()} rows={6}>
      {(profile) => <ProfileForm orgId={org} profile={profile} finish onSaved={() => router.replace(`/app/${org}`)} />}
    </Loaded>
  );
}

export function Onboarding({ org }: { org?: string }) {
  return (
    <main className="mx-auto grid max-w-3xl gap-8 px-4 py-10 sm:px-8">
      <header className="grid gap-2">
        <p className="text-sm text-soft">Step {org ? 2 : 1} of 2</p>
        <h1>{org ? "Tell your marketing team about the business" : "Set up your business"}</h1>
        <p className="max-w-prose text-soft">
          {org
            ? "The agent writes only from what you tell it here. What you leave out, it will name as missing instead of making it up."
            : "Each business has its own memory, plans and content. Nothing is shared between businesses."}
        </p>
      </header>
      {org ? <Details org={org} /> : <CreateOrg />}
    </main>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Loaded } from "@/components/ui";
import { type Me, useApi } from "@/lib/api";

/** Sends people to their organization, or to setup when they have none. */
export function Home() {
  const router = useRouter();
  const { data, error, mutate } = useApi<Me>("me");
  useEffect(() => {
    if (!data) return;
    const org = data.organizations[0];
    router.replace(org ? `/app/${org.id}` : "/onboarding");
  }, [data, router]);
  return (
    <main className="mx-auto max-w-3xl p-6">
      <Loaded data={undefined} error={error} retry={() => void mutate()}>
        {() => null}
      </Loaded>
    </main>
  );
}

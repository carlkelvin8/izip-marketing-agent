import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { hasSession } from "@/lib/server/auth";

export const metadata: Metadata = { title: "Command center" };

export default async function OrgLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ org: string }>;
}) {
  if (!(await hasSession())) redirect("/login");
  const { org } = await params;
  return (
    <Shell key={org} orgId={org}>
      {children}
    </Shell>
  );
}

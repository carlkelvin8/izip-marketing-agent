import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSession } from "@/lib/server/auth";
import { Onboarding } from "./onboarding";

export const metadata: Metadata = { title: "Set up your business" };

export default async function Page({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  if (!(await hasSession())) redirect("/login");
  return <Onboarding org={(await searchParams).org} />;
}

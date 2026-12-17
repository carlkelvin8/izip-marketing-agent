import type { Metadata, Viewport } from "next";
import { AuthPage } from "@/components/auth-page";

export const metadata: Metadata = { title: "Create account" };

export const viewport: Viewport = { themeColor: "#1f4fd6" };

export default function Page() {
  return <AuthPage mode="register" />;
}

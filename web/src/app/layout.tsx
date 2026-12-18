import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { brandFonts } from "@/components/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Izip Marketing Agent", template: "%s | Izip Marketing Agent" },
  description: "Your marketing team. Powered by intelligence.",
};
export const viewport: Viewport = {
  themeColor: "#f6f7fb",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page renders per request, so Next.js can add the script nonce the security policy requires.
  await connection();
  return (
    <html lang="en" className={brandFonts}>
      <body>{children}</body>
    </html>
  );
}

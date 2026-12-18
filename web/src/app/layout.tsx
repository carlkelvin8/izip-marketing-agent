import type { Metadata, Viewport } from "next";
import { brandFonts } from "@/components/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Izip Marketing Agent", template: "%s | Izip Marketing Agent" },
  description: "Your marketing team. Powered by intelligence.",
};
export const viewport: Viewport = {
  themeColor: "#f6f7fb",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={brandFonts}>
      <body>{children}</body>
    </html>
  );
}

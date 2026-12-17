import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const font = Schibsted_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-family" });

export const metadata: Metadata = {
  title: { default: "Izip Marketing Agent", template: "%s | Izip Marketing Agent" },
  description: "Your marketing team. Powered by intelligence.",
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f0f3f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1a21" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("theme")?.value;
  return (
    <html lang="en" className={font.variable} data-theme={theme === "light" || theme === "dark" ? theme : undefined}>
      <body>{children}</body>
    </html>
  );
}

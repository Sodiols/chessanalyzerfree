import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { site } from "@/config/site";
import { publicEnv } from "@/config/env";
import { SessionProvider } from "@/features/accounts/session";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(publicEnv.siteUrl ?? "http://localhost:3000"),
  title: { default: `${site.name}: ${site.tagline}`, template: `%s | ${site.name}` },
  description: site.description,
  applicationName: site.name,
  openGraph: { type: "website", siteName: site.name, title: site.name, description: site.description },
};
export const viewport: Viewport = { themeColor: "#15181a", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered per request so its scripts carry a fresh CSP nonce.
  await connection();
  return (
    <html lang="en">
      {/* Browser extensions such as ColorZilla add attributes to body before React starts. This covers that one tag only. */}
      <body suppressHydrationWarning>
        <a href="#main" className="sr-only z-50 rounded-md bg-emerald px-4 py-2 text-emerald-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
          Skip to content
        </a>
        <SessionProvider>
          <Header />
          <main id="main" className="mx-auto max-w-[100rem] px-4 lg:px-6">
            {children}
          </main>
        </SessionProvider>
      </body>
    </html>
  );
}

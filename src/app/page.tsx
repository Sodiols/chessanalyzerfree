import type { Metadata } from "next";
import { Page } from "@/components/page";
import { site } from "@/config/site";
import { ImportPanel } from "@/features/imports/import-panel";
import { TryPosition } from "./_components/try-position";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <Page>
      <div className="grid items-start gap-x-14 gap-y-12 pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:pt-16">
        <div>
          <h1 className="text-3xl sm:text-[2.6rem]" style={{ fontStretch: "116%" }}>
            {site.tagline}
          </h1>
          <p className="mt-4 max-w-xl text-lg text-soft">Import a finished game and Stockfish analyzes it in your browser. No account needed, and your games stay on this device.</p>
          <ImportPanel className="mt-8" />
        </div>
        <TryPosition />
      </div>
    </Page>
  );
}

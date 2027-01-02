import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { site } from "@/config/site";
import { ImportPanel } from "@/features/imports/import-panel";
import { LastReview } from "./_components/last-review";
import { TryPosition } from "./_components/try-position";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <Page>
      <div className="grid items-start gap-x-14 gap-y-12 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,29rem)] lg:pt-14">
        <div>
          <h1 className="text-[1.75rem] sm:text-[2.5rem]" style={{ fontStretch: "114%", lineHeight: 1.12 }}>
            {site.tagline.split(". ").map((part, i, all) => (
              <span key={part} className="block">
                {part}
                {i < all.length - 1 && ". "}
              </span>
            ))}
          </h1>
          <p className="mt-4 max-w-lg text-lg text-soft">Import a finished game. Stockfish grades every move in your browser and shows it on the piece. No account needed, and your games stay on this device.</p>
          <ImportPanel className="mt-7" />
          <p className="mt-5">
            No game at hand?{" "}
            <Link href="/studio" className="underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
              Set up a position
            </Link>{" "}
            and play or analyze it.
          </p>
          <LastReview />
        </div>
        <TryPosition />
      </div>
    </Page>
  );
}

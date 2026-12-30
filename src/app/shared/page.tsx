import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { cloudEnabled } from "@/config/env";
import { SharedReport } from "./shared-report";

export const metadata: Metadata = { title: "Shared report", robots: { index: false, follow: false, noarchive: true }, referrer: "no-referrer" };
export default function SharedPage() {
  if (!cloudEnabled) notFound();
  return (
    <Page>
      <SharedReport />
    </Page>
  );
}

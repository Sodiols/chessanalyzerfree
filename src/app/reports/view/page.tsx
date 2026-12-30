import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/page";
import { Loading } from "@/components/ui/state";
import { LocalReport } from "./local-report";

export const metadata: Metadata = { title: "Game report", robots: { index: false } };
export default function ReportPage() {
  return (
    <Page>
      <Suspense fallback={<Loading />}>
        <LocalReport />
      </Suspense>
    </Page>
  );
}

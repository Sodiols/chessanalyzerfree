import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/page";
import { Loading } from "@/components/ui/state";
import { Retry } from "./retry";

export const metadata: Metadata = { title: "Retry a position", robots: { index: false } };
export default function RetryPage() {
  return (
    <Page>
      <Suspense fallback={<Loading />}>
        <Retry />
      </Suspense>
    </Page>
  );
}

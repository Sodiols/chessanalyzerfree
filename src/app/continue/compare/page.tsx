import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui/state";
import { ContinuePage } from "@/features/continue/continue-page";

export const metadata: Metadata = { title: "Compare two games", description: "Your continued game next to the original, step by step.", alternates: { canonical: "/continue/compare" }, robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ContinuePage compare />
    </Suspense>
  );
}

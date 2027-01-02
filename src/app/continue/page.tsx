import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui/state";
import { ContinuePage } from "@/features/continue/continue-page";

export const metadata: Metadata = { title: "Continue a game", description: "Play on from any moment of a game you imported.", alternates: { canonical: "/continue" }, robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ContinuePage />
    </Suspense>
  );
}

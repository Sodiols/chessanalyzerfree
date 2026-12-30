import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui/state";
import { Analyzer } from "./analyzer";

export const metadata: Metadata = { title: "Analyzer", description: "Replay a finished game, analyze it with Stockfish in your browser and see which decisions mattered.", alternates: { canonical: "/analyzer" } };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Analyzer />
    </Suspense>
  );
}

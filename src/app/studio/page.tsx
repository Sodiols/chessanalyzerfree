import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui/state";
import { Studio } from "@/features/studio/components/studio";

export const metadata: Metadata = { title: "Position Studio", description: "Set up any chess position, then play it against the computer, play both sides or analyze it in your browser.", alternates: { canonical: "/studio" } };

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Studio />
    </Suspense>
  );
}

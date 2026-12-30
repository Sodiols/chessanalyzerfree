"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-5xl">
      <EmptyState
        title="This screen stopped working"
        action={
          <>
            <Button variant="primary" onClick={reset}>
              Try again
            </Button>
            <Button asChild>
              <Link href="/analyzer">Open the analyzer</Link>
            </Button>
          </>
        }
      >
        Saved games and finished analysis are still in this browser. If it happens again, export your data in Settings before clearing anything.
      </EmptyState>
    </div>
  );
}

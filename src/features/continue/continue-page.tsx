"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading, PageHeader } from "@/components/ui/state";
import { useStore, useTable } from "@/features/storage/provider";
import type { LocalStore } from "@/features/storage/store";
import { ComparisonView } from "./comparison-view";
import { PracticeList } from "./practice-list";
import { readContinuation, type Continuation } from "./record";
import { Session } from "./session";

/** One continued game, or the list of all of them. */
export function ContinuePage({ compare = false }: { compare?: boolean }) {
  const id = useSearchParams().get("id");
  const store = useStore();
  const games = useTable("games");
  const [loaded, setLoaded] = useState<{ id: string; store: LocalStore; record: Continuation | null } | null>(null);
  useEffect(() => {
    if (!store || !id) return;
    let current = true;
    void store
      .get("continuations", id)
      .catch(() => undefined)
      .then((row) => current && setLoaded({ id, store, record: readContinuation(row) }));
    return () => {
      current = false;
    };
  }, [store, id]);

  if (!store || !games) return <Loading>Opening your games…</Loading>;
  if (!id)
    return (
      <div className="mx-auto max-w-5xl pb-16">
        <PageHeader title="Continued games">Moments from your games that you played on from. Open a game in the analyzer and choose “Continue from here” to start one.</PageHeader>
        <PracticeList />
      </div>
    );
  if (loaded?.id !== id || loaded.store !== store) return <Loading>Opening the game…</Loading>;
  const { record } = loaded;
  if (!record)
    return (
      <EmptyState
        title="This continued game cannot be opened"
        action={
          <Button asChild variant="primary">
            <Link href="/continue">See the others</Link>
          </Button>
        }
      >
        It is not in this browser, or it was damaged. Your imported games are not affected.
      </EmptyState>
    );
  const View = compare ? ComparisonView : Session;
  return <View key={id} record={record} store={store} hasOriginal={games.some((g) => g.id === record.original.gameId)} />;
}

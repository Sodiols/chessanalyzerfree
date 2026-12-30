"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { openStore, type LocalStore, type TableName, type Tables } from "./store";

const Context = createContext<LocalStore | null>(null);

/** Opens the database for one identity. A new identity closes the old store before anything can read from it. */
export function StoreProvider({ identity, children }: { identity: string; children: ReactNode }) {
  const [store, setStore] = useState<LocalStore | null>(null);
  useEffect(() => {
    let current: LocalStore | null = null;
    let cancelled = false;
    void openStore(identity).then((opened) => {
      if (cancelled) return opened.close();
      current = opened;
      setStore(opened);
    });
    return () => {
      cancelled = true;
      setStore(null);
      current?.close();
    };
  }, [identity]);
  return <Context value={store?.identity === identity ? store : null}>{children}</Context>;
}

/** Null until the local database is open. */
export const useStore = () => useContext(Context);

/** Live rows of one table. Undefined while loading. */
export function useTable<T extends TableName>(table: T): Tables[T][] | undefined {
  const store = useStore();
  const [rows, setRows] = useState<{ store: LocalStore; rows: Tables[T][] }>();
  const reload = useCallback(async () => {
    if (!store) return;
    try {
      setRows({ store, rows: await store.all(table) });
    } catch {
      // The store was closed while switching accounts. The next store loads its own rows.
    }
  }, [store, table]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from IndexedDB, an external system
    void reload();
    return store?.subscribe(() => void reload());
  }, [store, reload]);
  return rows && rows.store === store ? rows.rows : undefined;
}

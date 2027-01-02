import { deleteDB, openDB, type IDBPDatabase } from "idb";
import type { Game } from "@/domain/game";
import type { GameAnalysis } from "@/features/analysis/analyze-game";
import type { SearchResult } from "@/features/analysis/engine/types";
import type { Continuation } from "@/features/continue/record";
import type { SavedPosition } from "@/features/studio/library/record";
import type { Attempt, Puzzle, Schedule } from "@/features/training/types";

export const SCHEMA_VERSION = 3;

export type SyncState = { id: string; state: "pending" | "saved" | "failed"; error?: string; cloudId?: string; updatedAt: string };
export type LinkedPlayer = { id: string; provider: "chesscom" | "lichess"; username: string; verified: boolean; lastSync?: string; addedAt: string };

export type Tables = {
  games: Game;
  analyses: GameAnalysis;
  evals: { key: string; value: SearchResult; usedAt: number };
  /** Where a Chess.com game was last seen, so its link resolves without asking for the player and month. */
  gameIndex: { key: string; username: string; month: string };
  puzzles: Puzzle;
  attempts: Attempt;
  schedules: Schedule;
  players: LinkedPlayer;
  sync: SyncState;
  prefs: { key: string; value: unknown };
  /** Made in Position Studio. Apart from `games`, so nothing in it can reach the statistics. */
  positions: SavedPosition;
  /** Games that go on from a moment of an imported one. Each holds its own copy of what it needs, so the imported game is never touched. */
  continuations: Continuation;
};
export type TableName = keyof Tables;

const KEY_PATHS: Record<TableName, string> = {
  games: "id",
  analyses: "gameId",
  evals: "key",
  gameIndex: "key",
  puzzles: "id",
  attempts: "id",
  schedules: "puzzleId",
  players: "id",
  sync: "id",
  prefs: "key",
  positions: "id",
  continuations: "id",
};
/** Tables that came after the first version, with the version that added them. */
const ADDED: Partial<Record<TableName, number>> = { positions: 2, continuations: 3 };
export const TABLES = Object.keys(KEY_PATHS) as TableName[];

export class StorageFull extends Error {
  constructor() {
    super("This browser has no space left for more games. Delete some saved games in Settings, or export them first.");
    this.name = "StorageFull";
  }
}

/** Same interface over IndexedDB and memory, so private windows without storage still work until they close. */
export interface LocalStore {
  readonly identity: string;
  readonly persistent: boolean;
  get<T extends TableName>(table: T, key: string): Promise<Tables[T] | undefined>;
  all<T extends TableName>(table: T): Promise<Tables[T][]>;
  put<T extends TableName>(table: T, value: Tables[T]): Promise<void>;
  remove(table: TableName, key: string): Promise<void>;
  clear(table: TableName): Promise<void>;
  count(table: TableName): Promise<number>;
  /** Removes the least recently used entries until `keep` remain. */
  trimEvals(keep: number): Promise<void>;
  destroy(): Promise<void>;
  close(): void;
  subscribe(listener: () => void): () => void;
}

class Listeners {
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  emit() {
    this.listeners.forEach((l) => l());
  }
}

const databaseName = (identity: string) => `chess-analysis:${identity}`;
const isQuota = (error: unknown) => error instanceof DOMException && error.name === "QuotaExceededError";

class IndexedStore extends Listeners implements LocalStore {
  readonly persistent = true;
  constructor(
    readonly identity: string,
    private readonly db: IDBPDatabase,
  ) {
    super();
  }
  get = async <T extends TableName>(table: T, key: string) => (await this.db.get(table, key)) as Tables[T] | undefined;
  all = async <T extends TableName>(table: T) => (await this.db.getAll(table)) as Tables[T][];
  count = (table: TableName) => this.db.count(table);
  async put<T extends TableName>(table: T, value: Tables[T]) {
    try {
      await this.db.put(table, value);
    } catch (error) {
      if (!isQuota(error)) throw error;
      // Cached searches can be recomputed, so they go before anything the person saved.
      await this.db.clear("evals");
      try {
        await this.db.put(table, value);
      } catch (again) {
        throw isQuota(again) ? new StorageFull() : again;
      }
    }
    if (table !== "evals") this.emit();
  }
  async remove(table: TableName, key: string) {
    await this.db.delete(table, key);
    this.emit();
  }
  async clear(table: TableName) {
    await this.db.clear(table);
    this.emit();
  }
  async trimEvals(keep: number) {
    const tx = this.db.transaction("evals", "readwrite");
    let extra = (await tx.store.count()) - keep;
    for (let cursor = extra > 0 ? await tx.store.index("usedAt").openCursor() : null; cursor && extra > 0; extra--) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
  }
  async destroy() {
    this.db.close();
    await deleteDB(databaseName(this.identity));
    this.emit();
  }
  close() {
    this.db.close();
  }
}

export class MemoryStore extends Listeners implements LocalStore {
  readonly persistent = false;
  private data = new Map<TableName, Map<string, unknown>>();
  constructor(readonly identity: string) {
    super();
  }
  private table(name: TableName) {
    if (!this.data.has(name)) this.data.set(name, new Map());
    return this.data.get(name)!;
  }
  get = async <T extends TableName>(table: T, key: string) => this.table(table).get(key) as Tables[T] | undefined;
  all = async <T extends TableName>(table: T) => [...this.table(table).values()] as Tables[T][];
  count = async (table: TableName) => this.table(table).size;
  async put<T extends TableName>(table: T, value: Tables[T]) {
    this.table(table).set((value as Record<string, unknown>)[KEY_PATHS[table]] as string, structuredClone(value));
    if (table !== "evals") this.emit();
  }
  async remove(table: TableName, key: string) {
    this.table(table).delete(key);
    this.emit();
  }
  async clear(table: TableName) {
    this.table(table).clear();
    this.emit();
  }
  async trimEvals(keep: number) {
    const rows = (await this.all("evals")).sort((a, b) => a.usedAt - b.usedAt);
    for (const row of rows.slice(0, Math.max(0, rows.length - keep))) this.table("evals").delete(row.key);
  }
  async destroy() {
    this.data.clear();
    this.emit();
  }
  close() {}
}

/** Each identity gets its own database: "guest" or "user-<id>". Nothing is shared between them. */
export async function openStore(identity: string): Promise<LocalStore> {
  try {
    const db = await openDB(databaseName(identity), SCHEMA_VERSION, {
      upgrade(database, oldVersion) {
        // A new table gets its version in ADDED. Released tables are never touched.
        for (const table of TABLES) {
          if (oldVersion >= (ADDED[table] ?? 1)) continue;
          const store = database.createObjectStore(table, { keyPath: KEY_PATHS[table] });
          if (table === "evals") store.createIndex("usedAt", "usedAt");
        }
      },
      blocking(_current, _blocked, event) {
        (event.target as IDBDatabase).close();
      },
    });
    return new IndexedStore(identity, db);
  } catch {
    return new MemoryStore(identity);
  }
}

export const MAX_CACHED_EVALS = 20_000;

export function evalCache(store: LocalStore) {
  return {
    async get(key: string) {
      const row = await store.get("evals", key);
      if (row) void store.put("evals", { ...row, usedAt: Date.now() }).catch(() => {});
      return row?.value;
    },
    put: (key: string, value: SearchResult) => store.put("evals", { key, value, usedAt: Date.now() }),
  };
}

export async function deleteGame(store: LocalStore, gameId: string) {
  for (const puzzle of await store.all("puzzles")) {
    if (puzzle.gameId !== gameId) continue;
    for (const attempt of await store.all("attempts")) if (attempt.puzzleId === puzzle.id) await store.remove("attempts", attempt.id);
    await store.remove("schedules", puzzle.id);
    await store.remove("puzzles", puzzle.id);
  }
  await store.remove("analyses", gameId);
  await store.remove("sync", gameId);
  await store.remove("games", gameId);
}

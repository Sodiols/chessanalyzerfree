import type { LocalStore } from "@/features/storage/store";
import { savedPositionSchema, type SavedPosition } from "./record";

/** Where saved positions live. The browser is the only one in use. See cloud.ts for the other. */
export interface PositionLibrary {
  list(): Promise<unknown[]>;
  save(record: SavedPosition): Promise<void>;
  remove(id: string): Promise<void>;
}

export const localLibrary = (store: LocalStore): PositionLibrary => ({
  list: () => store.all("positions"),
  save: (record) => store.put("positions", savedPositionSchema.parse(record)),
  remove: (id) => store.remove("positions", id),
});

export const copyOf = (record: SavedPosition): SavedPosition => {
  const now = new Date().toISOString();
  return { ...record, id: crypto.randomUUID(), name: `${record.name.slice(0, 113)} (copy)`, favorite: false, createdAt: now, updatedAt: now };
};

export function search(records: SavedPosition[], text: string, favorites: boolean): SavedPosition[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return records
    .filter((r) => (!favorites || r.favorite) && words.every((w) => `${r.name} ${r.description} ${r.notes}`.toLowerCase().includes(w)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

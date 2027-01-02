import type { SupabaseClient } from "@supabase/supabase-js";
import type { PositionLibrary } from "./library";
import { savedPositionSchema } from "./record";

/**
 * Saved positions in an account, for later. Nothing calls this yet, and no migration creates its table: docs/studio-cloud.sql holds
 * the proposal. The owner column fills itself and row level security does the rest.
 */
export const cloudLibrary = (client: SupabaseClient): PositionLibrary => {
  const table = () => client.from("positions");
  const check = ({ error }: { error: { message: string } | null }) => {
    if (error) throw new Error(error.message);
  };
  return {
    async list() {
      const { data, error } = await table().select("record").order("updated_at", { ascending: false });
      check({ error });
      return (data ?? []).map((row) => row.record as unknown);
    },
    async save(record) {
      const valid = savedPositionSchema.parse(record);
      check(await table().upsert({ id: valid.id, record: valid, updated_at: valid.updatedAt }, { onConflict: "owner,id" }));
    },
    async remove(id) {
      check(await table().delete().eq("id", id));
    },
  };
};

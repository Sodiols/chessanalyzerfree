import { z } from "@/config/zod";
import { sideSchema } from "@/domain/game";
import { draftSchema } from "../editor/draft";
import { spotAt, tipOf, treeSchema } from "../gameplay/tree";

export const endingSchema = z.object({ result: z.enum(["1-0", "0-1", "1/2-1/2"]), by: z.enum(["checkmate", "stalemate", "insufficient", "fivefold", "seventy-five", "resignation", "threefold", "fifty", "agreement"]) });

/** A game or an analysis that was started from a position. */
export const playedSchema = z.object({
  mode: z.enum(["both", "computer", "analyze"]),
  tree: treeSchema,
  at: z.number().int().min(0),
  end: endingSchema.nullable(),
  /** Only against the computer. */
  player: sideSchema.optional(),
  level: z.number().int().min(1).max(7).optional(),
});
export type Played = z.infer<typeof playedSchema>;

export const savedPositionSchema = z.object({
  /** The shape of this record. Raise it with any change, and keep reading the older ones. */
  version: z.literal(1),
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500),
  notes: z.string().max(5000),
  favorite: z.boolean(),
  /** What the editor shows. It can be unfinished. */
  draft: draftSchema,
  played: playedSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SavedPosition = z.infer<typeof savedPositionSchema>;

/** Null for a record that was damaged or written by a newer version. It is left alone, never repaired or deleted. */
export function readRecord(row: unknown): SavedPosition | null {
  const parsed = savedPositionSchema.safeParse(row);
  if (!parsed.success) return null;
  const { played } = parsed.data;
  if (!played) return parsed.data;
  try {
    spotAt(played.tree, tipOf(played.tree));
    return played.at <= played.tree.nodes.length && spotAt(played.tree, played.at) ? parsed.data : null;
  } catch {
    return null;
  }
}

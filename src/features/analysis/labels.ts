import type { Label } from "@/domain/scoring";

/** Color never carries meaning alone: each label also has a symbol and a name. */
export const LABEL_TONE: Record<Label, string> = {
  brilliant: "text-great",
  great: "text-great",
  book: "text-soft",
  best: "text-emerald",
  excellent: "text-emerald",
  good: "text-soft",
  forced: "text-soft",
  inaccuracy: "text-inaccuracy",
  mistake: "text-mistake",
  blunder: "text-blunder",
};

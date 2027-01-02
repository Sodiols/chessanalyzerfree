export type Profile = {
  /** Every new analysis is "standard". Saved ones from before 2027 can say "quick", which was shallower. */
  id: "quick" | "standard";
  depth: number;
  moveTimeMs: number;
  /** Second look at moves that may be errors or exceptional. */
  verify: { depth: number; moveTimeMs: number; lines: number; max: number };
};

/** The one analysis. Time caps protect slow devices, and the depth really reached is always reported. See docs/ARCHITECTURE.md. */
export const STANDARD: Profile = {
  id: "standard",
  depth: 16,
  moveTimeMs: 4000,
  verify: { depth: 18, moveTimeMs: 8000, lines: 3, max: 20 },
};

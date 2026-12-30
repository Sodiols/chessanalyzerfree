export type ProfileId = "quick" | "standard";

export type Profile = {
  id: ProfileId;
  name: string;
  hint: string;
  depth: number;
  moveTimeMs: number;
  /** Second look at moves that may be errors or exceptional. */
  verify: { depth: number; moveTimeMs: number; lines: number; max: number };
};

/** Time caps protect slow devices. Actual completed depth is always reported. See docs/ARCHITECTURE.md for measurements. */
export const PROFILES: Record<ProfileId, Profile> = {
  quick: {
    id: "quick",
    name: "Quick",
    hint: "Depth 12. Good for a first look and older phones.",
    depth: 12,
    moveTimeMs: 1500,
    verify: { depth: 14, moveTimeMs: 3000, lines: 2, max: 10 },
  },
  standard: {
    id: "standard",
    name: "Standard",
    hint: "Depth 16, with up to three lines at key moments.",
    depth: 16,
    moveTimeMs: 4000,
    verify: { depth: 18, moveTimeMs: 8000, lines: 3, max: 20 },
  },
};

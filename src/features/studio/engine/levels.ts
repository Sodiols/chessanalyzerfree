/**
 * How strong the computer plays. `skill` is Stockfish's own Skill Level option, which the pinned build offers from 0 to 20. Below 20
 * it sometimes picks a weaker move on purpose. Depth and time keep the lower levels short-sighted and the answers quick.
 * No ratings: nobody has measured these settings against people.
 */
export const LEVELS = [
  { id: 1, name: "Beginner", skill: 0, depth: 1, moveTimeMs: 300 },
  { id: 2, name: "Casual", skill: 3, depth: 3, moveTimeMs: 400 },
  { id: 3, name: "Intermediate", skill: 6, depth: 5, moveTimeMs: 600 },
  { id: 4, name: "Advanced", skill: 10, depth: 8, moveTimeMs: 1000 },
  { id: 5, name: "Expert", skill: 14, depth: 11, moveTimeMs: 1500 },
  { id: 6, name: "Master", skill: 18, depth: 14, moveTimeMs: 2500 },
  { id: 7, name: "Maximum strength", skill: 20, depth: 40, moveTimeMs: 4000 },
] as const;
export type LevelId = (typeof LEVELS)[number]["id"];
export const levelOf = (id: number) => LEVELS.find((l) => l.id === id) ?? LEVELS[2];

const KEY = "plytrace:level";
/** The level chosen last. */
export function savedLevel(): LevelId {
  try {
    return levelOf(Number(localStorage.getItem(KEY))).id;
  } catch {
    return LEVELS[2].id;
  }
}
export function saveLevel(id: LevelId) {
  try {
    localStorage.setItem(KEY, String(id));
  } catch {
    // Private windows can refuse storage. The choice then lasts for this game.
  }
}

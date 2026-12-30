import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { analyzeGame } from "@/features/analysis/analyze-game";
import { PROFILES } from "@/features/analysis/profiles";
import { load, memory } from "../helpers";
import { nodeEngine } from "../node-engine";
import { summarize } from "@/domain/scoring";
import judgments from "../fixtures/lichess-q7ZvsdUF.judgments.json";

describe("calibration against an independent analysis", () => {
  const engine = nodeEngine();
  afterAll(() => engine.dispose());
  const signal = new AbortController().signal;

  it("agrees with Lichess on the serious errors of a real game", { timeout: 90_000 }, async () => {
    const game = await load(readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8"));
    const t = performance.now();
    const a = await analyzeGame({ engine, cache: memory(), game, profile: PROFILES.quick, signal, inBook: () => false });
    expect(a.status).toBe("complete");
    const label = (ply: number) => a.assessments[ply - 1].label;
    const theirs = judgments.judgments.filter((j) => j.name !== "Inaccuracy");
    const agreed = theirs.filter((j) => ["inaccuracy", "mistake", "blunder"].includes(label(j.ply) ?? ""));
    console.log(`quick analysis: ${Math.round(performance.now() - t)} ms for ${game.moves.length} plies; ${agreed.length}/${theirs.length} serious errors agreed;`, theirs.map((j) => `${j.ply}:${j.name}/${label(j.ply)}`).join(" "));
    console.log("ours", a.assessments.filter((x) => ["mistake", "blunder", "great", "brilliant"].includes(x.label ?? "")).map((x) => `${x.ply}:${x.label}:${x.loss!.toFixed(2)}`).join(" "), summarize(a.assessments, "w"), summarize(a.assessments, "b"));
    expect(agreed.length / theirs.length).toBeGreaterThanOrEqual(0.6);
  });
});

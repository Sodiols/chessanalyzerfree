import { z } from "@/config/zod";
import { scoreSchema, type Score } from "@/domain/evaluation";
import { explainMove, LABEL_TEXT } from "@/domain/explain";
import { positionsOf, START_FEN, terminalOf, type Game, type Side } from "@/domain/game";
import { readableComment } from "@/domain/pgn";
import { isCritical, LABELS, summarize } from "@/domain/scoring";
import { evalAt, type GameAnalysis } from "@/features/analysis/analyze-game";
import engine from "@/config/engine.json";

export const redactionSchema = z.object({ names: z.boolean(), comments: z.boolean(), clocks: z.boolean(), date: z.boolean(), link: z.boolean() });
export type Redaction = z.infer<typeof redactionSchema>;
/** Private exports keep everything. Shared reports start with personal details off. */
export const KEEP_ALL: Redaction = { names: true, comments: true, clocks: true, date: true, link: true };
export const SHARE_DEFAULT: Redaction = { names: false, comments: false, clocks: false, date: false, link: false };

const text = (max: number) => z.string().max(max);
const sideSummary = z.object({ accuracy: z.number().nullable(), scored: z.number(), eligible: z.number(), missedOpportunities: z.number(), counts: z.partialRecord(z.enum(LABELS), z.number()) });

/** Everything a report shows and nothing else. This is the only shape that can be shared. */
export const snapshotSchema = z.object({
  version: z.literal(1),
  white: text(80),
  black: text(80),
  result: z.enum(["1-0", "0-1", "1/2-1/2", "*"]),
  ending: text(120).optional(),
  playedAt: text(40).optional(),
  url: z.url({ protocol: /^https$/ }).max(200).optional(),
  opening: text(160).optional(),
  timeControl: text(40).optional(),
  startFen: text(120),
  intro: text(4000).optional(),
  moves: z
    .array(
      z.object({
        san: text(12),
        uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
        label: z.enum(LABELS).optional(),
        loss: z.number().min(0).max(1).optional(),
        score: scoreSchema.optional(),
        depth: z.number().optional(),
        clock: z.number().optional(),
        comment: text(4000).optional(),
      }),
    )
    .max(1200),
  summary: z.object({ w: sideSummary, b: sideSummary }).optional(),
  moments: z.array(z.object({ ply: z.number().int().positive(), headline: text(300), points: z.array(text(400)).max(8), better: text(300).optional(), reply: text(300).optional() })).max(200),
  analysis: z.object({ engine: text(120), profile: text(20), evalVersion: text(20), status: z.enum(["complete", "partial"]) }).optional(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

export function makeSnapshot(game: Game, analysis: GameAnalysis | null, opening: { eco: string; name: string } | null, keep: Redaction): Snapshot {
  const fens = positionsOf(game.startFen, game.moves);
  return {
    version: 1,
    white: keep.names ? game.white.name.slice(0, 80) : "White",
    black: keep.names ? game.black.name.slice(0, 80) : "Black",
    result: game.result,
    // Provider terminations contain usernames ("erik won on time").
    ...(keep.names && game.termination && { ending: game.termination.slice(0, 120) }),
    ...(keep.date && game.playedAt && { playedAt: game.playedAt }),
    ...(keep.link && game.url && { url: game.url }),
    ...(opening && { opening: `${opening.eco} ${opening.name}`.slice(0, 160) }),
    ...(game.timeControl && { timeControl: game.timeControl.slice(0, 40) }),
    startFen: game.startFen,
    ...(keep.comments && game.intro && { intro: readableComment(game.intro).slice(0, 4000) }),
    moves: game.moves.map((m) => {
      const a = analysis?.assessments[m.ply - 1];
      const line = evalAt(analysis, m.ply)?.lines[0];
      const comment = keep.comments ? readableComment(m.comment).slice(0, 4000) : "";
      return {
        san: m.san,
        uci: m.uci,
        ...(a?.label && { label: a.label }),
        ...(a && a.loss !== null && { loss: Math.round(a.loss * 1000) / 1000 }),
        ...(line && { score: line.score, depth: line.depth }),
        ...(keep.clocks && m.clock !== undefined && { clock: m.clock }),
        ...(comment && { comment }),
      };
    }),
    ...(analysis && { summary: { w: summarize(analysis.assessments, "w"), b: summarize(analysis.assessments, "b") } }),
    moments: (analysis?.assessments ?? []).filter(isCritical).map((a) => {
      const e = explainMove(game.moves[a.ply - 1], fens[a.ply - 1], a);
      return { ply: a.ply, headline: e.headline, points: e.points, ...(e.better && { better: e.better.text }), ...(e.reply && (a.loss ?? 0) > 0.05 && { reply: e.reply.text }) };
    }),
    ...(analysis && { analysis: { engine: engine.name, profile: analysis.profile, evalVersion: analysis.evalVersion, status: analysis.status } }),
  };
}

const NAG = { brilliant: 3, great: 1, inaccuracy: 6, mistake: 2, blunder: 4 } as Partial<Record<string, number>>;
const evalTag = (s: Score) => `[%eval ${s.type === "mate" ? `#${s.value}` : (s.value / 100).toFixed(2)}]`;
const clockTag = (seconds: number) => {
  const s = Math.round(seconds * 10) / 10;
  const pad = (n: number, d = 0) => n.toFixed(d).padStart(d ? 3 + d : 2, "0");
  return `[%clk ${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${Number.isInteger(s) ? pad(s % 60) : pad(s % 60, 1)}]`;
};
const comment = (parts: (string | undefined | false)[]) => {
  const body = parts.filter(Boolean).join(" ").replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  return body ? ` {${body}}` : "";
};
export const tag = (name: string, value: string) => `[${name} "${value.replace(/[\r\n]+/g, " ").replace(/[\\"]/g, "\\$&")}"]`;

/** Annotated PGN: original comments, glyphs and side variations, plus evaluations and the better line at errors. */
export function toPgn(game: Game, analysis: GameAnalysis | null, keep: Redaction): string {
  const fens = positionsOf(game.startFen, game.moves);
  const headers = [
    tag("Event", keep.names ? (game.event ?? "?") : "?"),
    tag("Site", keep.link ? (game.url ?? "?") : "?"),
    tag("Date", keep.date && game.playedAt ? game.playedAt.slice(0, 10).replaceAll("-", ".") : "????.??.??"),
    tag("Round", "?"),
    tag("White", keep.names ? game.white.name : "White"),
    tag("Black", keep.names ? game.black.name : "Black"),
    tag("Result", game.result),
    ...(keep.names && game.white.rating ? [tag("WhiteElo", String(game.white.rating))] : []),
    ...(keep.names && game.black.rating ? [tag("BlackElo", String(game.black.rating))] : []),
    ...(game.timeControl ? [tag("TimeControl", game.timeControl)] : []),
    ...(keep.names && game.termination ? [tag("Termination", game.termination)] : []),
    ...(game.startFen !== START_FEN ? [tag("SetUp", "1"), tag("FEN", game.startFen)] : []),
    ...(analysis ? [tag("Annotator", engine.name)] : []),
  ];
  const parts: string[] = [];
  if (keep.comments && game.intro) parts.push(comment([game.intro]).trim());
  let numbered = false;
  for (const m of game.moves) {
    const a = analysis?.assessments[m.ply - 1];
    const line = evalAt(analysis, m.ply)?.lines[0];
    const e = a && isCritical(a) ? explainMove(m, fens[m.ply - 1], a) : null;
    const ours = a?.label && NAG[a.label];
    // One move-quality glyph per move: the author's own (1 to 6) wins over ours.
    const nags = keep.comments ? [...(m.nags ?? [])] : [];
    if (ours && !nags.some((n) => n >= 1 && n <= 6)) nags.push(ours);
    const original = keep.comments ? m.comment?.replace(/\[%(clk|eval)[^\]]*\]/g, "") : undefined;
    const note = comment([original, m.clock !== undefined && keep.clocks && clockTag(m.clock), line && !terminalOf(fens[m.ply]) && evalTag(line.score), e?.headline]);
    const number = m.side === "w" ? `${m.moveNumber}. ` : numbered ? "" : `${m.moveNumber}... `;
    const variations = [...(keep.comments ? (m.variations ?? []) : []), ...(e?.better ? [`(${e.better.text})`] : [])];
    parts.push(`${number}${m.san}${nags.map((n) => ` $${n}`).join("")}${note}${variations.map((v) => ` ${v}`).join("")}`);
    numbered = m.side === "w" && !note && !variations.length;
  }
  parts.push(game.result);
  return `${headers.join("\n")}\n\n${wrap(parts.join(" "))}\n`;
}

/** PGN export format keeps lines under 80 characters. */
export function wrap(textValue: string): string {
  const lines: string[] = [];
  let line = "";
  for (const word of textValue.split(" ")) {
    if (line && line.length + word.length + 1 > 79) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line].join("\n");
}

export function toJson(game: Game, analysis: GameAnalysis | null, opening: { eco: string; name: string } | null, keep: Redaction): string {
  return JSON.stringify({ format: "chess-analysis-report", ...makeSnapshot(game, analysis, opening, keep), ...(keep.names && { ratings: { white: game.white.rating ?? null, black: game.black.rating ?? null } }) }, null, 2) + "\n";
}

/** Two or three plain sentences built only from recorded facts and verified labels. */
export function gameSummary(s: Snapshot): string[] {
  const moves = Math.ceil(s.moves.length / 2);
  const winner = s.result === "1-0" ? s.white : s.result === "0-1" ? s.black : null;
  const out = [s.result === "*" ? `${moves} moves, no result recorded.` : winner ? `${winner} won in ${moves} moves.` : `Drawn after ${moves} moves.`];
  if (!s.summary) return out;
  const worst = s.moves.map((m, i) => ({ ...m, ply: i + 1 })).filter((m) => m.label === "mistake" || m.label === "blunder").sort((a, b) => (b.loss ?? 0) - (a.loss ?? 0))[0];
  if (worst) out.push(`The most costly move was ${moveName(s, worst.ply)}, marked ${LABEL_TEXT[worst.label!].name.toLowerCase()}.`);
  else if (s.analysis?.status === "complete") out.push("Neither player made a confirmed mistake or blunder.");
  const errors = (["w", "b"] as Side[]).map((k) => (s.summary![k].counts.mistake ?? 0) + (s.summary![k].counts.blunder ?? 0));
  if (worst) out.push(`Mistakes and blunders: ${s.white} ${errors[0]}, ${s.black} ${errors[1]}.`);
  return out;
}

export function moveName(s: Pick<Snapshot, "startFen" | "moves">, ply: number): string {
  const [, turn, , , , full] = s.startFen.split(" ");
  const offset = ply - 1 + (turn === "b" ? 1 : 0);
  return `${Number(full) + Math.floor(offset / 2)}${offset % 2 ? "..." : "."} ${s.moves[ply - 1].san}`;
}

export type TimeUse = { ply: number; side: Side; seconds: number }[];

/** Time spent per move. Only when every move has a clock and the control is known, and skipping each side's first move, whose starting time can differ. */
export function timeUse(s: Pick<Snapshot, "moves" | "timeControl" | "startFen">): TimeUse | null {
  const control = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(s.timeControl ?? "");
  if (!control || s.moves.length < 6 || s.moves.some((m) => m.clock === undefined)) return null;
  const increment = Number(control[2] ?? 0);
  const first: Side = s.startFen.split(" ")[1] === "b" ? "b" : "w";
  const use = s.moves.slice(2).map((m, i) => ({ ply: i + 3, side: (i % 2 === 0) === (first === "w") ? ("w" as const) : ("b" as const), seconds: s.moves[i].clock! + increment - m.clock! }));
  // A clock that runs backwards means time was added or the tags are unreliable.
  return use.some((u) => u.seconds < -1) ? null : use.map((u) => ({ ...u, seconds: Math.max(0, u.seconds) }));
}

import { describe, expect, it } from "vitest";
import { looksLikeLink, parseGameLink } from "@/domain/links";

describe("game links", () => {
  it.each([
    ["https://www.chess.com/game/live/97878070965", { provider: "chesscom", type: "live", id: "97878070965" }],
    ["chess.com/game/daily/123456?tab=review", { provider: "chesscom", type: "daily", id: "123456" }],
    ["https://www.chess.com/live/game/42", { provider: "chesscom", type: "live", id: "42" }],
    ["https://www.chess.com/analysis/game/live/42?tab=analysis", { provider: "chesscom", type: "live", id: "42" }],
    ["https://lichess.org/q7ZvsdUF", { provider: "lichess", id: "q7ZvsdUF" }],
    ["https://lichess.org/q7ZvsdUF/black#23", { provider: "lichess", id: "q7ZvsdUF", orientation: "b", ply: 23 }],
    ["lichess.org/q7ZvsdUFabcd", { provider: "lichess", id: "q7ZvsdUF" }],
    ["https://lichess.org/embed/game/q7ZvsdUF?theme=auto", { provider: "lichess", id: "q7ZvsdUF" }],
  ])("reads %s", (url, link) => {
    expect(parseGameLink(url)).toEqual({ ok: true, link });
  });

  it.each([
    "https://user:pass@lichess.org/q7ZvsdUF",
    "https://lichess.org:8443/q7ZvsdUF",
    "https://lichess.org.evil.example/q7ZvsdUF",
    "https://evil.example/https://lichess.org/q7ZvsdUF",
    "https://lichess.org/training",
    "https://lichess.org/study/abcdefgh",
    "https://www.chess.com/game/live/12a",
    "https://www.chess.com/member/erik",
    "javascript:alert(1)",
    "file:///etc/passwd",
  ])("rejects %s", (url) => {
    expect(parseGameLink(url).ok).toBe(false);
  });

  it("tells links from PGN", () => {
    expect(looksLikeLink(" https://lichess.org/q7ZvsdUF ")).toBe(true);
    expect(looksLikeLink("1. e4 e5")).toBe(false);
    expect(looksLikeLink('[Site "https://lichess.org/q7ZvsdUF"]\n1. e4')).toBe(false);
  });
});

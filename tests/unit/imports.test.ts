import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromProvider, readPgn } from "@/features/imports/client";
import { FOOLS_MATE } from "../fixtures/games";

const archive = readFileSync("tests/fixtures/chesscom-archive.json", "utf8");
const lichessPgn = readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8");
const upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const reply = (body: string, init?: ResponseInit) => async () => new Response(body, init);

async function routes() {
  const [game, games, months, archiveGames] = await Promise.all([
    import("@/app/api/import/lichess/game/route"),
    import("@/app/api/import/lichess/games/route"),
    import("@/app/api/import/chesscom/archives/route"),
    import("@/app/api/import/chesscom/games/route"),
  ]);
  const get = (handler: (r: Request) => Promise<Response>, query: string, headers = {}) => handler(new Request(`http://localhost/api?${query}`, { headers }));
  return { get, lichessGame: game.GET, lichessGames: games.GET, months: months.GET, chessCom: archiveGames.GET };
}

beforeEach(() => {
  vi.resetModules();
  upstream.mockReset();
  vi.stubGlobal("fetch", (url: URL | string, init: RequestInit) => upstream(String(url), init));
});
afterEach(() => vi.unstubAllGlobals());

describe("Chess.com", () => {
  it("matches the exact type and ID, not just the number", async () => {
    upstream.mockImplementation(reply(archive, { headers: { etag: '"a"' } }));
    const r = await routes();
    const live = await (await r.get(r.chessCom, "username=Fixture_Ann&month=2025-03&game=live/700000001")).json();
    const daily = await (await r.get(r.chessCom, "username=fixture_ann&month=2025-03&game=daily/700000001")).json();
    expect(live.game).toMatchObject({ externalId: "live/700000001", result: "0-1" });
    expect(daily.game).toMatchObject({ externalId: "daily/700000001", result: "1/2-1/2" });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(upstream.mock.calls[0][0]).toBe("https://api.chess.com/pub/player/fixture_ann/games/2025/03");
    const game = await fromProvider(live.game);
    expect(game).toMatchObject({ id: "chesscom:live/700000001", source: "chesscom", white: { rating: 812 } });
    expect(game.moves).toHaveLength(4);
  });

  it("reports a missing game instead of choosing a nearby one", async () => {
    upstream.mockImplementation(reply(archive));
    const r = await routes();
    const response = await r.get(r.chessCom, "username=fixture_ann&month=2025-03&game=live/700000002");
    expect(response.status).toBe(404);
    expect((await response.json()).error.message).toMatch(/last day.*pasting the PGN/);
  });

  it("refuses variants and PGNs that do not reach the reported position", async () => {
    upstream.mockImplementation(reply(archive));
    const r = await routes();
    const { games } = await (await r.get(r.chessCom, "username=fixture_ann&month=2025-03")).json();
    expect(games).toHaveLength(3);
    await expect(fromProvider(games.find((g: { unsupported?: string }) => g.unsupported))).rejects.toThrow(/crazyhouse/);
    const live = games.find((g: { externalId: string }) => g.externalId === "live/700000001");
    await expect(fromProvider({ ...live, finalBoard: "8/8/8/8/8/8/8/8" })).rejects.toThrow(/final position/);
  });

  it("lists months newest first and revalidates with the ETag", async () => {
    upstream.mockImplementation(reply(JSON.stringify({ archives: ["https://api.chess.com/pub/player/x/games/2024/12", "https://api.chess.com/pub/player/x/games/2025/01"] })));
    const r = await routes();
    expect(await (await r.get(r.months, "username=xx")).json()).toEqual({ months: ["2025-01", "2024-12"] });
    vi.useFakeTimers({ toFake: ["Date"] });
    upstream.mockImplementation(async (_url, init) => ((init.headers as Record<string, string>)["if-none-match"] ? new Response(null, { status: 304 }) : new Response(archive, { headers: { etag: '"v1"' } })));
    await r.get(r.chessCom, "username=xx&month=2025-03");
    vi.setSystemTime(Date.now() + 200_000);
    const again = await (await r.get(r.chessCom, "username=xx&month=2025-03")).json();
    vi.useRealTimers();
    expect(again.total).toBe(3);
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it("treats a bot challenge as a refusal and offers PGN", async () => {
    upstream.mockImplementation(reply("<html>Just a moment...</html>", { status: 403 }));
    const r = await routes();
    const response = await r.get(r.months, "username=erik");
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatchObject({ code: "blocked", message: expect.stringMatching(/PGN/) });
  });
});

describe("Lichess", () => {
  it("imports a finished game with content negotiation and a fixed host", async () => {
    upstream.mockImplementation(reply(lichessPgn));
    const r = await routes();
    const { game } = await (await r.get(r.lichessGame, "id=q7ZvsdUF")).json();
    expect(upstream.mock.calls[0][0]).toMatch(/^https:\/\/lichess\.org\/game\/export\/q7ZvsdUF\?/);
    expect(upstream.mock.calls[0][1]).toMatchObject({ redirect: "manual", headers: { accept: "application/x-chess-pgn" } });
    expect((await fromProvider(game)).moves).toHaveLength(125);
  });

  it("refuses unfinished games", async () => {
    upstream.mockImplementation(reply(lichessPgn.replace(/\[Result "[^"]+"\]/, '[Result "*"]')));
    const r = await routes();
    expect((await r.get(r.lichessGame, "id=q7ZvsdUF")).status).toBe(409);
  });

  it("stops for at least a minute after 429, and longer when asked", async () => {
    upstream.mockImplementation(reply("", { status: 429, headers: { "retry-after": "5" } }));
    const r = await routes();
    const first = await r.get(r.lichessGame, "id=aaaaaaaa");
    expect(first.status).toBe(429);
    expect(Number(first.headers.get("retry-after"))).toBe(60);
    expect((await r.get(r.lichessGame, "id=bbbbbbbb")).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("shares one upstream call between identical requests and never runs two at once", async () => {
    let running = 0;
    let peak = 0;
    upstream.mockImplementation(async (url) => {
      peak = Math.max(peak, ++running);
      await new Promise((done) => setTimeout(done, 10));
      running--;
      return new Response(lichessPgn.replaceAll("q7ZvsdUF", /export\/(\w{8})/.exec(url)![1]));
    });
    const r = await routes();
    await Promise.all(["aaaaaaaa", "aaaaaaaa", "bbbbbbbb", "cccccccc"].map((id) => r.get(r.lichessGame, `id=${id}`)));
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(peak).toBe(1);
  });

  it("reads a player's list and marks where the next page starts", async () => {
    const row = (id: string, createdAt: number) => JSON.stringify({ id, createdAt, speed: "blitz", pgn: lichessPgn.replaceAll("q7ZvsdUF", id) });
    upstream.mockImplementation(reply(Array.from({ length: 40 }, (_, i) => row(`game${1000 + i}`, 5000 - i)).join("\n") + "\nnot json"));
    const r = await routes();
    const list = await (await r.get(r.lichessGames, "username=Someone")).json();
    expect(list.games).toHaveLength(40);
    upstream.mockImplementation(reply(Array.from({ length: 40 }, (_, i) => row(`game${1000 + i}`, 5000 - i)).join("\n")));
    expect((await (await r.get(r.lichessGames, "username=Other")).json()).next).toBe(4960);
  });
});

describe("safety", () => {
  it.each([
    ["lichessGame", "id=../../api/account"],
    ["lichessGame", "id=q7ZvsdUFabcd"],
    ["months", "username=../../x"],
    ["months", "username=a%2Fb"],
    ["chessCom", "username=erik&month=2025-13"],
    ["chessCom", "username=erik&month=2025-03&game=live/1/../2"],
  ] as const)("rejects %s?%s before any request", async (route, query) => {
    const r = await routes();
    expect((await r.get(r[route], query)).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses redirects, oversized bodies, garbage, server errors and other sites", async () => {
    const r = await routes();
    const status = async (q: string, headers = {}) => (await r.get(r.months, `username=${q}`, headers)).status;
    upstream.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    expect(await status("u1")).toBe(503);
    upstream.mockImplementation(reply("x".repeat(300_000)));
    expect(await status("u2")).toBe(413);
    upstream.mockImplementation(reply("<html>"));
    expect(await status("u3")).toBe(502);
    upstream.mockImplementation(reply("", { status: 500 }));
    expect(await status("u4")).toBe(503);
    upstream.mockRejectedValue(new TypeError("network"));
    expect(await status("u5")).toBe(503);
    expect(await status("u6", { "sec-fetch-site": "cross-site" })).toBe(400);
  });

  it("limits a visitor and does not cache histories", async () => {
    upstream.mockImplementation(reply(JSON.stringify({ archives: [] })));
    const r = await routes();
    const responses = [];
    for (let i = 0; i < 42; i++) responses.push(await r.get(r.months, "username=erik", { "x-real-ip": "203.0.113.9" }));
    expect(responses[0].headers.get("cache-control")).toBe("private, no-store");
    expect(responses[0].status).toBe(200);
    expect(responses.at(-1)!.status).toBe(429);
    expect((await r.get(r.months, "username=erik", { "x-real-ip": "203.0.113.10" })).status).toBe(200);
  });
});

describe("local PGN", () => {
  it("lists every game and keeps the good ones when one is broken", () => {
    const choices = readPgn(`${FOOLS_MATE}\n\n[White "Broken"]\n\n1. e4 e4 *`);
    expect(choices.map((c) => c.error)).toEqual([undefined, expect.stringMatching(/not a legal move/)]);
    expect(() => readPgn("hello")).not.toThrow();
    expect(() => readPgn("   ")).toThrow(/No chess game/);
  });
});

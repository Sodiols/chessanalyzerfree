import { beforeEach, describe, expect, it, vi } from "vitest";

const upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let user: string | null;
const ANN = "00000000-0000-4000-8000-00000000000a";
const BEN = "00000000-0000-4000-8000-00000000000b";

vi.mock("@/features/accounts/server/client", async () => ({
  currentUserId: async () => user,
  sameOrigin: (r: Request) => r.headers.get("origin") === "http://localhost",
}));
vi.mock("@/config/env", () => ({ cloudEnabled: true, publicEnv: { supabaseUrl: "http://db.test", supabaseKey: "public" } }));
vi.mock("@/config/server-env", () => ({ serverEnv: { supabaseSecretKey: "test-key" } }));

const post = async (username: unknown, origin = "http://localhost") => {
  const { POST } = await import("@/app/api/link/chesscom/route");
  const response = await POST(new Request("http://localhost/api/link/chesscom", { method: "POST", headers: { origin }, body: JSON.stringify({ username }) }));
  return { status: response.status, ...((await response.json()) as { code?: string; verified?: boolean; error?: string }) };
};
/** Chess.com shows this profile. The database accepts everything unless told otherwise. */
const profile = (fields: object, status = 200, saved = 204) =>
  upstream.mockImplementation(async (url) => {
    if (url.startsWith("https://api.chess.com/")) return new Response(status === 200 ? JSON.stringify(fields) : "", { status });
    if (url.endsWith("/rpc/acquire_provider_lease")) return Response.json({ granted: true, retry_after: 0 });
    if (url.endsWith("/rpc/consume_rate_limit")) return Response.json(true);
    return new Response(null, { status: url.endsWith("/rpc/mark_player_verified") ? saved : 204 });
  });
const marks = () => upstream.mock.calls.filter(([url]) => url.endsWith("/rpc/mark_player_verified")).map(([, init]) => JSON.parse(String(init.body)));

beforeEach(async () => {
  vi.resetModules();
  upstream.mockReset();
  vi.stubGlobal("fetch", (url: URL | string, init: RequestInit) => upstream(String(url), init));
  user = ANN;
});

describe("the code in a Chess.com profile", () => {
  it("stays the same for one person and one name, and differs for everyone else", async () => {
    profile({ username: "ann", location: "Oslo" });
    const first = await post("Ann");
    expect(first).toMatchObject({ status: 200, verified: false });
    expect(first.code).toMatch(/^plytrace-[a-z2-9]{10}$/);
    expect((await post("ann")).code).toBe(first.code);
    expect((await post("anna")).code).not.toBe(first.code);
    user = BEN;
    expect((await post("ann")).code).not.toBe(first.code);
    expect(marks()).toEqual([]);
  });

  it("verifies only when that person's own code is there", async () => {
    profile({ username: "ann" });
    const { code } = await post("ann");
    profile({ username: "ann", location: `Oslo ${code!.toUpperCase()}` });
    user = BEN;
    expect(await post("ann")).toMatchObject({ verified: false });
    expect(marks()).toEqual([]);
    user = ANN;
    expect(await post("ann")).toMatchObject({ status: 200, verified: true });
    expect(marks()).toEqual([{ p_owner: ANN, p_username: "ann", p_provider: "chesscom" }]);
    expect(upstream.mock.calls.some(([url]) => url === "https://api.chess.com/pub/player/ann")).toBe(true);
  });

  it("never claims success that was not saved", async () => {
    profile({});
    const { code } = await post("ann");
    profile({ name: code }, 200, 500);
    const failed = await post("ann");
    expect(failed.status).toBe(503);
    expect(failed.verified).toBeUndefined();
  });

  it("refuses strangers, other sites and names that are no names before asking Chess.com", async () => {
    profile({});
    expect((await post("ann", "https://evil.example")).status).toBe(403);
    expect((await post("../games")).status).toBe(400);
    expect((await post(undefined)).status).toBe(400);
    user = null;
    expect((await post("ann")).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("explains a missing player and a silent Chess.com", async () => {
    profile({}, 404);
    expect(await post("nobody")).toMatchObject({ status: 404, error: "Chess.com has no player called nobody." });
    profile({}, 403);
    expect((await post("ann")).status).toBe(503);
  });
});

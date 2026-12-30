/**
 * Stand-in for the Supabase HTTP API, for machines without Docker. Tables, policies and functions are the real migrations on
 * real PostgreSQL (PGlite). Only the HTTP layer and the auth service are imitated, so this does not replace a test against
 * `supabase start`. Never use it outside tests.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { as, freshDatabase } from "../db/harness.ts";

const PORT = Number(process.env.STUB_PORT ?? 54399);
const db = await freshDatabase();
type User = { id: string; email: string; password: string; confirmed: boolean };
const users = new Map<string, User>();
const links = new Map<string, { email: string; type: string }>();
const refresh = new Map<string, string>();
let lastLink = "";
let down = false;

const secret = randomBytes(32);
const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
const sign = (body: string) => createHmac("sha256", secret).update(body).digest("base64url");
const publicUser = (u: User) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.confirmed ? "2026-01-01T00:00:00Z" : null, app_metadata: {}, user_metadata: {}, identities: [{ id: u.id }], created_at: "2026-01-01T00:00:00Z" });
function session(u: User) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", exp, iat: exp - 3600, session_id: randomUUID(), aal: "aal1" })}`;
  const token = randomBytes(12).toString("hex");
  refresh.set(token, u.email);
  return { access_token: `${body}.${sign(body)}`, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: token, user: publicUser(u) };
}
function userOf(request: IncomingMessage): User | null {
  const [head, claims, signature] = (request.headers.authorization ?? "").replace("Bearer ", "").split(".");
  if (!signature || sign(`${head}.${claims}`) !== signature) return null;
  const { sub } = JSON.parse(Buffer.from(claims, "base64url").toString());
  return [...users.values()].find((u) => u.id === sub) ?? null;
}
const eq = (v: string | null) => (v ?? "").replace(/^eq\./, "");

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };
async function handle(request: IncomingMessage, url: URL, body: Record<string, string>): Promise<Reply> {
  const path = url.pathname;
  if (path === "/test/link") return { status: 200, body: { token_hash: lastLink } };
  if (path === "/test/down") return (down = url.searchParams.get("on") === "1"), { status: 200, body: {} };

  if (path.startsWith("/auth/v1/")) {
    const mail = (email: string, type: string) => links.set((lastLink = randomBytes(16).toString("hex")), { email, type });
    switch (path.slice(9)) {
      case ".well-known/jwks.json":
        return { status: 200, body: { keys: [] } };
      case "signup": {
        const u: User = { id: randomUUID(), email: body.email, password: body.password, confirmed: false };
        users.set(u.email, u);
        await db.query("insert into auth.users values ($1, $2)", [u.id, u.email]);
        mail(u.email, "signup");
        return { status: 200, body: publicUser(u) };
      }
      case "recover":
        if (users.has(body.email)) mail(body.email, "recovery");
        return { status: 200, body: {} };
      case "verify": {
        const link = links.get(body.token_hash);
        links.delete(body.token_hash);
        const u = link && users.get(link.email);
        if (!u || link.type !== body.type) return { status: 403, body: { code: 403, error_code: "otp_expired", msg: "expired" } };
        u.confirmed = true;
        return { status: 200, body: session(u) };
      }
      case "token": {
        const u = users.get(url.searchParams.get("grant_type") === "refresh_token" ? (refresh.get(body.refresh_token) ?? "") : body.email);
        const ok = u && u.confirmed && (url.searchParams.get("grant_type") === "refresh_token" || u.password === body.password);
        return ok ? { status: 200, body: session(u) } : { status: 400, body: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" } };
      }
      case "user": {
        const u = userOf(request);
        if (!u) return { status: 401, body: { code: 401, msg: "no session" } };
        if (request.method === "PUT") u.password = body.password;
        return { status: 200, body: publicUser(u) };
      }
      case "logout":
        return { status: 204 };
    }
  }

  if (path.startsWith("/rest/v1/")) {
    if (down) return { status: 503, body: { message: "paused" } };
    const who = userOf(request)?.id ?? "anon";
    const q = url.searchParams;
    const sql = <T extends object>(text: string, args: unknown[] = []) => as(db, who, async (tx) => (await tx.query<T>(text, args)).rows);
    const route = `${request.method} ${path.slice(9)}`;
    switch (route) {
      case "POST rpc/save_game":
        return { status: 200, body: (await sql<{ r: string }>("select public.save_game($1) r", [body.p]))[0].r };
      case "POST rpc/get_shared_report":
        return { status: 200, body: (await sql<{ r: unknown }>("select public.get_shared_report($1) r", [body.p_token]))[0].r };
      case "POST rpc/delete_own_account":
        await sql("select public.delete_own_account()");
        for (const u of users.values()) if (u.id === who) users.delete(u.email);
        return { status: 204 };
      case "GET games": {
        if (q.get("select")!.includes("pgn")) {
          const rows = await sql(
            `select g.*, (select to_jsonb(a) from public.analyses a where a.game_id = g.id) as analyses,
              coalesce((select jsonb_agg(jsonb_build_object('data', p.data,
                'attempts', coalesce((select jsonb_agg(t) from public.attempts t where t.puzzle_id = p.id), '[]'),
                'schedules', (select to_jsonb(s) from public.schedules s where s.puzzle_id = p.id))) from public.puzzles p where p.game_id = g.id), '[]') as puzzles
             from public.games g where id = $1`,
            [eq(q.get("id"))],
          );
          return rows[0] ? { status: 200, body: rows[0] } : { status: 406, body: { code: "PGRST116", message: "no rows" } };
        }
        const rows = await sql("select id, local_id, white, black, result, played_at from public.games order by played_at desc nulls last, id limit $1 offset $2", [Number(q.get("limit") ?? 25), Number(q.get("offset") ?? 0)]);
        const [{ n }] = await sql<{ n: number }>("select count(*)::int n from public.games");
        return { status: 200, body: rows, headers: { "content-range": `0-${Math.max(0, rows.length - 1)}/${n}` } };
      }
      case "DELETE games":
        await sql("delete from public.games where id = $1", [eq(q.get("id"))]);
        return { status: 204 };
      case "GET shares":
        return { status: 200, body: await sql("select s.id, s.created_at, s.expires_at, s.revoked_at, jsonb_build_object('white', g.white, 'black', g.black) as games from public.shares s join public.games g on g.id = s.game_id order by s.created_at desc") };
      case "POST shares":
        await sql("insert into public.shares (game_id, token_digest, snapshot, expires_at) values ($1, $2, $3, $4)", [body.game_id, body.token_digest, body.snapshot, body.expires_at]);
        return { status: 201 };
      case "PATCH shares":
        await sql("update public.shares set revoked_at = $1 where id = $2", [body.revoked_at, eq(q.get("id"))]);
        return { status: 204 };
      case "GET players":
        return { status: 200, body: await sql("select provider, username, verified_at from public.players") };
      case "POST players":
        await sql("insert into public.players (provider, username) values ($1, $2)", [body.provider, body.username]);
        return { status: 201 };
      case "DELETE players":
        await sql("delete from public.players where provider = $1", [eq(q.get("provider"))]);
        return { status: 204 };
    }
  }
  return { status: 404, body: { message: `not imitated: ${request.method} ${path}` } };
}

createServer(async (request, response) => {
  const cors = { "access-control-allow-origin": request.headers.origin ?? "*", "access-control-allow-headers": "*, authorization, apikey, content-type, prefer, range, accept-profile, content-profile, x-client-info, x-supabase-api-version, x-retry-count", "access-control-allow-methods": "*, GET, POST, PATCH, PUT, DELETE", "access-control-expose-headers": "content-range" };
  if (request.method === "OPTIONS") return void response.writeHead(204, cors).end();
  let raw = "";
  for await (const chunk of request) raw += chunk;
  let reply: Reply;
  try {
    reply = await handle(request, new URL(request.url!, "http://stub"), raw ? JSON.parse(raw) : {});
  } catch (e) {
    const error = e as { code?: string; message?: string };
    reply = { status: 400, body: { code: error.code, message: error.message } };
  }
  response.writeHead(reply.status, { ...cors, "content-type": "application/json", ...reply.headers });
  response.end(reply.body === undefined ? undefined : JSON.stringify(reply.body));
}).listen(PORT, "127.0.0.1", () => console.log(`Supabase stand-in on ${PORT}`));

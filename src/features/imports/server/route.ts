import "server-only";
import { z } from "@/config/zod";
import { ImportError, type ImportErrorCode } from "../contract";
import { limitVisitor } from "./gate";

const STATUS: Record<ImportErrorCode, number> = { invalid: 400, not_found: 404, in_progress: 409, rate_limited: 429, blocked: 502, unavailable: 503, too_large: 413, malformed: 502, offline: 503 };

/** Shared wrapper: same-site callers only, validated query, typed errors, and no shared caching of player histories. */
export function importRoute<S extends z.ZodType>(schema: S, handle: (query: z.infer<S>) => Promise<object>) {
  return async (request: Request): Promise<Response> => {
    try {
      if (request.headers.get("sec-fetch-site") === "cross-site") throw new ImportError("invalid", "This endpoint only serves the app itself.");
      const query = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      if (!query.success) throw new ImportError("invalid", query.error.issues[0]?.message ?? "The request is not valid.");
      await limitVisitor(request);
      return Response.json(await handle(query.data), { headers: { "cache-control": "private, no-store" } });
    } catch (error) {
      const known = error instanceof ImportError ? error : new ImportError("unavailable", "The import failed unexpectedly. Try again, or paste the PGN.");
      if (!(error instanceof ImportError)) console.error("import route", error instanceof Error ? error.name : "unknown");
      return Response.json(
        { error: { code: known.code, message: known.message, retryAfter: known.retryAfter } },
        { status: STATUS[known.code], headers: { "cache-control": "no-store", ...(known.retryAfter && { "retry-after": String(known.retryAfter) }) } },
      );
    }
  };
}

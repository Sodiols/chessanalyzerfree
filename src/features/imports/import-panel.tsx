"use client";
import { FileUp, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Game } from "@/domain/game";
import { looksLikeLink, parseGameLink, type GameLink } from "@/domain/links";
import { PGN_LIMITS } from "@/domain/pgn";
import { sounds } from "@/features/sound/manager";
import { useStore } from "@/features/storage/provider";
import { cn, formatDate, messageOf } from "@/lib/utils";
import { fromPgnChoice, fromProvider, importApi, readPgn, type PgnChoice } from "./client";
import { chessComUsername, lichessUsername, type ProviderGame } from "./contract";
import { saveGame } from "./save";

type ChessComLink = Extract<GameLink, { provider: "chesscom" }>;
type Step =
  | { name: "start" }
  | { name: "locate"; link: ChessComLink }
  | { name: "choose"; choices: PgnChoice[] }
  | { name: "confirm"; game: Game };

export function ImportPanel({ onDone, className }: { onDone?: () => void; className?: string }) {
  const store = useStore();
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "start" });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    sounds.prepare("start");
    return () => request.current?.abort();
  }, []);

  /** Runs one import. The game already open is untouched unless this succeeds. */
  const run = async (label: string, task: (signal: AbortSignal) => Promise<void>) => {
    request.current?.abort();
    const controller = (request.current = new AbortController());
    setBusy(label);
    setError("");
    try {
      await task(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(messageOf(e));
    } finally {
      if (request.current === controller) setBusy("");
    }
  };

  const open = async (game: Game, view = "") => {
    if (!store) return;
    if (game.completion === "unconfirmed" && (await store.get("games", game.id))?.completion !== "study") return setStep({ name: "confirm", game });
    const saved = await saveGame(store, game);
    sounds.opening = true;
    router.push(`/analyzer?game=${encodeURIComponent(saved.id)}${view}`);
    onDone?.();
  };

  const openLink = (link: GameLink) =>
    run("Loading the game", async (signal) => {
      if (link.provider === "lichess") {
        const view = `${link.orientation ? `&side=${link.orientation}` : ""}${link.ply ? `&ply=${link.ply}` : ""}`;
        const local = await store?.get("games", `lichess:${link.id}`);
        return open(local ?? (await fromProvider(await importApi.lichessGame(link.id, signal))), view);
      }
      const key = `${link.type}/${link.id}`;
      const local = await store?.get("games", `chesscom:${key}`);
      if (local) return open(local);
      const seen = await store?.get("gameIndex", key);
      if (seen) return open(await fromProvider(await importApi.chessComGame(seen.username, seen.month, key, signal)));
      setStep({ name: "locate", link });
    });

  const readText = (value: string) => {
    if (looksLikeLink(value)) {
      const parsed = parseGameLink(value);
      if (!parsed.ok) return setError(parsed.reason);
      return openLink(parsed.link);
    }
    return run("Reading the PGN", async () => {
      const choices = readPgn(value);
      if (choices.length === 1) {
        if (choices[0].error) throw new Error(choices[0].error);
        return open(await fromPgnChoice(choices[0]));
      }
      setStep({ name: "choose", choices });
    });
  };

  const readFile = (chosen?: File) => {
    if (!chosen) return;
    if (chosen.size > PGN_LIMITS.bytes) return setError("This file is larger than 5 MB. Split it into smaller files.");
    void run("Reading the file", async () => readText(await chosen.text()));
  };

  const back = () => {
    request.current?.abort();
    setError("");
    setBusy("");
    setStep({ name: "start" });
  };

  return (
    <section aria-label="Import a game" className={className} aria-busy={!!busy}>
      {step.name === "start" && (
        <Tabs defaultValue="paste">
          <TabsList aria-label="Ways to import">
            <TabsTrigger value="paste">Link or PGN</TabsTrigger>
            <TabsTrigger value="player">Find by player</TabsTrigger>
          </TabsList>
          <TabsContent value="paste" className="pt-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) void readText(text);
                else setError("Paste a game link or PGN first.");
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                readFile(e.dataTransfer.files[0]);
              }}
            >
              <label htmlFor="import-text" className="mb-1 block text-sm font-medium">
                Game link or PGN
              </label>
              <textarea
                id="import-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                spellCheck={false}
                placeholder={"https://lichess.org/… or https://www.chess.com/game/live/…\n1. e4 e5 2. Nf3 …"}
                className={cn("block w-full resize-y rounded-md border bg-canvas px-3 py-2 placeholder:text-soft/80", dragging ? "border-emerald bg-emerald/10" : "border-line-strong")}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="submit" variant="primary" disabled={!store || !!busy}>
                  Open game
                </Button>
                <Button onClick={() => file.current?.click()} disabled={!store || !!busy}>
                  <FileUp aria-hidden /> Upload .pgn
                </Button>
                <input ref={file} type="file" accept=".pgn,.txt,application/x-chess-pgn,text/plain" aria-label="PGN file" className="sr-only" tabIndex={-1} onChange={(e) => (readFile(e.target.files?.[0]), (e.target.value = ""))} />
              </div>
            </form>
          </TabsContent>
          <TabsContent value="player" className="pt-4">
            <PlayerSearch busy={!!busy} run={run} onPick={(game) => run("Loading the game", async () => open(await fromProvider(game)))} />
          </TabsContent>
        </Tabs>
      )}
      {step.name === "locate" && (
        <Locate
          link={step.link}
          busy={!!busy}
          run={run}
          onBack={back}
          onFound={(username, month) =>
            run("Looking for the exact game", async (signal) => {
              const key = `${step.link.type}/${step.link.id}`;
              const game = await fromProvider(await importApi.chessComGame(username, month, key, signal));
              await store?.put("gameIndex", { key, username, month });
              await open(game);
            })
          }
        />
      )}
      {step.name === "choose" && <Choose choices={step.choices} busy={!!busy} onBack={back} onPick={(c) => run("Opening the game", async () => open(await fromPgnChoice(c)))} />}
      {step.name === "confirm" && (
        <div>
          <h2 className="text-lg">Is this game finished?</h2>
          <p className="mt-1 text-soft">The PGN has no result. Analysis is only for finished games and study material, never for a game being played now.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => run("Opening the game", () => open({ ...step.game, completion: "finished" }))}>
              It is finished
            </Button>
            <Button onClick={() => run("Opening the game", () => open({ ...step.game, completion: "study" }))}>It is a study position</Button>
            <Button variant="quiet" onClick={back}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div aria-live="polite" className="mt-3 empty:hidden">
        {busy && <p className="text-sm text-soft">{busy}…</p>}
      </div>
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </section>
  );
}

type Run = (label: string, task: (signal: AbortSignal) => Promise<void>) => Promise<void>;

function Locate({ link, busy, run, onBack, onFound }: { link: ChessComLink; busy: boolean; run: Run; onBack: () => void; onFound: (username: string, month: string) => void }) {
  const [username, setUsername] = useState("");
  const [months, setMonths] = useState<string[] | null>(null);
  const [month, setMonth] = useState("");
  const [invalid, setInvalid] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = chessComUsername.safeParse(username);
    if (!name.success) return setInvalid(name.error.issues[0].message);
    setInvalid("");
    if (months && month) return onFound(name.data, month);
    void run("Loading months", async (signal) => {
      const found = await importApi.chessComMonths(name.data, signal);
      if (!found.length) throw new Error("This player has no public games yet.");
      setMonths(found);
      setMonth(found[0]);
    });
  };
  return (
    <form onSubmit={submit} noValidate>
      <h2 className="text-lg">Find this game on Chess.com</h2>
      <p className="mt-1 text-soft">
        Chess.com lists public games by player and month. Enter either player, then the month {link.type} game {link.id} ended.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Either player" value={username} onChange={(e) => (setUsername(e.target.value), setMonths(null))} error={invalid} autoComplete="off" autoCapitalize="off" spellCheck={false} />
        {months && (
          <Select label="Month the game ended" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </Select>
        )}
      </div>
      <p className="mt-3 text-sm text-soft">Very recent games can take up to a day to appear. You can paste the PGN right away instead.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {months ? "Find game" : "Show months"}
        </Button>
        <Button variant="quiet" onClick={onBack}>
          Paste PGN instead
        </Button>
      </div>
    </form>
  );
}

export const monthName = (month: string) => new Intl.DateTimeFormat("en", { year: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

function PlayerSearch({ busy, run, onPick }: { busy: boolean; run: Run; onPick: (game: ProviderGame) => void }) {
  const store = useStore();
  const [provider, setProvider] = useState<"lichess" | "chesscom">("lichess");
  const [username, setUsername] = useState("");
  const [invalid, setInvalid] = useState("");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState("");
  const [games, setGames] = useState<ProviderGame[] | null>(null);
  const [more, setMore] = useState<{ page?: number; until?: number } | null>(null);

  const reset = () => {
    setGames(null);
    setMonths([]);
    setMore(null);
  };
  const loadMonth = (name: string, m: string, page: number) =>
    run("Loading games", async (signal) => {
      const result = await importApi.chessComGames(name, m, page, signal);
      setGames((old) => (page > 1 && old ? [...old, ...result.games] : result.games));
      setMore(page < result.pages ? { page: page + 1 } : null);
      for (const g of result.games) if (g.externalId) await store?.put("gameIndex", { key: g.externalId, username: name, month: m });
    });
  const loadLichess = (name: string, until?: number) =>
    run("Loading games", async (signal) => {
      const result = await importApi.lichessGames(name, { until }, signal);
      setGames((old) => (until && old ? [...old, ...result.games] : result.games));
      setMore(result.next ? { until: result.next } : null);
    });

  const parsed = (provider === "chesscom" ? chessComUsername : lichessUsername).safeParse(username);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!parsed.success) return setInvalid(parsed.error.issues[0].message);
    setInvalid("");
    reset();
    if (provider === "lichess") return void loadLichess(parsed.data);
    void run("Loading months", async (signal) => {
      const found = await importApi.chessComMonths(parsed.data, signal);
      if (!found.length) return setGames([]);
      setMonths(found);
      setMonth(found[0]);
      await loadMonth(parsed.data, found[0], 1);
    });
  };

  return (
    <div>
      <form onSubmit={submit} noValidate className="grid items-start gap-3 sm:grid-cols-[9rem_1fr_auto]">
        <Select label="Site" value={provider} onChange={(e) => (setProvider(e.target.value as typeof provider), reset())}>
          <option value="lichess">Lichess</option>
          <option value="chesscom">Chess.com</option>
        </Select>
        <Field label="Public username" value={username} onChange={(e) => setUsername(e.target.value)} error={invalid} autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <Button type="submit" variant="primary" disabled={busy} className="sm:mt-6">
          <Search aria-hidden /> Show games
        </Button>
      </form>
      {months.length > 0 && (
        <Select label="Month" className="mt-3 max-w-60" value={month} disabled={busy} onChange={(e) => (setMonth(e.target.value), void loadMonth(username.trim().toLowerCase(), e.target.value, 1))}>
          {months.map((m) => (
            <option key={m} value={m}>
              {monthName(m)}
            </option>
          ))}
        </Select>
      )}
      {games?.length === 0 && <p className="mt-4 text-soft">No finished public games were found here.</p>}
      {!!games?.length && (
        <ul aria-label="Games" className="mt-4 max-h-80 divide-y divide-line overflow-y-auto rounded-md border border-line">
          {games.map((g) => (
            <li key={g.externalId || g.url}>
              <button type="button" disabled={busy || !!g.unsupported} onClick={() => onPick(g)} className="grid w-full grid-cols-[1fr_auto] gap-x-3 px-3 py-2 text-left hover:bg-raised disabled:opacity-50">
                <span className="min-w-0 truncate">
                  {g.white.name} <span className="figures text-soft">{g.white.rating}</span> – {g.black.name} <span className="figures text-soft">{g.black.rating}</span>
                </span>
                <span className="figures font-semibold">{g.result}</span>
                <span className="col-span-2 text-sm text-soft">{g.unsupported ? `${g.unsupported} is not supported` : [formatDate(g.playedAt), g.speed].filter(Boolean).join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {more && games && (
        <Button className="mt-3" size="sm" disabled={busy || !parsed.success} onClick={() => parsed.success && void (more.page ? loadMonth(parsed.data, month, more.page) : loadLichess(parsed.data, more.until))}>
          Show more games
        </Button>
      )}
    </div>
  );
}

function Choose({ choices, busy, onPick, onBack }: { choices: PgnChoice[]; busy: boolean; onPick: (c: PgnChoice) => void; onBack: () => void }) {
  const [filter, setFilter] = useState("");
  const shown = choices.filter((c) => `${c.white} ${c.black} ${c.date ?? ""}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div>
      <h2 className="text-lg">Choose a game</h2>
      <p className="mt-1 text-soft">This PGN has {choices.length} games.</p>
      {choices.length > 8 && <Field label="Filter by player or date" className="mt-3" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      <ul aria-label="Games in this PGN" className="mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-md border border-line">
        {shown.map((c) => (
          <li key={c.index}>
            <button type="button" disabled={busy || !!c.error} onClick={() => onPick(c)} className="grid w-full grid-cols-[1fr_auto] gap-x-3 px-3 py-2 text-left hover:bg-raised disabled:opacity-60">
              <span className="truncate">
                {c.white} – {c.black}
              </span>
              <span className="figures font-semibold">{c.result}</span>
              <span className={cn("col-span-2 text-sm", c.error ? "text-blunder" : "text-soft")}>{c.error ?? `${c.date && !c.date.includes("?") ? `${c.date}, ` : ""}${c.moves} moves`}</span>
            </button>
          </li>
        ))}
      </ul>
      <Button variant="quiet" className="mt-3" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

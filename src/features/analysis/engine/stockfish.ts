import config from "@/config/engine.json";
import { turnOf, type Side } from "@/domain/game";
import { EngineAborted, EngineFailure, type ChessEngine, type EngineProgress, type SearchRequest, type SearchResult } from "./types";
import { LineCollector, parseBestMove, parseInfo } from "./uci";

type ActiveSearch = {
  sideToMove: Side;
  depth: number;
  lines: LineCollector;
  aborted: boolean;
  startedAt: number;
  onProgress?: (progress: EngineProgress) => void;
  resolve: (result: SearchResult) => void;
  reject: (error: Error) => void;
  timers: ReturnType<typeof setTimeout>[];
};

const START_TIMEOUT = 45_000;
const STOP_TIMEOUT = 2_000;
const STALL_MARGIN = 15_000;
const FULL_SKILL = 20;

/**
 * Downloads the engine before starting it. A worker cannot report a failed download to the page, which would leave people
 * waiting for the start timeout. The files are immutable, so the worker reads them from the browser cache.
 */
async function browserWorker(): Promise<Worker> {
  const script = `${config.directory}/${config.js}`;
  const failed = new EngineFailure("The analysis engine could not be downloaded. Check your connection and try again.");
  for (const url of [script, `${config.directory}/${config.wasm}`]) {
    const response = await fetch(url).catch(() => null);
    if (!response?.ok) throw failed;
    await response.arrayBuffer().catch(() => {
      throw failed;
    });
  }
  return new Worker(script);
}

/** One Web Worker, one search at a time. Requests queue behind each other. */
export class StockfishEngine implements ChessEngine {
  readonly build = config.build;
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private active: ActiveSearch | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiters: { word: string; resolve: () => void; reject: (e: Error) => void }[] = [];
  private multiPv = 0;
  private skill = FULL_SKILL;
  private disposed = false;

  constructor(private readonly createWorker: () => Worker | Promise<Worker> = browserWorker) {}

  initialize(): Promise<void> {
    if (this.disposed) return Promise.reject(new EngineFailure("The engine was shut down."));
    return (this.ready ??= this.boot().catch((error) => {
      this.kill(error);
      throw error;
    }));
  }

  private async boot() {
    let worker: Worker;
    try {
      worker = await this.createWorker();
    } catch (error) {
      throw error instanceof EngineFailure ? error : new EngineFailure("This browser could not start the analysis engine.");
    }
    if (this.disposed) {
      worker.terminate();
      throw new EngineFailure("The engine was shut down.");
    }
    this.worker = worker;
    this.multiPv = 0;
    this.skill = FULL_SKILL;
    worker.onmessage = (event) => {
      // A replaced worker can still deliver queued messages. Those are stale.
      if (this.worker !== worker || typeof event.data !== "string") return;
      for (const line of event.data.split(/\r?\n/)) if (line) this.receive(line);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      if (this.worker === worker) this.kill(new EngineFailure("The analysis engine stopped unexpectedly."));
    };
    await this.request("uci", "uciok");
    this.send("setoption name Hash value 32");
    this.send("ucinewgame");
    await this.request("isready", "readyok");
  }

  private request(command: string, word: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new EngineFailure("The analysis engine took too long to start.")), START_TIMEOUT);
      this.waiters.push({
        word,
        resolve: () => (clearTimeout(timer), resolve()),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.send(command);
    });
  }

  private send(command: string) {
    this.worker?.postMessage(command);
  }

  private receive(line: string) {
    const waiting = this.waiters.findIndex((w) => w.word === line.trim());
    if (waiting >= 0) return this.waiters.splice(waiting, 1)[0].resolve();
    const search = this.active;
    if (!search) return;
    const info = parseInfo(line, search.sideToMove);
    if (info) {
      if (!search.aborted && search.lines.add(info)) search.onProgress?.({ depth: info.depth, lines: search.lines.lines() });
      return;
    }
    const done = parseBestMove(line);
    if (!done) return;
    this.settle();
    if (search.aborted) return search.reject(new EngineAborted());
    const lines = search.lines.lines();
    const depth = lines[0]?.depth ?? 0;
    search.resolve({ lines, depth, reachedTarget: depth >= search.depth, bestMove: done.bestMove, elapsedMs: performance.now() - search.startedAt });
  }

  private settle() {
    this.active?.timers.forEach(clearTimeout);
    this.active = null;
  }

  /** Drops the worker. The next request starts a clean one. */
  private kill(error: Error) {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
    const search = this.active;
    this.settle();
    search?.reject(search.aborted ? new EngineAborted() : error);
    this.waiters.splice(0).forEach((w) => w.reject(error));
  }

  analyzePosition(request: SearchRequest, onProgress?: (p: EngineProgress) => void): Promise<SearchResult> {
    const run = this.queue.then(() => this.search(request, onProgress));
    this.queue = run.catch(() => {});
    return run;
  }

  private async search(request: SearchRequest, onProgress?: (p: EngineProgress) => void): Promise<SearchResult> {
    if (request.signal?.aborted) throw new EngineAborted();
    await this.initialize();
    if (request.signal?.aborted) throw new EngineAborted();
    return new Promise<SearchResult>((resolve, reject) => {
      const onAbort = () => this.stop();
      const cleanup = () => request.signal?.removeEventListener("abort", onAbort);
      const flips = request.moves.length % 2 === 1;
      const starts = turnOf(request.startFen);
      this.active = {
        sideToMove: flips ? (starts === "w" ? "b" : "w") : starts,
        depth: request.depth,
        lines: new LineCollector(),
        aborted: false,
        startedAt: performance.now(),
        onProgress,
        resolve: (r) => (cleanup(), resolve(r)),
        reject: (e) => (cleanup(), reject(e)),
        timers: [setTimeout(() => this.kill(new EngineFailure("The analysis engine stopped responding.")), request.moveTimeMs + STALL_MARGIN)],
      };
      request.signal?.addEventListener("abort", onAbort, { once: true });
      if (this.multiPv !== request.multiPv) this.send(`setoption name MultiPV value ${(this.multiPv = request.multiPv)}`);
      const skill = request.skill ?? FULL_SKILL;
      if (this.skill !== skill) this.send(`setoption name Skill Level value ${(this.skill = skill)}`);
      this.send(`position fen ${request.startFen}${request.moves.length ? ` moves ${request.moves.join(" ")}` : ""}`);
      this.send(`go depth ${request.depth} movetime ${request.moveTimeMs}${request.searchMoves?.length ? ` searchmoves ${request.searchMoves.join(" ")}` : ""}`);
    });
  }

  newGame() {
    // Queued so it can never land in the middle of a search.
    this.queue = this.queue.then(() => void (this.worker && !this.active && this.send("ucinewgame")));
  }

  /** Asks for a stop and waits for the matching bestmove. A worker that does not answer is replaced. */
  stop() {
    const search = this.active;
    if (!search || search.aborted) return;
    search.aborted = true;
    this.send("stop");
    search.timers.push(setTimeout(() => this.active === search && this.kill(new EngineAborted()), STOP_TIMEOUT));
  }

  dispose() {
    this.disposed = true;
    if (this.active) this.active.aborted = true;
    this.kill(new EngineAborted());
  }
}

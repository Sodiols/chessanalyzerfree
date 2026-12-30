import { spawn } from "node:child_process";
import path from "node:path";
import config from "@/config/engine.json";
import { StockfishEngine } from "@/features/analysis/engine/stockfish";

/** Runs the exact pinned WASM build behind the browser adapter, with a child process standing in for the Worker. */
export function nodeEngine() {
  return new StockfishEngine(() => {
    const child = spawn(process.execPath, [path.resolve("node_modules/stockfish/bin", config.js)]);
    const worker = {
      onmessage: null as ((e: { data: string }) => void) | null,
      onerror: null,
      postMessage: (text: string) => void child.stdin.write(`${text}\n`),
      terminate: () => void child.kill(),
    };
    let rest = "";
    child.stdout.on("data", (chunk: Buffer) => {
      const lines = (rest + chunk.toString()).split("\n");
      rest = lines.pop() ?? "";
      for (const data of lines) worker.onmessage?.({ data });
    });
    child.stdin.on("error", () => {});
    return worker as unknown as Worker;
  });
}

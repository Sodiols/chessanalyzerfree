// Measures the engine in a real browser against a running production build: npm run build && npm start, then npm run bench:engine
import { readFileSync } from "node:fs";
import * as playwright from "@playwright/test";

const base = process.env.BENCH_URL ?? "http://localhost:3000";
const engine = JSON.parse(readFileSync(new URL("../src/config/engine.json", import.meta.url), "utf8"));
const runs = ["chromium", "firefox", "webkit"];
for (const name of runs) {
  const browser = await playwright[name].launch();
  const page = await browser.newPage();
  await page.goto(`${base}/licenses`);
  const result = await page.evaluate(async ({ directory, js, wasm }) => {
    const out = {};
    let t = performance.now();
    const since = () => Math.round(performance.now() - t);
    const files = await Promise.all([js, wasm].map((f) => fetch(`${directory}/${f}`).then((r) => r.arrayBuffer())));
    out.downloadMs = since();
    out.bytes = files.reduce((s, f) => s + f.byteLength, 0);
    t = performance.now();
    const w = new Worker(`${directory}/${js}`);
    const until = (test) => new Promise((resolve) => (w.onmessage = (e) => test(String(e.data)) && resolve(String(e.data))));
    w.postMessage("uci");
    await until((l) => l.includes("uciok"));
    w.postMessage("isready");
    await until((l) => l.includes("readyok"));
    out.startMs = since();
    const middle = "r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 4 8";
    const go = async (command) => {
      w.postMessage(`position fen ${middle}`);
      t = performance.now();
      w.postMessage(command);
    };
    await go("go depth 30");
    await until((l) => / score /.test(l));
    out.firstEvaluationMs = since();
    await new Promise((r) => setTimeout(r, 500));
    t = performance.now();
    w.postMessage("stop");
    await until((l) => l.startsWith("bestmove"));
    out.stopMs = since();
    for (const depth of [12, 16, 18, 20]) {
      w.postMessage("ucinewgame");
      await go(`go depth ${depth} movetime 8000`);
      await until((l) => l.startsWith("bestmove"));
      out[`depth${depth}Ms`] = since();
    }
    w.terminate();
    return out;
  }, engine);
  console.log(JSON.stringify({ browser: `${name} ${browser.version()}`, ...result }));
  await browser.close();
}

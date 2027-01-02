import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type { FixtureName } from "../fixtures/labels";
import { heard, listen } from "../e2e/listen";
import { openFixture } from "../e2e/seed";

/**
 * Films the running app in real time together with the sound its own audio graph puts out.
 * Pictures and sound are placed on one clock from their timestamps, so the film shows the timing as it is.
 */
type Scene = { title: string; fixture: FixtureName; ply: number; hold: number; retry?: string };
const SCENES: Scene[] = [
  { title: "Normal move", fixture: "labels", ply: 2, hold: 1100 },
  { title: "Book move", fixture: "labels", ply: 1, hold: 1100 },
  { title: "Capture", fixture: "labels", ply: 8, hold: 1300 },
  { title: "Castling", fixture: "labels", ply: 11, hold: 1300 },
  { title: "Check", fixture: "check", ply: 3, hold: 1400 },
  { title: "Brilliant move", fixture: "labels", ply: 7, hold: 2100 },
  { title: "Blunder", fixture: "labels", ply: 10, hold: 1600 },
  { title: "Checkmate, then victory", fixture: "mate", ply: 5, hold: 3700 },
  { title: "Draw", fixture: "draw", ply: 8, hold: 2700 },
  { title: "Mistake corrected in training", fixture: "labels", ply: 9, hold: 2300, retry: "Nxe5" },
];
type Pcm = { rate: number; blocks: { time: number; data: number[] }[] };

const tap = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { pcm: Pcm; zero: number };
    w.pcm = { rate: 0, blocks: [] };
    const connect = AudioNode.prototype.connect as (n: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode) {
      if (target === this.context.destination && !w.pcm.rate) {
        w.pcm.rate = this.context.sampleRate;
        const recorder = (this.context as AudioContext).createScriptProcessor(1024, 1, 1);
        recorder.onaudioprocess = (e) => w.pcm.blocks.push({ time: e.playbackTime, data: [...e.inputBuffer.getChannelData(0)] });
        connect.call(this, recorder);
        connect.call(recorder, target);
      }
      return connect.call(this, target);
    } as typeof AudioNode.prototype.connect;
  });

for (const [index, scene] of SCENES.entries()) {
  test(`demo ${index} ${scene.title}`, async ({ page }, info) => {
    const folder = `.artifacts/demo/${info.project.name}/${String(index).padStart(2, "0")}`;
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    await tap(page);
    await listen(page, false);
    await openFixture(page, scene.fixture, `&ply=${scene.ply - 1}`);
    if (scene.retry) {
      await page.goto(page.url().replace("/analyzer?", "/training/retry?").replace(/ply=\d+/, `ply=${scene.ply}`));
      await page.getByLabel("Type a move").fill(scene.retry);
    }
    await page.waitForLoadState("networkidle");
    await page.evaluate((title) => {
      const note = document.createElement("div");
      note.innerHTML = `<b></b> <span>Test fixture, not an engine verdict</span>`;
      note.querySelector("b")!.textContent = title;
      note.style.cssText = "position:fixed;bottom:0;right:0;z-index:99;background:#edeae2;color:#15181a;font-size:14px;padding:4px 12px";
      document.body.append(note);
    }, scene.title);
    // The first click opens the audio device, away from the board.
    await page.mouse.click(3, 300);
    await page.waitForTimeout(400);

    const cdp = await page.context().newCDPSession(page);
    const frames: { at: number; data: string }[] = [];
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      frames.push({ at: metadata.timestamp! * 1000, data });
      void cdp.send("Page.screencastFrameAck", { sessionId });
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
    await page.waitForTimeout(500);
    if (scene.retry) await page.getByRole("button", { name: "Play", exact: true }).click();
    else await page.getByRole("button", { name: "Next move" }).click();
    await page.waitForTimeout(scene.hold);
    await cdp.send("Page.stopScreencast");

    const played = await heard(page);
    const pcm = await page.evaluate(() => (window as unknown as { pcm: Pcm }).pcm);
    const origin = await page.evaluate(() => performance.timeOrigin);
    expect(played.length).toBeGreaterThan(0);
    const sound = Float32Array.from(pcm.blocks.flatMap((b) => b.data));
    const loudest = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(loudest, "audible").toBeGreaterThan(0.03);
    expect(loudest, "never clipped").toBeLessThan(0.99);
    // The recorder adds its own delay. The start of the first sound is known exactly, so that is where the recording is pinned.
    const onset = sound.findIndex((v) => Math.abs(v) > 0.004) / pcm.rate;
    const first = played[0];
    const audible = (first.at + first.lag) / 1000;
    const start = frames[0].at - origin;
    const end = start + 500 + scene.hold;
    frames.forEach((f, i) => writeFileSync(`${folder}/${String(i).padStart(4, "0")}.jpg`, Buffer.from(f.data, "base64")));
    const list = frames.map((f, i) => `file '${String(i).padStart(4, "0")}.jpg'\nduration ${Math.max(0.001, ((frames[i + 1]?.at ?? end + origin) - f.at) / 1000).toFixed(4)}`);
    writeFileSync(`${folder}/frames.txt`, `${list.join("\n")}\nfile '${String(frames.length - 1).padStart(4, "0")}.jpg'\n`);
    const length = (end - start) / 1000;
    const shift = Math.round((audible - onset - start / 1000) * pcm.rate);
    const track = new Float32Array(Math.round(length * pcm.rate));
    for (let i = 0; i < track.length; i++) track[i] = sound[i - shift] ?? 0;
    writeFileSync(`${folder}/sound.f32`, Buffer.from(track.buffer));
    const run = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", "-nostdin", ...args], { timeout: 20_000, stdio: "ignore" });
    run("-f", "concat", "-safe", "0", "-i", `${folder}/frames.txt`, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=60,format=yuv420p", "-t", length.toFixed(3), "-c:v", "libx264", "-crf", "18", `${folder}-silent.mp4`);
    run("-i", `${folder}-silent.mp4`, "-f", "f32le", "-ar", String(pcm.rate), "-ac", "1", "-i", `${folder}/sound.f32`, "-c:v", "copy", "-ar", "48000", "-c:a", "aac", `${folder}.mp4`);
    console.log(scene.title.padEnd(30), `${frames.length} pictures`, `loudest ${(20 * Math.log10(loudest)).toFixed(1)} dB`, played.filter((p) => !p.stopped).map((p) => p.sound).join(" + "));
  });
}

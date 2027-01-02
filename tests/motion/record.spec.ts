import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import { PIECE_MS } from "../../src/components/flight";
import { openFixture } from "../e2e/seed";

const FRAME = 1000 / 60;
const STEPS = [
  { name: "book", ply: 1, ms: 170 },
  { name: "brilliant", ply: 7, ms: 440 },
  { name: "blunder", ply: 10, ms: 170 },
];

/** Moves every running animation to the given time, so each picture shows one exact moment. */
const seek = (page: Page, now: number) =>
  page.evaluate((t) => {
    const w = window as unknown as { births?: Map<Animation, number> };
    const births = (w.births ??= new Map());
    for (const a of document.getAnimations()) {
      if (!births.has(a)) {
        a.pause();
        births.set(a, t);
      }
      const at = t - births.get(a)!;
      if (at >= Number(a.effect!.getComputedTiming().endTime)) a.finish();
      else a.currentTime = at;
    }
  }, now);

for (const step of STEPS) {
  test(step.name, async ({ page }, info) => {
    const folder = `.artifacts/motion/${info.project.name}-${step.name}`;
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    await page.clock.install();
    await openFixture(page, "labels", `&ply=${step.ply - 1}`);
    await page.addStyleTag({ content: "nextjs-portal{display:none}" });
    await page.evaluate(() => {
      const note = document.createElement("div");
      note.textContent = "Test fixture. These labels are not engine verdicts.";
      note.style.cssText = "position:fixed;top:0;right:0;z-index:99;background:#edeae2;color:#15181a;font-size:11px;padding:2px 8px";
      document.body.append(note);
    });
    await page.waitForTimeout(300);
    await page.clock.pauseAt(Date.now() + 60_000);
    let index = 0;
    const shoot = () => page.screenshot({ path: `${folder}/${String(index++).padStart(3, "0")}.png` });
    for (let i = 0; i < 8; i++) await shoot();
    await page.getByRole("button", { name: "Next move" }).evaluate((b: HTMLElement) => b.click());
    const total = Math.ceil((PIECE_MS + step.ms + 450) / FRAME);
    let clock = 0;
    for (let f = 0; f < total; f++) {
      const target = Math.round((f + 1) * FRAME);
      await seek(page, f * FRAME);
      await shoot();
      await page.clock.runFor(target - clock);
      clock = target;
    }
    for (const [suffix, rate] of [["", 60], ["-quarter-speed", 15]] as const)
      execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(rate), "-i", `${folder}/%03d.png`, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-r", "60", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", `${folder}${suffix}.mp4`]);
  });
}

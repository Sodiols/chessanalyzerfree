import type { Page } from "@playwright/test";

export type Heard = { sound: string; /** When it is due, in page time. */ at: number; asked: number; /** Time the device adds before anything is audible. */ lag: number; stopped?: boolean; /** Ended early by the next action, whether or not it had begun. */ cut?: boolean };

/**
 * Writes down everything the page asks Web Audio to play. Install before the first navigation.
 * With `all`, the optional notes for quality and results are on, unless the test has saved something else.
 */
export const listen = (page: Page, all = true) =>
  page.addInitScript((all) => {
    const on = { on: true, volume: 60 };
    if (all && location.protocol.startsWith("http")) localStorage["plytrace:sound:2"] ??= JSON.stringify({ on: true, volume: 65, board: on, marks: on, results: on, training: on });
    const w = window as unknown as { heard: Heard[]; contexts: number };
    w.heard = [];
    w.contexts = 0;
    if (!("AudioContext" in window)) return;
    const from = new WeakMap<object, string>();
    const read = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function () {
      const data = await read.call(this);
      from.set(data, this.url);
      return data;
    };
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = async function (this: BaseAudioContext, data: ArrayBuffer) {
      const url = from.get(data) ?? "";
      const buffer = await decode.call(this, data);
      from.set(buffer, url);
      return buffer;
    } as typeof decode;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        w.contexts++;
      }
    };
    const start = AudioBufferSourceNode.prototype.start;
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      const now = performance.now();
      const { baseLatency = 0, outputLatency = 0 } = this.context as AudioContext;
      const entry: Heard = { sound: from.get(this.buffer!)!.split("/").pop()!.replace(".flac", ""), at: now + (when - this.context.currentTime) * 1000, asked: now, lag: Math.min(0.12, baseLatency + outputLatency) * 1000 };
      from.set(this, String(w.heard.push(entry) - 1));
      return start.call(this, when, offset);
    };
    AudioBufferSourceNode.prototype.stop = function (when) {
      const entry = w.heard[Number(from.get(this))];
      if (entry) entry.cut = true;
      // Before it had begun.
      if (entry && entry.at > performance.now()) entry.stopped = true;
      return stop.call(this, when);
    };
  }, all);
export const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: Heard[] }).heard);
/** Names of the sounds that were really heard since the last call. */
export async function take(page: Page, wait = 900): Promise<string[]> {
  await page.waitForTimeout(wait);
  return page.evaluate(() => (window as unknown as { heard: Heard[] }).heard.splice(0).filter((h) => !h.stopped).map((h) => h.sound));
}

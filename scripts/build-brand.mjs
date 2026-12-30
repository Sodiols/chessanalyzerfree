// Writes every brand file from src/config/brand.json: editable SVGs, favicon, app icons and the social preview.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const { symbol, favicon, wordmark } = JSON.parse(readFileSync("src/config/brand.json", "utf8"));
const INK = "#15181a";
const IVORY = "#edeae2";
const TILE = "#1b2023";
const GAP = 11;
const svg = (viewBox, body, attrs = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${attrs}>${body}</svg>\n`;
const mark = (fill) => `<path fill="${fill}" fill-rule="evenodd" d="${symbol.path}"/>`;
const lockup = (fill) => svg(`0 0 ${symbol.width + GAP + wordmark.width} 38`, `<title>Plytrace</title>${mark(fill)}<path fill="${fill}" d="${wordmark.path}" transform="translate(${symbol.width + GAP} 6)"/>`);

mkdirSync("public/brand", { recursive: true });
// "dark" and "light" name the background the file is made for.
for (const [ground, fill] of [["dark", IVORY], ["light", INK]]) {
  writeFileSync(`public/brand/plytrace-symbol-on-${ground}.svg`, svg(`0 0 ${symbol.width} ${symbol.height}`, `<title>Plytrace</title>${mark(fill)}`));
  writeFileSync(`public/brand/plytrace-wordmark-on-${ground}.svg`, lockup(fill));
}
// Every edge of the favicon falls on a whole pixel at 16.
const small = svg(`0 0 ${favicon.size} ${favicon.size}`, `<rect width="16" height="16" rx="2.5" fill="${TILE}"/><path fill="${IVORY}" fill-rule="evenodd" d="${favicon.path}"/>`);
writeFileSync("src/app/icon.svg", small);

const browser = await chromium.launch();
const page = await browser.newPage();
const raster = async (html, width, height) => {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ omitBackground: true });
};
/** Full-bleed square, with the symbol inside the zone that round masks keep. */
const app = (size) => svg("0 0 72 72", `<rect width="72" height="72" fill="${TILE}"/><g transform="translate(24 18)">${mark(IVORY)}</g>`, ` width="${size}" height="${size}"`);
for (const size of [192, 512]) writeFileSync(`public/brand/icon-${size}.png`, await raster(app(size), size, size));
writeFileSync("src/app/apple-icon.png", await raster(app(180), 180, 180));

const frames = [];
for (const size of [16, 32, 48]) frames.push([size, await raster(small.replace("<svg", `<svg width="${size}" height="${size}"`), size, size)]);
const head = Buffer.alloc(6 + 16 * frames.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(frames.length, 4);
let offset = head.length;
frames.forEach(([size, data], i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(size, at);
  head.writeUInt8(size, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(data.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += data.length;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([head, ...frames.map((f) => f[1])]));

// Social preview: the symbol standing on the board it was drawn from, two squares wide and three high.
const font = readFileSync("node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2").toString("base64");
const S = 126;
let squares = "";
for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) squares += `<rect x="${570 + c * S}" y="${r * S}" width="${S}" height="${S}" fill="${(r + c) % 2 ? "#6f7f8c" : "#e6d9bf"}"/>`;
const preview = `<style>@font-face{font-family:A;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}
body{background:${INK};color:${IVORY};font-family:A;width:1200px;height:630px;overflow:hidden;position:relative}
p{position:absolute;left:64px;top:386px;margin:0;white-space:nowrap;font-size:40px;line-height:1.18;font-weight:620;font-stretch:112%;letter-spacing:-.01em;width:480px}</style>
<svg width="1200" height="630" style="position:absolute;inset:0">${squares}<g transform="translate(${570 + S} ${S}) scale(${S / 12})">${mark(INK)}</g></svg>
<div style="position:absolute;left:64px;top:72px;width:330px">${lockup(IVORY)}</div><p>Replay your game.<br>Find the turning point.</p>`;
writeFileSync("src/app/opengraph-image.png", await raster(preview, 1200, 630));
writeFileSync("src/app/opengraph-image.alt.txt", "Plytrace. Replay your game. Find the turning point.\n");
await browser.close();

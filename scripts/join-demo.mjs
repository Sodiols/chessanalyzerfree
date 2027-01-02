// Joins the filmed scenes into one film per screen size. Run after `npm run motion:record`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, writeFileSync } from "node:fs";

for (const name of ["desktop", "mobile"].filter((n) => existsSync(`.artifacts/demo/${n}`))) {
  const folder = `.artifacts/demo/${name}`;
  const clips = readdirSync(folder).filter((f) => /^\d+\.mp4$/.test(f)).sort();
  writeFileSync(`${folder}/clips.txt`, clips.map((c) => `file '${c}'`).join("\n"));
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", `${folder}/clips.txt`, "-c:v", "libx264", "-crf", "19", "-c:a", "aac", `.artifacts/demo/plytrace-${name}.mp4`]);
}

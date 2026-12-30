// Usage: node narration/mix.mjs [voiceDir] [output] [linesFile] [video] [seconds]
// voiceDir holds 01.m4a ... 13.m4a (any audio format), or one full-length take named full.*
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const dir = process.argv[2] ?? path.join(here, "voice");
const output = process.argv[3] ?? path.join(here, "../out/invisible-signature-narrated.mp4");
const video = process.argv[5] ?? path.join(here, "../out/invisible-signature.mp4");
const total = Number(process.argv[6] ?? 60);
const lines = JSON.parse(readFileSync(process.argv[4] ?? path.join(here, "lines.json"), "utf8"));
const audio = readdirSync(dir).filter((f) => /\.(m4a|mp3|wav|aac|aiff?|ogg|opus|flac|mp4|mov)$/i.test(f));
const find = (name) => audio.find((f) => path.parse(f).name === name);
if (!existsSync(video)) throw new Error(`Missing ${video}: render the video first`);

const clean = "aresample=48000,aformat=channel_layouts=mono,highpass=f=80,afftdn=nr=10";
const head = "silenceremove=start_periods=1:start_threshold=-42dB";
const trim = `${head},areverse,${head},areverse`;
const level = "loudnorm=I=-16:TP=-2:LRA=7,aresample=48000";
const inputs = [];
const filters = [];
const work = mkdtempSync(path.join(tmpdir(), "narration-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));
const decode = (file, af) => execFileSync("ffmpeg", ["-v", "error", "-i", file, "-af", af, "-ac", "1", "-ar", "48000", "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
const full = find("full");
if (full) {
  inputs.push("-i", path.join(dir, full));
  filters.push(`[1:a]${clean},${level},apad,atrim=0:${total}[voice]`);
  console.log(`Using one full take: ${full}`);
} else {
  const missing = lines.filter((l) => !find(l.n)).map((l) => l.n);
  if (missing.length === lines.length) throw new Error(`No recordings (01..13 or full) in ${dir}`);
  if (missing.length) console.warn(`Missing lines, left silent: ${missing.join(", ")}`);
  // Lines are placed sample-accurately on one track
  const track = Buffer.alloc(total * 48000 * 2);
  for (const l of lines.filter((x) => find(x.n))) {
    const file = path.join(dir, find(l.n));
const pcm = decode(file, `${clean},${trim}`);
    const dur = pcm.length / 96000;
    if (dur < 0.2) throw new Error(`${file} appears to be silent`);
    const slot = l.to - l.from;
    const tempo = Math.min(1.15, Math.max(1, dur / slot));
    const end = l.from + dur / tempo;
    const next = lines[lines.indexOf(l) + 1]?.from ?? total - 0.5;
    console.log(`${l.n}: ${dur.toFixed(1)}s for a ${slot.toFixed(1)}s slot${tempo > 1 ? `, sped up x${tempo.toFixed(2)}` : ""}${end > next ? "  << OVERLAPS the next line, please re-record it shorter" : ""}`);
    const clip = decode(file, `${clean},${trim},atempo=${tempo},${level}`);
    const at = Math.round(l.from * 48000);
    for (let i = 0; i < clip.length / 2 && at + i < track.length / 2; i++) {
      const v = track.readInt16LE((at + i) * 2) + clip.readInt16LE(i * 2);
      track.writeInt16LE(Math.max(-32768, Math.min(32767, v)), (at + i) * 2);
    }
  }
  const raw = path.join(work, "voice.raw");
  writeFileSync(raw, track);
  inputs.push("-f", "s16le", "-ar", "48000", "-ac", "1", "-i", raw);
  filters.push("[1:a]anull[voice]");
}
filters.push(
  "[voice]asplit[key][say]",
  "[0:a]aresample=48000[music]",
  // music dips under the voice and swells back between lines
  "[music][key]sidechaincompress=threshold=0.02:ratio=4:attack=60:release=350[duck]",
  "[say]pan=stereo|c0=c0|c1=c0[wide]",
  "[duck][wide]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.84:level=false[out]",
);
const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", video, ...inputs, "-filter_complex", filters.join(";"),
  "-map", "0:v", "-map", "[out]", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-t", String(total), "-movflags", "+faststart", output], { stdio: "inherit" });
if (r.status) process.exit(r.status);
console.log(`Done: ${output}`);

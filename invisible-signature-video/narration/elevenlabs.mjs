// node --env-file=.env.elevenlabs narration/elevenlabs.mjs voices
// node --env-file=.env.elevenlabs narration/elevenlabs.mjs speak <voiceId> [--only=01,07] [--force]
// NARRATION_LINES=<json> and NARRATION_OUT=<dir> select another script and target folder
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
const key = process.env.ELEVENLABS_API_KEY?.trim();
if (!key) { console.error("ELEVENLABS_API_KEY is empty in .env.elevenlabs"); process.exit(1); }
const base = process.env.ELEVENLABS_BASE ?? "https://api.elevenlabs.io";
const call = async (url, init = {}) => {
  const r = await fetch(base + url, { ...init, headers: { "xi-api-key": key, "Content-Type": "application/json" } });
  if (!r.ok) { console.error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 400)}`); process.exit(1); }
  return r;
};
const [cmd, voice, ...flags] = process.argv.slice(2);
if (cmd === "voices") {
  const { voices } = await (await call("/v2/voices?page_size=100")).json();
  for (const v of voices) {
    const fa = v.verified_languages?.some((l) => l.language === "fa") ? "  [Persian verified]" : "";
    console.log(`${v.voice_id}  ${v.name} (${[v.category, v.labels?.gender, v.labels?.age].filter(Boolean).join(", ")})${fa}`);
  }
} else if (cmd === "speak" && voice) {
  const lines = JSON.parse(readFileSync(process.env.NARRATION_LINES ?? path.join(import.meta.dirname, "lines.json"), "utf8"));
  const only = flags.find((f) => f.startsWith("--only="))?.slice(7).split(",");
  const dir = process.env.NARRATION_OUT ?? path.join(import.meta.dirname, "elevenlabs", voice.replace(/\W/g, ""));
  mkdirSync(dir, { recursive: true });
  let used = 0;
  for (const l of lines) {
    const file = path.join(dir, `${l.n}.mp3`);
    if (only && !only.includes(l.n)) continue;
    if (existsSync(file) && !flags.includes("--force")) continue; // do not spend credits twice
    const r = await call(`/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: "POST",
      body: JSON.stringify({ text: l.text, model_id: process.env.ELEVENLABS_MODEL ?? "eleven_v4", language_code: "fa", seed: 7 }),
    });
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    used += l.text.length;
    console.log(`${l.n} ok`);
  }
  console.log(`Characters sent: ${used}. Next: node narration/mix.mjs ${dir}`);
} else console.log("Commands: voices | speak <voiceId> [--only=01,07] [--force]");

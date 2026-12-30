import sharp from 'sharp';
import { requireUser } from './auth.mjs';
import { fail, json, safeFetch } from './http-utils.mjs';
import { mapConcurrent } from '../src/utils/analysisStages.js';
import { VISUAL_SAMPLE, VISUAL_MIN } from '../src/utils/visualQuality.js';
import { GRID_COLUMNS, GRID_MAX_ROWS } from '../src/utils/instagramLayout.js';

const TILE = { width: 216, height: 288 }; // Instagram shows covers as 3:4.
const COVER = { width: 360, height: 480 }; // Larger, so quality can be judged.
const GAP = 4, MARGIN = 44;
const FORMATS = new Set(['jpeg', 'png', 'webp', 'heif']);
export const coverHost = raw => {
  try { const url = new URL(raw); return url.protocol === 'https:' && /\.(cdninstagram\.com|fbcdn\.net)$/i.test(url.hostname); }
  catch { return false; }
};
async function readCover(url) {
  if (!coverHost(url)) return null;
  try {
    const response = await safeFetch(url);
    if (!response.ok) return null;
    const image = sharp(Buffer.from(await response.arrayBuffer()), { limitInputPixels: 40e6 });
    if (!FORMATS.has((await image.metadata()).format)) return null;
    return await image.rotate().resize({ ...COVER, fit: 'cover' }).flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality: 88 }).toBuffer();
  } catch { return null; }
}
// Row numbers are drawn as bars because the production image has no fonts.
const SEGMENTS = { 0: 'abcefg', 1: 'cf', 2: 'acdeg', 3: 'acdfg', 4: 'bcdf', 5: 'abdfg', 6: 'abdefg', 7: 'acf', 8: 'abcdefg', 9: 'abcdfg' };
const BARS = { a: [0, 0, 20, 4], b: [0, 0, 4, 20], c: [16, 0, 4, 20], d: [0, 18, 20, 4], e: [0, 20, 4, 20], f: [16, 20, 4, 20], g: [0, 36, 20, 4] };
const digit = (value, left, top) => [...SEGMENTS[value]].map(key => { const [x, y, w, h] = BARS[key]; return `<rect x="${left + x}" y="${top + y}" width="${w}" height="${h}"/>`; }).join('');

export async function composeGrid(covers) {
  const tiles = await Promise.all(covers.map(cover => cover && sharp(cover).resize({ ...TILE, fit: 'cover' }).toBuffer()));
  const rows = tiles.length / GRID_COLUMNS;
  const width = MARGIN + GRID_COLUMNS * (TILE.width + GAP), height = rows * (TILE.height + GAP);
  const at = index => ({ left: MARGIN + (index % GRID_COLUMNS) * (TILE.width + GAP), top: Math.floor(index / GRID_COLUMNS) * (TILE.height + GAP) });
  const numbers = Array.from({ length: rows }, (_, i) => digit(i + 1, 12, i * (TILE.height + GAP) + TILE.height / 2 - 20)).join('');
  const empty = tiles.flatMap((tile, i) => tile ? [] : [`<rect x="${at(i).left}" y="${at(i).top}" width="${TILE.width}" height="${TILE.height}" fill="#c8c8c8"/>`]).join('');
  const image = await sharp({ create: { width, height, channels: 3, background: '#fff' } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${numbers}${empty}</svg>`), left: 0, top: 0 },
      ...tiles.flatMap((input, i) => input ? [{ input, ...at(i) }] : [])])
    .jpeg({ quality: 82 }).toBuffer();
  const preview = await sharp(image).resize({ width: 360 }).jpeg({ quality: 68 }).toBuffer();
  return { image, preview };
}

/** Numbered covers in sheets of six; the same sample size for every brand. */
export async function composeSheets(covers) {
  const sheets = [];
  for (let start = 0; start < covers.length; start += 6) {
    const group = covers.slice(start, start + 6);
    const width = 3 * (COVER.width + GAP), height = Math.ceil(group.length / 3) * (COVER.height + GAP);
    const at = i => ({ left: (i % 3) * (COVER.width + GAP), top: Math.floor(i / 3) * (COVER.height + GAP) });
    const labels = group.map((_, i) => { const text = String(start + i + 1), { left, top } = at(i);
      return `<rect x="${left}" y="${top}" width="${text.length * 28 + 12}" height="56" fill="#fff"/>${[...text].map((value, n) => digit(value, left + 10 + n * 28, top + 8)).join('')}`; }).join('');
    sheets.push(await sharp({ create: { width, height, channels: 3, background: '#fff' } })
      .composite([...group.map((input, i) => ({ input, ...at(i) })), { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${labels}</svg>`), left: 0, top: 0 }])
      .jpeg({ quality: 88 }).toBuffer());
  }
  return sheets;
}

export async function instagramGrid(request, db, read = readCover) {
  await requireUser(request, db, true);
  if (request.method !== 'POST') throw fail(405, 'POST required');
  const { covers } = await request.json();
  if (!Array.isArray(covers) || !covers.length || covers.length % GRID_COLUMNS || covers.length > GRID_COLUMNS * GRID_MAX_ROWS || covers.some(url => typeof url !== 'string')) throw fail(400, 'Invalid cover list.');
  const tiles = await mapConcurrent(covers, 6, read);
  const missing = tiles.flatMap((tile, i) => tile ? [] : [i]);
  if (missing.length === covers.length) return json({ loaded: 0, missing });
  const { image, preview } = await composeGrid(tiles);
  const sample = tiles.flatMap((tile, i) => tile ? [i] : []).slice(0, VISUAL_SAMPLE);
  const sheets = sample.length >= VISUAL_MIN ? (await composeSheets(sample.map(i => tiles[i]))).map(sheet => sheet.toString('base64')) : [];
  return json({ loaded: covers.length - missing.length, missing, sample, sheets, image: image.toString('base64'), preview: preview.toString('base64') });
}

import sharp from 'sharp';
import { requireUser } from './auth.mjs';
import { fail, json, safeFetch } from './http-utils.mjs';
import { mapConcurrent } from '../src/utils/analysisStages.js';
import { GRID_COLUMNS, GRID_MAX_ROWS } from '../src/utils/instagramLayout.js';

const TILE = { width: 216, height: 288 }; // Instagram shows covers as 3:4.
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
    return await image.rotate().resize({ ...TILE, fit: 'cover' }).flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality: 88 }).toBuffer();
  } catch { return null; }
}
// Row numbers are drawn as bars because the production image has no fonts.
const SEGMENTS = { 1: 'cf', 2: 'acdeg', 3: 'acdfg', 4: 'bcdf', 5: 'abdfg', 6: 'abdefg', 7: 'acf', 8: 'abcdefg', 9: 'abcdfg' };
const BARS = { a: [0, 0, 20, 4], b: [0, 0, 4, 20], c: [16, 0, 4, 20], d: [0, 18, 20, 4], e: [0, 20, 4, 20], f: [16, 20, 4, 20], g: [0, 36, 20, 4] };
const rowNumber = (row, top) => [...SEGMENTS[row]].map(key => { const [x, y, w, h] = BARS[key]; return `<rect x="${12 + x}" y="${top + y}" width="${w}" height="${h}"/>`; }).join('');

export async function composeGrid(tiles) {
  const rows = tiles.length / GRID_COLUMNS;
  const width = MARGIN + GRID_COLUMNS * (TILE.width + GAP), height = rows * (TILE.height + GAP);
  const at = index => ({ left: MARGIN + (index % GRID_COLUMNS) * (TILE.width + GAP), top: Math.floor(index / GRID_COLUMNS) * (TILE.height + GAP) });
  const numbers = Array.from({ length: rows }, (_, i) => rowNumber(i + 1, i * (TILE.height + GAP) + TILE.height / 2 - 20)).join('');
  const empty = tiles.flatMap((tile, i) => tile ? [] : [`<rect x="${at(i).left}" y="${at(i).top}" width="${TILE.width}" height="${TILE.height}" fill="#c8c8c8"/>`]).join('');
  const image = await sharp({ create: { width, height, channels: 3, background: '#fff' } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${numbers}${empty}</svg>`), left: 0, top: 0 },
      ...tiles.flatMap((input, i) => input ? [{ input, ...at(i) }] : [])])
    .jpeg({ quality: 82 }).toBuffer();
  const preview = await sharp(image).resize({ width: 360 }).jpeg({ quality: 68 }).toBuffer();
  return { image, preview };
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
  return json({ loaded: covers.length - missing.length, missing, image: image.toString('base64'), preview: preview.toString('base64') });
}

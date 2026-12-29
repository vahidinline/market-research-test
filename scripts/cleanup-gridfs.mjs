// Dry-run by default. Only historical, unreferenced draft manifests are eligible.
// Run with: node --env-file=.env.server scripts/cleanup-gridfs.mjs [--apply]
import { MongoClient, GridFSBucket, BSON } from 'mongodb';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const apply = process.argv.includes('--apply');
const cutoff = Date.now() - 24 * 60 * 60 * 1000;
const client = new MongoClient(process.env.MONGODB_URI || process.env.MONGODB_URL);
await client.connect();
const db = client.db(process.env.MONGODB_DB || 'market_research');
const bucket = new GridFSBucket(db, { bucketName: 'payloads' });
const files = db.collection('payloads.files');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function bytes(id) {
  const chunks = [];
  for await (const chunk of bucket.openDownloadStream(id)) chunks.push(chunk);
  return Buffer.concat(chunks);
}
async function mark() {
  const all = await files.find({}).toArray();
  const ids = new Set(all.map(f => f._id).filter(id => typeof id === 'string'));
  const live = new Set();
  function visit(value) {
    if (typeof value === 'string') { if (ids.has(value)) live.add(value); }
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value))
      Object.values(value).forEach(visit);
  }
  // Protect all references from application collections, including future fields.
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith('payloads.') || name.startsWith('system.')) continue;
    for await (const doc of db.collection(name).find({})) visit(doc);
  }
  // Protect recent uploads and recursively follow manifest references.
  for (const f of all) if (f.uploadDate?.getTime() >= cutoff && ids.has(f._id)) live.add(f._id);
  const scanned = new Set();
  for (const id of live) {
    if (scanned.has(id)) continue;
    scanned.add(id);
    const raw = await bytes(id);
    let value;
    try { value = JSON.parse(gunzipSync(raw).toString()); }
    catch { throw new Error('Cannot inspect a referenced file; cleanup aborted.'); }
    if (value?.format === 'snapshot-split-v1') visit(value.refs);
  }
  return { all, live };
}
try {
  const { all, live } = await mark();
  const candidates = [];
  for (const f of all) {
    if (live.has(f._id) || typeof f._id !== 'string' || !/^[a-f0-9-]{36}$/i.test(f._id) || !f.uploadDate || f.uploadDate.getTime() >= cutoff) continue;
    const raw = await bytes(f._id);
    let plain, value;
    try { plain = gunzipSync(raw); value = JSON.parse(plain.toString()); } catch { continue; }
    // Keep source blobs, completed reports, and unknown formats.
    if (value?.format !== 'snapshot-split-v1' || !value.data?._draft || digest(plain) !== f.filename) continue;
    candidates.push({ file: f, raw });
  }
  const total = candidates.reduce((n, c) => n + c.raw.length, 0);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', totalFiles: all.length,
    protectedFiles: live.size, candidateFiles: candidates.length, candidateMiB: +(total / 1048576).toFixed(2) }));
  if (apply && candidates.length) {
    const dir = join(process.env.GRIDFS_BACKUP_DIR || '/private/tmp', 'market-research-gridfs-backup-' + Date.now());
    await mkdir(dir, { mode: 0o700 });
    for (const { file, raw } of candidates) {
      await writeFile(join(dir, file._id + '.gz'), raw, { mode: 0o600, flag: 'wx' });
    }
    await writeFile(join(dir, 'files.json'), BSON.EJSON.stringify(candidates.map(c => c.file)), { mode: 0o600, flag: 'wx' });
    // Recheck all roots after the backup, before removing anything.
    const fresh = await mark();
    const freshFiles = new Map(fresh.all.map(f => [f._id, f]));
    let deleted = 0, removedBytes = 0;
    for (const { file, raw } of candidates) {
      const current = freshFiles.get(file._id);
      if (fresh.live.has(file._id) || !current || current.filename !== file.filename || current.length !== raw.length) continue;
      // Check direct application references again immediately before deletion.
      let referenced = false;
      for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
        if (name.startsWith('payloads.') || name.startsWith('system.')) continue;
        if (await db.collection(name).findOne({ blob: file._id }, { projection: { _id: 1 } })) { referenced = true; break; }
      }
      if (referenced) continue;
      await bucket.delete(file._id);
      deleted++; removedBytes += raw.length;
    }
    console.log(JSON.stringify({ backup: dir, deleted, removedMiB: +(removedBytes / 1048576).toFixed(2) }));
  }
} finally { await client.close(); }

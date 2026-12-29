// Restore missing files from a cleanup backup. Never overwrites existing IDs.
// Run with: node --env-file=.env.server scripts/restore-gridfs-backup.mjs BACKUP_DIRECTORY
import { MongoClient, GridFSBucket, BSON } from 'mongodb';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
const dir = process.argv[2];
if (!dir) throw new Error('Backup directory required.');
const metadata = BSON.EJSON.parse(await readFile(join(dir, 'files.json'), 'utf8'));
const client = await new MongoClient(process.env.MONGODB_URI || process.env.MONGODB_URL).connect();
try {
  const db = client.db(process.env.MONGODB_DB || 'market_research');
  const bucket = new GridFSBucket(db, { bucketName: 'payloads' });
  let restored = 0;
  for (const file of metadata) {
    if (typeof file._id !== 'string' || !/^[a-f0-9-]{36}$/i.test(file._id)) throw new Error('Invalid file ID.');
    const raw = await readFile(join(dir, file._id + '.gz'));
    if (createHash('sha256').update(gunzipSync(raw)).digest('hex') !== file.filename) throw new Error('Backup checksum mismatch.');
    if (await db.collection('payloads.files').findOne({ _id: file._id })) continue;
    await pipeline(Readable.from([raw]), bucket.openUploadStreamWithId(file._id, file.filename, { metadata: file.metadata }));
    restored++;
  }
  console.log({ restored });
} finally { await client.close(); }

import { MongoClient, GridFSBucket } from 'mongodb';
import { createHash, randomUUID, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { isStorageQuotaError } from './storage-errors.mjs';

let connection;
export function database() {
  if (!connection) connection = (async () => {
    const uri = process.env.MONGODB_URI || process.env.MONGODB_URL;
    if (!uri) throw new Error('MONGODB_URI or MONGODB_URL is required, including for local development.');
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || 'market_research');
    try { await Promise.all([
      db.collection('payloads.files').createIndex({ filename: 1 }),
      db.collection('projects').createIndex({ 'job.state': 1, 'job.until': 1, 'job.updatedAt': 1 }),
      db.collection('users').createIndex({ email: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('ai_cache').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('cache').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('ai_usage').createIndex({ providerId: 1, at: -1 }),
    ]); } catch (error) {
      // Atlas can block writes when full. Keep existing data readable.
      if (!isStorageQuotaError(error)) throw error;
      console.warn('MongoDB Atlas storage quota exceeded; writes are blocked.');
    }
    return db;
  })().catch(error => { connection = null; throw error; });
  return connection;
}
export async function closeDatabase() {
  if (connection) { const db = await connection; await db.client.close(); connection = null; }
}
export function canonical(value) {
  return Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
}
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(canonical(value))).digest('hex');
// GridFS avoids MongoDB's 16 MiB document limit. Store original JSON losslessly.
export async function putBlob(db, value) {
  const serialized = JSON.stringify(value);
  const id = hash(serialized);
  const bucket = new GridFSBucket(db, { bucketName: 'payloads' });
  const existing = await db.collection('payloads.files').findOne({ filename: id });
  if (existing) return existing._id;
  const fileId = randomUUID();
  const bytes = gzipSync(Buffer.from(serialized));
  await new Promise((resolve, reject) => {
    const stream = bucket.openUploadStreamWithId(fileId, id, { metadata: { encoding: 'gzip-json', sha256: id } });
    Readable.from([bytes]).pipe(stream).on('error', reject).on('finish', resolve);
  });
  return fileId;
}
export async function getBlob(db, id) {
  const chunks = [];
  for await (const chunk of new GridFSBucket(db, { bucketName: 'payloads' }).openDownloadStream(id)) chunks.push(chunk);
  return JSON.parse(gunzipSync(Buffer.concat(chunks)).toString());
}
function key() {
  const raw = process.env.APP_ENCRYPTION_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(raw)) throw new Error('APP_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters.');
  return Buffer.from(raw, 'hex');
}
export function encrypt(secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString('base64')).join('.');
}
export function decrypt(value) {
  const [iv, tag, data] = value.split('.').map(s => Buffer.from(s, 'base64'));
  const cipher = createDecipheriv('aes-256-gcm', key(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString();
}
export { randomUUID };

// Keep large collected sources immutable across draft checkpoints.
export async function putSnapshot(db, snapshot) {
  const data = structuredClone(snapshot);
  const refs = {};
  // Industry research can be large and appears in several parts of a draft.
  // Keep each distinct value once in GridFS instead of copying it into every
  // checkpoint. Restore the exact fields when reading the snapshot.
  const industryLocations = [
    ['projectTarget', data._project?.target],
    ['draftTarget', data._draft?.form?.target],
    ['draftForm', data._draft?.form],
  ];
  const industryRefs = {};
  const savedIndustry = new Map();
  for (const [location, parent] of industryLocations) {
    if (!parent || !Object.hasOwn(parent, 'industryIntelligence') || !parent.industryIntelligence) continue;
    const value = parent.industryIntelligence;
    const digest = hash(value);
    if (!savedIndustry.has(digest)) savedIndustry.set(digest, await putBlob(db, value));
    industryRefs[location] = savedIndustry.get(digest);
    delete parent.industryIntelligence;
  }
  if (Object.keys(industryRefs).length) refs.industryData = industryRefs;
  if (data._draft?.profilesData) {
    refs.draftSources = await putBlob(db, data._draft.profilesData);
    delete data._draft.profilesData;
  }
  if (data._rawSources) {
    refs.reportSources = await putBlob(db, data._rawSources);
    delete data._rawSources;
  }
  return putBlob(db, { format: 'snapshot-split-v1', data, refs });
}
export async function getSnapshot(db, id, format) {
  const value = await getBlob(db, id);
  if (format !== 'snapshot-split-v1') return value;
  if (value.refs.draftSources) value.data._draft.profilesData = await getBlob(db, value.refs.draftSources);
  if (value.refs.reportSources) value.data._rawSources = await getBlob(db, value.refs.reportSources);
  const industryLocations = {
    projectTarget: value.data._project?.target,
    draftTarget: value.data._draft?.form?.target,
    draftForm: value.data._draft?.form,
  };
  for (const [location, ref] of Object.entries(value.refs.industryData || {})) {
    if (industryLocations[location]) industryLocations[location].industryIntelligence = await getBlob(db, ref);
  }
  return value.data;
}

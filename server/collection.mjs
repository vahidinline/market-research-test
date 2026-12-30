import { hash, putBlob, getBlob, randomUUID, encrypt, decrypt } from './store.mjs';
import { fail, json } from './http-utils.mjs';
import { requireUser } from './auth.mjs';
import { HIGHLIGHTS_ACTOR } from '../src/utils/instagramHighlights.js';
const DAY = 86400000;
function actorAllowed(actor) {
  let adapters = {};
  try { adapters = JSON.parse(process.env.APIFY_PLATFORM_ADAPTERS || '{}'); } catch {}
  const list = ['apify/instagram-profile-scraper', 'apify/instagram-scraper', 'apify/instagram-search-scraper', HIGHLIGHTS_ACTOR, 'compass/google-maps-extractor', 'apify/google-search-scraper', process.env.APIFY_WEBSITE_ACTOR || 'apify/website-content-crawler',
    ...Object.values(adapters).map(x => x.actorId).filter(Boolean),
    ...(process.env.APIFY_ALLOWED_ACTORS || '').split(',').map(x => x.trim()).filter(Boolean)];
  return list.map(x => x.replace('~','/')).includes(String(actor).replace('~','/'));
}
export function normalizeInput(input) {
  const copy = structuredClone(input);
  if (Array.isArray(copy.usernames)) copy.usernames = [...new Set(copy.usernames.map(x => String(x).trim().replace(/^@/, '').toLowerCase()))].sort();
  if (Array.isArray(copy.searchStringsArray)) copy.searchStringsArray = [...new Set(copy.searchStringsArray.map(x => String(x).trim().replace(/\s+/g, ' ')))].sort();
  if (Array.isArray(copy.directUrls)) copy.directUrls = [...new Set(copy.directUrls)].sort();
  return copy;
}
async function apifySettings(db) {
  const saved = await db.collection('service_settings').findOne({ _id: 'apify' });
  return { token: saved?.encryptedKey ? decrypt(saved.encryptedKey) : process.env.APIFY_API_KEY,
    dailyLimit: saved?.dailyLimit || Number(process.env.APIFY_MAX_RUNS_PER_DAY) || 1000,
    cacheDays: saved?.cacheDays || 7 };
}
export async function apifyConfiguration(request, db) {
  await requireUser(request, db, true);
  const c = db.collection('service_settings');
  const current = await c.findOne({ _id: 'apify' });
  const budget = await db.collection('apify_budget').findOne({ _id: new Date().toISOString().slice(0, 10) });
  if (request.method === 'GET') return json({ usedToday: budget?.count || 0, configured: Boolean(current?.encryptedKey || process.env.APIFY_API_KEY),
    dailyLimit: current?.dailyLimit || Number(process.env.APIFY_MAX_RUNS_PER_DAY) || 1000, cacheDays: current?.cacheDays || 7 });
  if (request.method !== 'POST') throw fail(405, 'Method not allowed');
  const body = await request.json();
  const dailyLimit = Number(body.dailyLimit), cacheDays = Number(body.cacheDays);
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || !Number.isInteger(cacheDays) || cacheDays < 1 || cacheDays > 365) throw fail(400, 'Invalid limits');
  await c.updateOne({ _id: 'apify' }, { $set: { dailyLimit, cacheDays, ...(body.apiKey ? { encryptedKey: encrypt(String(body.apiKey)) } : {}) } }, { upsert: true });
  return json({ ok: true });
}
async function apifyFetch(db, path, options = {}) {
  const { token } = await apifySettings(db);
  if (!token) throw fail(503, 'Apify token is required.');
  const response = await fetch('https://api.apify.com/v2/' + path, { ...options, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, signal: AbortSignal.timeout(30000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const error = fail(response.status === 429 ? 429 : 502, body?.error?.message || 'Apify request failed.');
    error.definitiveRejection = [400, 401, 403, 404, 422, 429].includes(response.status);
    throw error;
  }
  return body;
}
export async function collect(request, db) {
  await requireUser(request, db, true);
  const c = db.collection('apify_runs');
  const url = new URL(request.url);
  if (request.method === 'POST') {
    const body = await request.json();
    const actor = (body.mode === 'website' ? process.env.APIFY_WEBSITE_ACTOR || 'apify/website-content-crawler' : body.actorId || '').replace('~','/');
    if (!actorAllowed(actor) || !body.input || typeof body.input !== 'object') throw fail(400, 'Actor or input not allowed.');
    const settings = await apifySettings(db);
    if (!settings.token) throw fail(503, 'Apify token is required.');
    const input = normalizeInput(body.input);
    const key = hash({ actor, input });
    let row = await c.findOne({ _id: key });
    if (row?.blob && row.expiresAt > new Date() && !body.refresh) return json({ collectionKey: key, status: 'SUCCEEDED', items: await getBlob(db, row.blob), cached: true });
    if (row?.runId && row.status === 'SUCCEEDED' && !row.blob) return json({ collectionKey: key, runId: row.runId, status: 'SUCCEEDED' });
    if (row && ['starting','RUNNING','READY','unknown'].includes(row.status)) {
      if (!row.runId) throw fail(409, 'شروع قبلی نیازمند تطبیق با Apify است؛ اجرای جدید آغاز نشد.');
      return json({ collectionKey: key, runId: row.runId, status: 'RUNNING' });
    }
    const owner = randomUUID();
    try {
      const claimed = await c.findOneAndUpdate({ _id: key, status: { $nin: ['starting','RUNNING','READY','unknown'] } },
        { $set: { actor, input, status: 'starting', owner, updatedAt: new Date() }, $unset: { runId: '', blob: '', expiresAt: '' } },
        { upsert: true, returnDocument: 'after' });
      if (!claimed) throw fail(409, 'Collection already starting.');
    } catch (error) {
      if (error.code === 11000) throw fail(409, 'Collection already starting.');
      throw error;
    }
    const day = new Date().toISOString().slice(0, 10);
    try {
      const budget = await db.collection('apify_budget').findOneAndUpdate({ _id: day, count: { $lt: settings.dailyLimit } },
        { $inc: { count: 1 } }, { upsert: true, returnDocument: 'after' });
      if (!budget) throw fail(429, 'Daily Apify run limit reached.');
    } catch (error) {
      await c.deleteOne({ _id: key, owner });
      if (error.code === 11000) throw fail(429, 'Daily Apify run limit reached.');
      throw error;
    }
    try {
      const result = await apifyFetch(db, 'acts/' + encodeURIComponent(actor.replace('/','~')) + '/runs', { method: 'POST', body: JSON.stringify(input) });
      if (!result.data?.id) throw fail(502, 'Apify did not return a run id.');
      await c.updateOne({ _id: key, owner }, { $set: { runId: result.data.id, status: result.data.status, updatedAt: new Date() } });
      return json({ collectionKey: key, runId: result.data.id, status: result.data.status }, 202);
    } catch (error) {
      // A timeout may have happened after a paid run was accepted.
      await c.updateOne({ _id: key, owner }, { $set: {
        status: error.definitiveRejection ? 'rejected' : 'unknown', updatedAt: new Date(),
      } });
      throw error;
    }
  }
  if (request.method !== 'GET') throw fail(405, 'Method not allowed');
  const key = url.searchParams.get('collectionKey');
  const row = await c.findOne({ _id: key });
  if (!row) throw fail(404, 'Collection not found');
  if (row.blob) return json({ status: 'SUCCEEDED', items: await getBlob(db, row.blob), cached: true });
  if (!row.runId) throw fail(409, 'Collection requires reconciliation.');
  const action = url.searchParams.get('action');
  if (action === 'status') {
    const run = await apifyFetch(db, 'actor-runs/' + encodeURIComponent(row.runId));
    await c.updateOne({ _id: key }, { $set: { status: run.data.status, updatedAt: new Date() } });
    return json({ status: run.data.status });
  }
  if (action !== 'results') throw fail(400, 'Unknown action');
  const run = await apifyFetch(db, 'actor-runs/' + encodeURIComponent(row.runId));
  if (run.data.status !== 'SUCCEEDED') throw fail(409, 'Run is not complete.');
  const items = [];
  for (let offset = 0; ; offset += 500) {
    const page = await apifyFetch(db, 'datasets/' + encodeURIComponent(run.data.defaultDatasetId) + '/items?clean=false&limit=500&offset=' + offset);
    if (!Array.isArray(page)) throw fail(502, 'Invalid dataset');
    items.push(...page);
    if (page.length < 500) break;
  }
  const blob = await putBlob(db, items);
  await c.updateOne({ _id: key }, { $set: { blob, status: 'SUCCEEDED', expiresAt: new Date(Date.now() + (await apifySettings(db)).cacheDays * DAY), updatedAt: new Date() } });
  return json({ items, status: 'SUCCEEDED' });
}
export async function collectionProblems(request, db) {
  await requireUser(request, db, true);
  if (request.method !== 'GET') throw fail(405, 'GET required');
  const rows = await db.collection('apify_runs').find({ status: { $in: ['unknown','starting'] }, runId: { $exists: false } },
    { projection: { actor: 1, status: 1, updatedAt: 1 } }).limit(100).toArray();
  return json({ collections: rows });
}
export async function reconcile(request, db) {
  await requireUser(request, db, true);
  const body = await request.json();
  const row = await db.collection('apify_runs').findOne({ _id: body.collectionKey });
  if (!row) throw fail(404, 'Collection not found');
  if (body.confirmedNoRun === true) {
    if (row.runId || !['unknown','starting'].includes(row.status)) throw fail(409, 'Collection cannot be reset.');
    await db.collection('apify_runs').deleteOne({ _id: row._id, status: row.status, runId: { $exists: false } });
    return json({ ok: true });
  }
  if (!body.runId) return json({ collection: { key: row._id, actor: row.actor, status: row.status, runId: row.runId || null } });
  const run = await apifyFetch(db, 'actor-runs/' + encodeURIComponent(body.runId));
  if (run.data?.actId !== (await apifyFetch(db, 'acts/' + encodeURIComponent(row.actor.replace('/','~')))).data?.id) throw fail(400, 'Actor mismatch');
  // Verify input rather than attaching an unrelated run from the same actor.
  const input = await apifyFetch(db, 'key-value-stores/' + encodeURIComponent(run.data.defaultKeyValueStoreId) + '/records/INPUT');
  if (hash(normalizeInput(input)) !== hash(row.input)) throw fail(400, 'Run input mismatch');
  await db.collection('apify_runs').updateOne({ _id: row._id }, { $set: { runId: body.runId, status: run.data.status } });
  return json({ ok: true });
}

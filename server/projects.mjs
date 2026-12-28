import { requireUser } from './auth.mjs';
import { hash, putBlob, putSnapshot, getSnapshot, randomUUID } from './store.mjs';
import { fail, json } from './http-utils.mjs';
export async function projects(request, db) {
  const url = new URL(request.url), id = url.searchParams.get('id'), token = url.searchParams.get('token');
  const c = db.collection('projects');
  if (request.method === 'GET' && token) {
    const row = await c.findOne({ _id: id, ownerTokenHash: hash(token) });
    if (!row) throw fail(403, 'لینک معتبر نیست.');
    return json({ id, name: row.name, snapshot: await getSnapshot(db, row.blob, row.format) });
  }
  const user = await requireUser(request, db);
  const allowed = row => {
    const access = row?.permissions?.[user._id] || user.permissions?.[row?._id];
    return user.role === 'root' || row?.ownerId === user._id || access === 'edit' || (request.method === 'GET' && access === 'view');
  };
  if (request.method === 'GET') {
    if (id) {
      const row = await c.findOne({ _id: id });
      if (!row || !allowed(row)) throw fail(403, 'دسترسی ندارید.');
      return json({ id, name: row.name, updated_at: row.updatedAt, snapshot: await getSnapshot(db, row.blob, row.format) });
    }
    const rows = await c.find(user.role === 'root' ? {} : { $or: [{ ownerId: user._id }, { ['permissions.' + user._id]: { $in: ['view','edit'] } }, { _id: { $in: Object.keys(user.permissions || {}).filter(id => ['view','edit'].includes(user.permissions[id])) } }] }).sort({ updatedAt: -1 }).toArray();
    const list = rows.map(row => ({ id: row._id, name: row.name, industry: row.industry, updated_at: row.updatedAt,
      snapshot: row.summary || {} }));
    return json({ projects: list });
  }
  if (request.method === 'DELETE') {
    const row = await c.findOne({ _id: id });
    if (!row || !allowed(row)) throw fail(403, 'دسترسی ندارید.');
    await c.deleteOne({ _id: id }); return json({ ok: true });
  }
  if (request.method !== 'POST') throw fail(405, 'Method not allowed');
  const body = await request.json();
  if (!body.name || !body.snapshot) throw fail(400, 'Project name and snapshot required.');
  const projectId = body.id || randomUUID();
  const existing = await c.findOne({ _id: projectId });
  if (existing && !allowed(existing)) throw fail(403, 'دسترسی ویرایش ندارید.');
  const blob = await putSnapshot(db, body.snapshot);
  const meta = body.snapshot._project || {};
  const summary = { _project: { ownerEmail: meta.ownerEmail, target: { ownerName: meta.target?.ownerName, ownerEmail: meta.target?.ownerEmail }, invitation: meta.invitation },
    ...(body.snapshot._draft ? { _draft: { stage: body.snapshot._draft.stage, error: body.snapshot._draft.error } } : {}) };
  const rawToken = body.snapshot?._project?.ownerAccessToken;
  await c.updateOne({ _id: projectId }, { $set: { name: body.name, industry: body.industry || '', blob, format: 'snapshot-split-v1', summary,
    ownerTokenHash: rawToken ? hash(rawToken) : null, updatedAt: new Date() },
    $setOnInsert: { ownerId: user._id, permissions: {}, createdAt: new Date() } }, { upsert: true });
  return json({ id: projectId });
}
export async function researchCache(request, db) {
  await requireUser(request, db, true);
  const url = new URL(request.url), c = db.collection('research_cache');
  if (request.method === 'GET') {
    const row = await c.findOne({ _id: url.searchParams.get('key'), expiresAt: { $gt: new Date() } });
    return row ? json({ payload: await getSnapshot(db, row.blob, row.format), updatedAt: row.updatedAt }) : json({ payload: null }, 404);
  }
  if (request.method !== 'POST') throw fail(405, 'Method not allowed');
  const { key, payload } = await request.json();
  if (typeof key !== 'string' || key.length > 2000 || payload === undefined) throw fail(400, 'Invalid cache entry');
  const blob = await putBlob(db, payload);
  await c.updateOne({ _id: key }, { $set: { blob, updatedAt: new Date(), expiresAt: new Date(Date.now() + 7 * 86400000) } }, { upsert: true });
  return json({ ok: true });
}

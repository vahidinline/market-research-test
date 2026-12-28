import { hash, putBlob, getBlob } from './store.mjs';
import { storageErrorResponse } from './storage-errors.mjs';
import { allowedOrigin, configuredOrigins } from './origin.mjs';
import { auth, requireUser } from './auth.mjs';
import { providers, analyze, usageReport } from './providers.mjs';
import { collect, reconcile, apifyConfiguration, collectionProblems } from './collection.mjs';
import { projects, researchCache } from './projects.mjs';
import { fail, json, safeFetch } from './http-utils.mjs';
import { seoAudit, discoverSeoFiles } from './seo.mjs';
async function website(request, db) {
  await requireUser(request, db, true);
  if (request.method !== 'POST') throw fail(405, 'POST required');
  const body = await request.json();
  const url = /^https?:/i.test(body.url) ? body.url : 'https://' + body.url;
  const cacheKey = 'website:' + hash(new URL(url).href);
  const cache = db.collection('website_cache');
  const hit = await cache.findOne({ _id: cacheKey, expiresAt: { $gt: new Date() } });
  if (hit && !body.refresh) return json(await getBlob(db, hit.blob));
  const response = await safeFetch(url);
  const html = await response.text();
  const target = new URL(response.url || url);
  const discovery = await discoverSeoFiles(target, url => safeFetch(url));
  const seo = seoAudit(html, target, response, discovery);
  const result = { url: target.href, status: response.status, title: seo.checks.title,
    rawHtml: html, text: html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g,' ').trim(),
    hasBooking: /رزرو|booking|appointment/i.test(html), hasContact: /contact|تماس/i.test(html),
    hasBlog: /blog|بلاگ/i.test(html), mobileMeta: seo.checks.viewport, seo };
  if (response.ok) {
    const blob = await putBlob(db, result);
    await cache.replaceOne({ _id: cacheKey }, { _id: cacheKey, blob, expiresAt: new Date(Date.now() + 86400000) }, { upsert: true });
  }
  return json(result);
}
async function sendInvite(request, db) {
  await requireUser(request, db, true);
  if (request.method !== 'POST') throw fail(405, 'POST required');
  const body = await request.json();
  const row = await db.collection('projects').findOne({ _id: body.projectId });
  if (!row) throw fail(404, 'Project not found');
  const { getSnapshot, hash } = await import('./store.mjs');
  const snapshot = await getSnapshot(db, row.blob, row.format);
  const link = new URL(body.panelUrl);
  const origin = configuredOrigins()[0] || new URL(request.url).origin;
  if (link.origin !== origin || link.searchParams.get('project') !== body.projectId ||
    hash(link.searchParams.get('token') || '') !== row.ownerTokenHash ||
    snapshot._project?.ownerEmail !== String(body.ownerEmail).toLowerCase()) throw fail(400, 'Invalid owner link');
  if (!process.env.SENDPULSE_API_KEY) throw fail(503, 'SendPulse access token is not configured.');
  const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const html = `<div dir="rtl"><p>گزارش تحقیق بازار ${escape(body.projectName || '')} آماده است.</p><a href="${escape(link.href)}">مشاهده گزارش</a></div>`;
  const r = await fetch('https://api.sendpulse.com/smtp/emails', { method: 'POST', headers: { authorization: 'Bearer ' + process.env.SENDPULSE_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: { subject: 'گزارش تحقیق بازار شما', html: Buffer.from(html).toString('base64'),
      from: { name: process.env.SENDPULSE_FROM_NAME || 'Market Research', email: process.env.SENDPULSE_FROM_EMAIL },
      to: [{ email: body.ownerEmail }] } }), signal: AbortSignal.timeout(30000) });
  const result = await r.json();
  if (!r.ok || result.result !== true) throw fail(502, 'SendPulse failed.');
  return json({ ok: true, result });
}
function streamAnalysis(request, db) {
  const encoder = new TextEncoder();
  let closed = false, heartbeat;
  const stream = new ReadableStream({
    start(controller) {
      const send = event => { if (!closed) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n')); };
      send({ event: 'accepted' });
      heartbeat = setInterval(() => send({ event: 'heartbeat' }), 10000);
      heartbeat.unref();
      void (async () => {
        let response;
        try { response = await analyze(request, db); }
        catch (error) { response = json({ error: storageErrorResponse(error) || (error.status ? error.message : 'Analysis failed.'), retryAfterSeconds: error.retryAfter }, storageErrorResponse(error) ? 507 : error.status || 500); }
        try { send({ event: 'result', status: response.status, data: await response.json() }); }
        finally { clearInterval(heartbeat); if (!closed) { closed = true; controller.close(); } }
      })().catch(() => { clearInterval(heartbeat); if (!closed) { closed = true; controller.close(); } });
    },
    cancel() { closed = true; clearInterval(heartbeat); },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
}
export async function api(request, db) {
  try {
    const url = new URL(request.url);
    // Browser mutations must come from the same origin. CLI clients use session cookies explicitly.
    const origin = request.headers.get('origin');
    if (!['GET','HEAD'].includes(request.method) && origin && !allowedOrigin(origin, request.url)) throw fail(403, 'Origin rejected.');
    if (url.pathname === '/api/health') { await db.command({ ping: 1 }); return json({ ok: true }); }
    if (url.pathname.startsWith('/api/auth/')) return await auth(request, db);
    if (url.pathname === '/api/providers') return await providers(request, db);
    if (url.pathname === '/api/ai/usage') return await usageReport(request, db);
    if (url.pathname === '/api/ai') {
      if (request.method === 'GET') { await requireUser(request, db); return json({ ok: true, provider: 'panel' }); }
      if (request.headers.get('accept')?.includes('application/x-ndjson')) return streamAnalysis(request, db);
      return await analyze(request, db);
    }
    if (url.pathname === '/api/apify/problems') return await collectionProblems(request, db);
    if (url.pathname === '/api/apify/settings') return await apifyConfiguration(request, db);
    if (url.pathname === '/api/collection-config') {
      await requireUser(request, db, true);
      let adapters = {};
      try { adapters = JSON.parse(process.env.APIFY_PLATFORM_ADAPTERS || '{}'); } catch { throw fail(503, 'Invalid platform adapters configuration'); }
      return json({ adapters });
    }
    if (url.pathname === '/api/apify/reconcile' && request.method === 'POST') return await reconcile(request, db);
    if (url.pathname === '/api/apify') return await collect(request, db);
    if (url.pathname === '/api/projects') return await projects(request, db);
    if (url.pathname === '/api/research-cache') return await researchCache(request, db);
    if (url.pathname === '/api/website') return await website(request, db);
    if (url.pathname === '/api/send-invite') return await sendInvite(request, db);
    throw fail(404, 'API not found');
  } catch (error) {
    const storageMessage = storageErrorResponse(error);
    return json({ error: storageMessage || (error.status ? error.message : 'Server operation failed.'), retryAfterSeconds: error.retryAfter }, storageMessage ? 507 : error.status || 500);
  }
}

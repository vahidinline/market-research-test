import { encrypt, decrypt, hash, randomUUID } from './store.mjs';
import { fail, json, publicUrl } from './http-utils.mjs';
import { requireUser } from './auth.mjs';
const types = ['openai', 'openai-compatible', 'gemini', 'anthropic'];
const safe = p => ({ id: p._id, name: p.name, type: p.type, model: p.model, baseUrl: p.baseUrl,
  maxOutputTokens: p.maxOutputTokens, requestsPerMinute: p.requestsPerMinute, tokensPerMinute: p.tokensPerMinute,
  hasKey: Boolean(p.encryptedKey), updatedAt: p.updatedAt });
export async function providers(request, db) {
  await requireUser(request, db, true);
  const collection = db.collection('providers');
  if (request.method === 'GET') return json({ providers: (await collection.find().toArray()).map(safe) });
  const url = new URL(request.url);
  if (request.method === 'DELETE') {
    await collection.deleteOne({ _id: url.searchParams.get('id') });
    return json({ ok: true });
  }
  if (request.method !== 'POST') throw fail(405, 'Method not allowed');
  const body = await request.json();
  if (!types.includes(body.type) || !String(body.name || '').trim() || !String(body.model || '').trim()) throw fail(400, 'نام، نوع و مدل الزامی است.');
  const defaults = { openai: 'https://api.openai.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta', anthropic: 'https://api.anthropic.com/v1' };
  const baseUrl = String(body.baseUrl || defaults[body.type] || '').replace(/\/$/, '');
  const checked = await publicUrl(baseUrl);
  if (checked.url.protocol !== 'https:') throw fail(400, 'Provider endpoint must use HTTPS.');
  const id = body.id || randomUUID();
  const previous = await collection.findOne({ _id: id });
  if (body.id && !previous) throw fail(404, 'Provider not found');
  const encryptedKey = body.apiKey ? encrypt(String(body.apiKey)) : previous?.encryptedKey;
  if (!encryptedKey) throw fail(400, 'API key is required.');
  const doc = { _id: id, name: String(body.name).slice(0, 100), type: body.type, model: String(body.model).trim().slice(0, 200),
    baseUrl, encryptedKey, maxOutputTokens: Math.max(1000, Math.min(32000, Number(body.maxOutputTokens) || 7000)),
    requestsPerMinute: Math.max(1, Math.min(10000, Number(body.requestsPerMinute) || 60)),
    tokensPerMinute: Math.max(8000, Math.min(10000000, Number(body.tokensPerMinute) || 100000)), updatedAt: new Date() };
  await collection.replaceOne({ _id: id }, doc, { upsert: true });
  return json({ provider: safe(doc) });
}
// Images reach the model as extra parts; text-only requests keep their old shape.
export function upstreamBody(p, prompt, output, images = []) {
  if (p.type === 'gemini') return { contents: [{ role: 'user', parts: [...images.map(x => ({ inline_data: { mime_type: x.mimeType, data: x.data } })), { text: prompt }] }], generationConfig: { responseMimeType: 'application/json', maxOutputTokens: output,
    // Thought summaries keep the stream active while the model thinks; callUpstream drops them.
    ...(/^gemini-(2\.5|[3-9])/.test(p.model || '') ? { thinkingConfig: { includeThoughts: true } } : {}) } };
  if (p.type === 'anthropic') return { model: p.model, max_tokens: output, system: 'Return only valid JSON.', messages: [{ role: 'user', content: images.length
    ? [...images.map(x => ({ type: 'image', source: { type: 'base64', media_type: x.mimeType, data: x.data } })), { type: 'text', text: prompt }] : prompt }] };
  return { model: p.model, max_tokens: output, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: 'Return only valid JSON.' }, { role: 'user', content: images.length
    ? [...images.map(x => ({ type: 'image_url', image_url: { url: `data:${x.mimeType};base64,${x.data}` } })), { type: 'text', text: prompt }] : prompt }] };
}
export const validImages = images => Array.isArray(images) && images.length <= 2 && images.every(x => x?.mimeType === 'image/jpeg' && typeof x.data === 'string' && x.data.length <= 4_000_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(x.data));
const IMAGE_TOKENS = 3000; // Conservative reservation per image.
// A silent connection to Gemini is closed after about a minute, so answers are
// read as a stream and joined into the shape of one normal response.
export function joinGeminiStream(raw) {
  const parts = []; const result = {};
  for (const event of raw.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
    if (!data) continue;
    let chunk;
    try { chunk = JSON.parse(data); } catch { continue; } // A cut-off event never carries a finish reason we keep.
    const candidate = chunk.candidates?.[0];
    parts.push(...(candidate?.content?.parts || []));
    if (candidate?.finishReason) result.finishReason = candidate.finishReason;
    if (chunk.usageMetadata) result.usageMetadata = chunk.usageMetadata;
    if (chunk.promptFeedback) result.promptFeedback = chunk.promptFeedback;
  }
  return { candidates: [{ content: { parts }, finishReason: result.finishReason }], usageMetadata: result.usageMetadata, promptFeedback: result.promptFeedback };
}
async function callUpstream(p, prompt, output, images) {
  const key = decrypt(p.encryptedKey);
  let endpoint, headers;
  const body = upstreamBody(p, prompt, output, images);
  if (p.type === 'gemini') {
    endpoint = `${p.baseUrl}/models/${encodeURIComponent(p.model)}:streamGenerateContent?alt=sse`;
    headers = { 'x-goog-api-key': key };
  } else if (p.type === 'anthropic') {
    endpoint = p.baseUrl + '/messages'; headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  } else {
    endpoint = p.baseUrl + '/chat/completions'; headers = { authorization: 'Bearer ' + key };
  }
  await publicUrl(endpoint);
  const response = await fetch(endpoint, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(180000), redirect: 'error' });
  const data = p.type === 'gemini' && response.ok ? joinGeminiStream(await response.text()) : await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(fail(response.status >= 500 ? 502 : response.status, 'خطای ارائه‌دهنده مدل (' + response.status + ').'),
    { retryAfter: Number(response.headers.get('retry-after')) || 60 });
  let content, complete;
  if (p.type === 'gemini') {
    content = data.candidates?.[0]?.content?.parts?.filter(x => !x.thought).map(x => x.text || '').join('');
    complete = data.candidates?.[0]?.finishReason === 'STOP';
  } else if (p.type === 'anthropic') {
    content = data.content?.filter(x => x.type === 'text').map(x => x.text).join('');
    complete = data.stop_reason === 'end_turn';
  } else {
    content = data.choices?.[0]?.message?.content;
    complete = data.choices?.[0]?.finish_reason === 'stop';
  }
  if (!complete || !content) {
    // The reason tells a safety stop apart from an output limit.
    const reason = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason || data.stop_reason || data.choices?.[0]?.finish_reason;
    throw fail(502, `پاسخ مدل کامل نیست${/^[A-Za-z_]{1,40}$/.test(reason || '') ? ` (${reason})` : ''}.`);
  }
  return { content, usage: data.usage || data.usageMetadata || null };
}
export async function analyze(request, db) {
  const user = await requireUser(request, db, true);
  if (request.method !== 'POST') throw fail(405, 'POST required');
  const body = await request.json();
  const p = await db.collection('providers').findOne({ _id: body.providerId });
  if (!p) throw fail(400, 'ارائه‌دهنده را در پنل انتخاب کنید.');
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || Buffer.byteLength(body.prompt) > 56000) throw fail(413, 'Prompt exceeds input budget.');
  const images = body.images ?? [];
  if (!validImages(images)) throw fail(400, 'Invalid images.');
  const output = Math.min(32000, p.maxOutputTokens, Math.max(1000, Number(body.maxOutputTokens) || p.maxOutputTokens));
  const cacheKey = hash({ kind: 'ai-v1', provider: p._id, revision: p.updatedAt.toISOString(), prompt: body.prompt, output, ...(images.length ? { images: images.map(x => hash(x.data)) } : {}) });
  const cache = db.collection('ai_cache');
  const hit = await cache.findOne({ _id: cacheKey, expiresAt: { $gt: new Date() } });
  if (hit) return json({ ...hit.result, _routerDiagnostic: { ...hit.result._routerDiagnostic, cacheHit: true } });
  // A lease prevents concurrent identical requests from paying twice.
  const owner = randomUUID();
  const locks = db.collection('leases');
  const lockKey = 'ai:' + cacheKey;
  const claim = await locks.findOneAndUpdate({ _id: lockKey, $or: [{ until: { $lte: new Date() } }, { owner }] },
    { $set: { owner, until: new Date(Date.now() + 210000) } }, { upsert: true, returnDocument: 'after' }).catch(error => { if (error.code === 11000) return null; throw error; });
  if (!claim) return json({ error: 'درخواست مشابه در حال اجراست.', retryAfterSeconds: 5 }, 429, { 'retry-after': '5' });
  try {
    const usage = db.collection('ai_usage');
    const estimate = Buffer.byteLength(body.prompt) + output + images.length * IMAGE_TOKENS;
    if (estimate > p.tokensPerMinute) throw fail(413, 'درخواست از بودجه توکن دقیقه‌ای این مدل بزرگ‌تر است.');
    const quotaKey = 'quota:' + p._id;
    const quotaOwner = randomUUID();
    let quotaLock;
    try {
      quotaLock = await locks.findOneAndUpdate({ _id: quotaKey, until: { $lte: new Date() } },
        { $set: { owner: quotaOwner, until: new Date(Date.now() + 10000) } }, { upsert: true, returnDocument: 'after' });
    } catch (error) { if (error.code !== 11000) throw error; }
    if (!quotaLock) return json({ error: 'در انتظار رزرو سهمیه.', retryAfterSeconds: 2 }, 429);
    const usageId = randomUUID();
    try {
      const since = new Date(Date.now() - 60000);
      const recent = await usage.find({ providerId: p._id, at: { $gt: since } }).toArray();
      if (recent.length >= p.requestsPerMinute || recent.reduce((n,x) => n + x.reservedTokens, 0) + estimate > p.tokensPerMinute)
        return json({ error: 'سهمیه محلی مدل پر است.', retryAfterSeconds: 60 }, 429, { 'retry-after': '60' });
      await usage.insertOne({ _id: usageId, providerId: p._id, userId: user._id, at: new Date(), reservedTokens: estimate, cacheKey, status: 'started' });
    } finally { await locks.deleteOne({ _id: quotaKey, owner: quotaOwner }); }
    try {
      const result = await callUpstream(p, body.prompt, output, images);
      const response = { choices: [{ message: { content: result.content }, finish_reason: 'stop' }], usage: result.usage,
        _routerDiagnostic: { provider: p.type, selectedModel: p.model, providerId: p._id, usage: result.usage } };
      await cache.replaceOne({ _id: cacheKey }, { _id: cacheKey, result: response, expiresAt: new Date(Date.now() + 7 * 86400000) }, { upsert: true });
      await usage.updateOne({ _id: usageId }, { $set: { status: 'completed', actualUsage: result.usage } });
      return json(response);
    } catch (error) {
      await usage.updateOne({ _id: usageId }, { $set: { status: 'failed' } });
      throw error;
    }
  } finally { await locks.deleteOne({ _id: lockKey, owner }); }
}
export async function usageReport(request, db) {
  await requireUser(request, db, true);
  return json({ usage: await db.collection('ai_usage').find({}, { projection: { cacheKey: 0 } }).sort({ at: -1 }).limit(200).toArray() });
}

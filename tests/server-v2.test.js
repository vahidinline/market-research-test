import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { hash, encrypt, decrypt, putBlob, getBlob, putSnapshot, getSnapshot } from '../server/store.mjs';
import { normalizeInput } from '../server/collection.mjs';
import { privateAddress, publicUrl } from '../server/http-utils.mjs';
import { api } from '../server/api.mjs';
import { bootstrap } from '../server/auth.mjs';

test('canonical keys reuse reordered input without changing other parameters', () => {
  assert.equal(hash(normalizeInput({ usernames: ['@Foo','bar','foo'], limit: 30 })),
    hash(normalizeInput({ limit: 30, usernames: ['BAR','foo'] })));
  assert.notEqual(hash({ limit: 30 }), hash({ limit: 31 }));
});
test('encrypted credentials round trip and reject tampering', () => {
  const old = process.env.APP_ENCRYPTION_KEY;
  process.env.APP_ENCRYPTION_KEY = 'ab'.repeat(32);
  try {
    const value = encrypt('test-secret');
    assert.ok(!value.includes('test-secret'));
    assert.equal(decrypt(value), 'test-secret');
    assert.throws(() => decrypt(value.replace(/^./, c => c === 'A' ? 'B' : 'A')));
  } finally { if (old === undefined) delete process.env.APP_ENCRYPTION_KEY; else process.env.APP_ENCRYPTION_KEY = old; }
});
test('website destinations block private networks and non-HTTP schemes', async () => {
  for (const address of ['127.0.0.1','10.1.1.1','169.254.169.254','::1','::ffff:127.0.0.1']) assert.ok(privateAddress(address));
  await assert.rejects(publicUrl('http://127.0.0.1/'));
  await assert.rejects(publicUrl('file:///etc/passwd'));
});

test('MongoDB integration: auth, full payload, provider and Apify cache', { skip: !process.env.MONGODB_TEST_URI }, async t => {
  const client = await new MongoClient(process.env.MONGODB_TEST_URI).connect();
  const db = client.db('mr_test_' + crypto.randomUUID().replaceAll('-', ''));
  const previous = { ...process.env };
  Object.assign(process.env, { ROOT_EMAIL: 'root@example.test', ROOT_PASSWORD: 'test-password-12345',
    APP_ENCRYPTION_KEY: 'ab'.repeat(32), APIFY_API_KEY: 'test-apify' });
  t.after(async () => { await db.dropDatabase(); await client.close(); for (const k of ['ROOT_EMAIL','ROOT_PASSWORD','APP_ENCRYPTION_KEY','APIFY_API_KEY']) {
    if (previous[k] === undefined) delete process.env[k]; else process.env[k] = previous[k];
  } });
  await bootstrap(db);
  const request = (path, method = 'GET', body, cookie) => new Request('https://app.test' + path, { method,
    headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  assert.equal((await api(request('/api/ai', 'POST', { prompt: 'x' }), db)).status, 401);
  const login = await api(request('/api/auth/login', 'POST', { email: 'root@example.test', password: 'test-password-12345' }), db);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const large = { text: 'داده کامل'.repeat(2000000), extra: [1,2,3] };
  const id = await putBlob(db, large);
  assert.deepEqual(await getBlob(db, id), large);
  const industry = { evidence: ['raw evidence'.repeat(10000)] };
  const snapshot = { _project: { target: { industryIntelligence: industry } },
    _draft: { form: { industryIntelligence: industry, target: { industryIntelligence: industry } } } };
  const snapshotId = await putSnapshot(db, snapshot);
  const manifest = await getBlob(db, snapshotId);
  assert.equal(new Set(Object.values(manifest.refs.industryData)).size, 1);
  assert.deepEqual(await getSnapshot(db, snapshotId, 'snapshot-split-v1'), snapshot);
  const save = await api(request('/api/projects', 'POST', { id: 'p1', name: 'Test', snapshot: { _project: { ownerAccessToken: 'owner' }, full: large } }, cookie), db);
  assert.equal(save.status, 200);
  assert.equal((await api(request('/api/projects?id=p1&token=bad'), db)).status, 403);
  const ownerView = await api(request('/api/projects?id=p1&token=owner'), db);
  assert.equal(ownerView.status, 200);
  assert.deepEqual((await ownerView.json()).snapshot.full, large);
  const list = await (await api(request('/api/projects', 'GET', undefined, cookie), db)).json();
  assert.equal(list.projects[0].snapshot.full, undefined);
  const provider = await api(request('/api/providers', 'POST', { name: 'Test', type: 'openai-compatible', model: 'test',
    baseUrl: 'https://1.1.1.1/v1', apiKey: 'secret' }, cookie), db);
  assert.equal(provider.status, 200);
  const p = (await provider.json()).provider;
  assert.equal(p.apiKey, undefined);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    calls++;
    if (String(url).includes('/chat/completions')) return Response.json({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { total_tokens: 10 } });
    if (String(url).includes('/acts/')) return Response.json({ data: { id: 'run1', status: 'READY' } });
    if (String(url).includes('/actor-runs/')) return Response.json({ data: { status: 'SUCCEEDED', defaultDatasetId: 'ds1' } });
    if (String(url).includes('/datasets/')) return Response.json([{ username: 'foo', arbitraryField: 'retained' }]);
    throw new Error('Unexpected upstream');
  });
  const ai = () => api(request('/api/ai', 'POST', { providerId: p.id, prompt: 'test' }, cookie), db);
  assert.equal((await ai()).status, 200);
  assert.equal((await ai()).status, 200);
  assert.equal(calls, 1);
  const apify = () => api(request('/api/apify', 'POST', { actorId: 'apify/instagram-profile-scraper', input: { usernames: ['Foo'] } }, cookie), db);
  const start = await (await apify()).json();
  const result = await api(request('/api/apify?action=results&collectionKey=' + start.collectionKey, 'GET', undefined, cookie), db);
  assert.equal((await result.json()).items[0].arbitraryField, 'retained');
  const before = calls;
  assert.equal((await (await apify()).json()).cached, true);
  assert.equal(calls, before);
});

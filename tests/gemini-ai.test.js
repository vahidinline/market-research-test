import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../public/_worker.js';

function environment(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const db = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
        first() { return sqlite.prepare(sql).get(...args); },
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { const result = statements.map(statement => statement.run()); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
  return { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-secret', GEMINI_MODEL: 'gemini-3.8-flash', AZURE_OPENAI_API_KEY: 'old-key', DB: db };
}
const req = () => new Request('https://app.test/api/ai', { method: 'POST', body: JSON.stringify({ prompt: 'Return JSON', model: 'untrusted' }) });

test('Gemini is selected even with an old Azure secret and uses server configuration', async t => {
  const env = environment(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++;
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    assert.equal(init.headers['x-goog-api-key'], 'test-secret');
    const body = JSON.parse(init.body);
    assert.equal(body.contents[0].parts[0].text, 'Return JSON');
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'internal' }, { text: '{"ok":true}' }] } }], usageMetadata: { totalTokenCount: 20 } });
  });
  const models = await worker.fetch(new Request('https://app.test/api/ai'), env);
  assert.equal((await models.json()).provider, 'gemini');
  assert.equal(calls, 0);
  const response = await worker.fetch(req(), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).choices[0].message.content, '{"ok":true}');
  assert.equal(calls, 1);
});

test('Gemini missing configuration fails closed', async t => {
  const env = environment(t);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected'); });
  const response = await worker.fetch(req(), { ...env, GEMINI_API_KEY: '' });
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).missingSettings, ['GEMINI_API_KEY']);
});

test('Gemini incomplete output is rejected', async t => {
  const env = environment(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{}' }] } }] }));
  assert.equal((await worker.fetch(req(), env)).status, 502);
});

test('Gemini rate limits trigger shared cooldown', async t => {
  const env = environment(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ error: { message: 'Quota exceeded' } }, { status: 429, headers: { 'retry-after': '90' } }); });
  const response = await worker.fetch(req(), env);
  assert.equal(response.status, 429);
  assert.equal((await response.json()).retryAfterSeconds, 90);
  assert.equal((await worker.fetch(req(), env)).status, 429);
  assert.equal(calls, 1);
});

test('stale Azure provider setting cannot override Gemini', async t => {
  const env = { ...environment(t), AI_PROVIDER: 'azure' };
  const response = await worker.fetch(new Request('https://app.test/api/ai'), env);
  const body = await response.json();
  assert.equal(body.provider, 'gemini');
  assert.equal(body.models[0].id, 'gemini-3.8-flash');
});

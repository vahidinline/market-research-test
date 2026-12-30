import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { json, sendResponse } from '../server/http-utils.mjs';
import { listProjects, loadProject, loadOwnerProjectRecord } from '../src/utils/projects.js';

const report = { snapshot: { evidence: 'شاهد فارسی '.repeat(300000) } };
test('reports are compressed for clients that accept gzip and stay identical', async t => {
  const responses = { '/report': () => json(report), '/plain': () => new Response('متن', { headers: { 'content-type': 'text/plain' } }), '/error': () => json({ error: 'x' }, 403), '/empty': () => new Response(null, { status: 204 }) };
  const server = http.createServer((req, res) => sendResponse(req, res, responses[req.url]()));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const get = (path, encoding) => new Promise((resolve, reject) => http.get({ port: server.address().port, host: '127.0.0.1', path, headers: { 'accept-encoding': encoding } }, res => {
    let size = 0; res.on('data', chunk => { size += chunk.length; }).on('end', () => resolve({ size, status: res.statusCode, encoding: res.headers['content-encoding'] })).on('error', reject);
  }).on('error', reject));
  const full = await get('/report', 'identity'), small = await get('/report', 'gzip, br');
  assert.equal(full.encoding, undefined); assert.equal(small.encoding, 'gzip'); assert.ok(small.size < full.size / 10);
  assert.equal((await get('/report', 'gzip;q=0')).encoding, undefined);
  assert.equal((await get('/plain', 'gzip')).encoding, undefined);
  assert.equal((await get('/error', 'gzip')).status, 403); assert.equal((await get('/empty', 'gzip')).status, 204);
  assert.deepEqual(await (await fetch(`http://127.0.0.1:${server.address().port}/report`)).json(), report);
});

test('a full report may take longer than the project list', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  const states = {};
  const watch = (name, promise) => promise.catch(error => { states[name] = error.code; });
  const all = [watch('list', listProjects()), watch('report', loadProject('a')), watch('owner', loadOwnerProjectRecord('a', 'b'))];
  t.mock.timers.tick(15000); await all[0];
  assert.deepEqual(states, { list: 'DEADLINE_EXCEEDED' });
  t.mock.timers.tick(75000); await Promise.all(all);
  assert.deepEqual(states, { list: 'DEADLINE_EXCEEDED', report: 'DEADLINE_EXCEEDED', owner: 'DEADLINE_EXCEEDED' });
});

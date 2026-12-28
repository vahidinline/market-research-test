import test from 'node:test';
import assert from 'node:assert/strict';
import { saveProject, loadProject, listProjects } from '../src/utils/projects.js';

function storage(t) {
  const original = globalThis.localStorage;
  const entries = new Map();
  globalThis.localStorage = { getItem: (key) => entries.get(key) || null, setItem: (key, value) => entries.set(key, value) };
  t.after(() => { if (original === undefined) delete globalThis.localStorage; else globalThis.localStorage = original; });
  return entries;
}

test('successful analysis requires a confirmed MongoDB save', async (t) => {
  storage(t);
  const draft = { id: 'project', _draft: { chunks: { completion: { 'brand-one': { score: 7 } } } } };
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  await assert.rejects(saveProject(draft, { name: 'Brand' }), /offline/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'project', snapshot: draft }));
  assert.equal((await loadProject('project'))._draft.chunks.completion['brand-one'].score, 7);
});

test('project archive uses the database response', async (t) => {
  storage(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ projects: [{ id: 'project', snapshot: { audienceTopics: ['completed'] } }] }));
  assert.equal((await listProjects())[0].snapshot.audienceTopics[0], 'completed');
});

test('storage failure is explicit', async (t) => {
  storage(t);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  await assert.rejects(saveProject({ id: 'project' }, { name: 'Brand' }), /offline/);
});

test('server save timeout does not report a successful checkpoint', async (t) => {
  storage(t);
  const originalTimer = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback) => originalTimer(callback, 10));
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  await assert.rejects(saveProject({ id: 'project', _draft: { stage: 'scoring' } }, { name: 'Brand' }), /مهلت/);
});

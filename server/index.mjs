import { startWorker } from './worker.mjs';
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { database, closeDatabase } from './store.mjs';
import { bootstrap } from './auth.mjs';
import { api } from './api.mjs';
if (!/^[a-f0-9]{64}$/i.test(process.env.APP_ENCRYPTION_KEY || '')) throw new Error('APP_ENCRYPTION_KEY must be 64 hex characters.');
const dev = process.argv.includes('--dev');
const db = await database();
await bootstrap(db);
const stopWorker = startWorker(db);
const vite = dev ? await (await import('vite')).createServer({ server: { middlewareMode: true }, appType: 'spa' }) : null;
const root = resolve('dist');
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon', '.woff2':'font/woff2' };
const maxBody = Math.max(1, Number(process.env.MAX_BODY_MIB) || 256) * 1024 * 1024;
const server = http.createServer(async (req, res) => {
  try {
    const proto = process.env.TRUST_PROXY === 'true' ? String(req.headers['x-forwarded-proto'] || 'http').split(',')[0] : 'http';
    const url = new URL(req.url, `${proto}://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBody) { res.writeHead(413); res.end(); return; }
        chunks.push(chunk);
      }
      let body = Buffer.concat(chunks);
      if (req.headers['x-project-encoding'] === 'gzip') body = gunzipSync(body, { maxOutputLength: maxBody });
      const headers = new Headers();
      for (const [k,v] of Object.entries(req.headers)) if (v != null && !['content-length','content-encoding'].includes(k)) headers.set(k, String(v));
      const request = new Request(url, { method: req.method, headers, ...(!['GET','HEAD'].includes(req.method) ? { body } : {}) });
      const response = await api(request, db);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body), res); else res.end();
      return;
    }
    if (vite) { vite.middlewares(req, res); return; }
    const pathname = decodeURIComponent(url.pathname);
    let path = resolve(root, '.' + pathname);
    if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
    try { if (!(await stat(path)).isFile()) path = resolve(root, 'index.html'); } catch { path = resolve(root, 'index.html'); }
    const content = await readFile(path);
    res.writeHead(200, { 'content-type': mime[extname(path)] || 'application/octet-stream',
      'cache-control': path.includes(sep + 'assets' + sep) ? 'public,max-age=31536000,immutable' : 'no-cache',
      'x-content-type-options': 'nosniff' });
    res.end(content);
  } catch { if (!res.headersSent) res.writeHead(500); res.end('Request failed'); }
});
const port = Number(process.env.PORT || 5173);
server.listen(port, '0.0.0.0', () => console.log(`Market Research listening on ${port}`));
for (const signal of ['SIGTERM','SIGINT']) process.on(signal, () => { stopWorker(); server.close(async () => { await vite?.close(); await closeDatabase(); process.exit(0); }); });

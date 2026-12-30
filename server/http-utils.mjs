import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
export const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });
export const fail = (status, message) => Object.assign(new Error(message), { status });
// Saved reports reach tens of megabytes as JSON, too slow for a normal connection without compression.
export async function sendResponse(req, res, response) {
  const headers = Object.fromEntries(response.headers);
  const compress = response.body && /^application\/json/.test(headers['content-type'] || '') && !headers['content-encoding']
    && /\bgzip\b(?!\s*;\s*q=0(?:\.0*)?(?:,|\s|$))/i.test(String(req.headers['accept-encoding'] || ''));
  if (compress) { delete headers['content-length']; headers['content-encoding'] = 'gzip'; headers.vary = 'accept-encoding'; }
  res.writeHead(response.status, headers);
  if (!response.body) { res.end(); return; }
  await pipeline([Readable.fromWeb(response.body), ...(compress ? [createGzip()] : []), res]);
}
export function privateAddress(address) {
  const a = address.toLowerCase();
  if (a.includes(':')) return a === '::' || a === '::1' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe') || a.startsWith('ff') || a.startsWith('::ffff:') || a.startsWith('2001:db8:');
  const [x,y] = a.split('.').map(Number);
  return x === 0 || x === 10 || x === 127 || x >= 224 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || (x === 198 && (y === 18 || y === 19));
}
export async function publicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw fail(400, 'Invalid URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || (url.port && !['80','443'].includes(url.port))) throw fail(400, 'Only public HTTP(S) URLs are allowed.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(x => privateAddress(x.address))) throw fail(400, 'Private destinations are blocked.');
  return { url, address: addresses[0] };
}
// Pin DNS resolution for the actual connection and revalidate every redirect.
export async function safeFetch(raw, redirects = 0) {
  if (redirects > 5) throw fail(400, 'Too many redirects');
  const { url, address } = await publicUrl(raw);
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, {
      headers: { 'user-agent': 'MarketResearchBot/2.0', 'accept-encoding': 'identity' },
      lookup: (_host, options, cb) => options.all ? cb(null, [address]) : cb(null, address.address, address.family),
      timeout: 15000,
    }, res => {
      if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) {
        res.resume(); safeFetch(new URL(res.headers.location, url).href, redirects + 1).then(resolve, reject); return;
      }
      const chunks = []; let size = 0;
      res.on('data', chunk => { size += chunk.length; if (size > 5 * 1024 * 1024) req.destroy(fail(413, 'Website response too large')); else chunks.push(chunk); });
      res.on('error', reject);
      res.on('end', () => {
        const response = new Response([204,304].includes(res.statusCode) ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers['content-type'] ? { 'content-type': res.headers['content-type'] } : {} });
        Object.defineProperty(response, 'url', { value: url.href });
        resolve(response);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Website timeout')));
    req.on('error', reject);
  });
}

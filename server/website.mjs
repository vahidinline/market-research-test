import { hash, putBlob, getBlob } from './store.mjs';
import { fail, safeFetch } from './http-utils.mjs';
import { seoAudit, discoverSeoFiles } from './seo.mjs';
import { auditSite } from './siteAudit.mjs';

const DAY = 86400000;
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', zwnj: '\u200c', '#39': "'" };
export const htmlText = html => html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&(amp|lt|gt|quot|nbsp|zwnj|#39);/gi, (_, name) => entities[name.toLowerCase()]).replace(/\s+/g, ' ').trim();
const useful = /about|service|course|class|coach|contact|price|pricing|book|appointment|shop|product|faq|blog|درباره|خدمات|دوره|تماس|قیمت|تعرفه|رزرو|محصول|مشاوره/i;

/** Same-site pages worth reading, most informative paths first. */
export function siteLinks(html, base, limit = 5) {
  const origin = new URL(base).origin, home = new URL(base).pathname.replace(/\/$/, ''), links = new Map();
  for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const url = new URL(match[1].replaceAll('&amp;', '&'), base);
      if (url.origin !== origin || url.search || url.pathname.replace(/\/$/, '') === home || /\.(?:jpe?g|png|gif|webp|svg|pdf|zip|mp[34]|css|js|xml)$/i.test(url.pathname) || /\/(?:wp-|feed|login|cart|checkout|(?:my-)?account|tag\/|author\/)/i.test(url.pathname)) continue;
      let path = url.pathname; try { path = decodeURIComponent(path); } catch { /* keep encoded */ }
      links.set(url.origin + url.pathname, useful.test(path) || useful.test(match[2]) ? 0 : 1);
    } catch { /* malformed link */ }
  }
  return [...links].sort((a, b) => a[1] - b[1]).slice(0, limit).map(([url]) => url);
}
const page = (url, html) => ({ url, title: htmlText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''), text: htmlText(html).slice(0, 6000) });
const result = (url, pages, extra) => ({ url, title: pages[0].title, pages, pagesCrawled: pages.length,
  text: pages.map(item => item.text).join('\n').slice(0, 48000), evidence: pages.map(item => ({ url: item.url, title: item.title, excerpt: item.text.slice(0, 420) })), ...extra });

export async function readSite(url, fetcher = safeFetch) {
  try {
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const html = await response.text(), home = page(response.url || url, html);
    const rest = await Promise.all(siteLinks(html, home.url).map(link => fetcher(link).then(async item => item.ok ? page(link, await item.text()) : null).catch(() => null)));
    const pages = [home, ...rest].filter(item => item?.text.length > 80);
    if (!pages.length) throw new Error('empty page');
    return result(home.url, pages, { crawlStatus: 'direct_fetch' });
  } catch (error) {
    return readArchive(url, error.message, fetcher);
  }
}
async function readArchive(url, siteError, fetcher) {
  try {
    const lookup = await fetcher('https://archive.org/wayback/available?url=' + encodeURIComponent(url));
    const snapshot = (await lookup.json())?.archived_snapshots?.closest;
    // Old copies describe a different business; two years is the limit.
    const at = /^\d{14}$/.test(snapshot?.timestamp || '') ? snapshot.timestamp : '';
    const archivedAt = at && new Date(`${at.slice(0, 4)}-${at.slice(4, 6)}-${at.slice(6, 8)}T00:00:00Z`);
    if (!snapshot?.available || snapshot.status !== '200' || !archivedAt || Date.now() - archivedAt > 730 * DAY) return null;
    const read = async original => { const response = await fetcher(`https://web.archive.org/web/${at}id_/${original}`); return response.ok ? response.text() : ''; };
    const html = await read(url), home = page(url, html);
    if (home.text.length <= 80) return null;
    const rest = await Promise.all(siteLinks(html, url, 3).map(link => read(link).then(body => page(link, body)).catch(() => null)));
    return result(url, [home, ...rest.filter(item => item?.text.length > 80)], { crawlStatus: 'web_archive', archivedAt: archivedAt.toISOString(), siteError, seo: null });
  } catch { return null; }
}

export async function inspect(body, db) {
  const raw = String(body.url || '').trim();
  let url;
  try { url = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw).href; } catch { throw fail(400, 'Invalid URL'); }
  const cacheKey = (body.audit ? 'website-seo-v3:' : body.deep ? 'website-pages:' : 'website:') + hash(url);
  const cache = db.collection('website_cache');
  const hit = await cache.findOne({ _id: cacheKey, expiresAt: { $gt: new Date() } });
  if (hit && !body.refresh) return getBlob(db, hit.blob);
  const save = async value => {
    const blob = await putBlob(db, value);
    await cache.replaceOne({ _id: cacheKey }, { _id: cacheKey, blob, expiresAt: new Date(Date.now() + DAY) }, { upsert: true });
    return value;
  };
  if (body.audit) {
    const audit = await auditSite(url);
    // A failed speed test must be tried again next time.
    return audit.status === 'audited' && audit.pagespeed.status !== 'failed' ? save(audit) : audit;
  }
  if (body.deep) {
    const site = await readSite(url);
    if (!site) throw fail(404, 'Website pages are not available.');
    return save(site);
  }
  const response = await safeFetch(url);
  const html = await response.text();
  const target = new URL(response.url || url);
  const discovery = await discoverSeoFiles(target, link => safeFetch(link));
  const seo = seoAudit(html, target, response, discovery);
  const value = { url: target.href, status: response.status, title: seo.checks.title, rawHtml: html, text: htmlText(html),
    hasBooking: /رزرو|booking|appointment/i.test(html), hasContact: /contact|تماس/i.test(html),
    hasBlog: /blog|بلاگ/i.test(html), mobileMeta: seo.checks.viewport, seo };
  return response.ok ? save(value) : value;
}

import { reportFetch } from './reportFetch.js';
import { runWebsiteCrawler } from './apify.js';

const cleanText = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const pageText = (item) => cleanText(item?.text || item?.markdown || item?.content || item?.body || '');
const pageTitle = (item) => cleanText(item?.title || item?.metadata?.title || item?.pageTitle || '');
const pageUrl = (item) => cleanText(item?.url || item?.loadedUrl || item?.metadata?.url || '');

function normalizeCrawl(items = []) {
  const seen = new Set();
  const pages = items.map((item) => ({ url: pageUrl(item), title: pageTitle(item), text: pageText(item) }))
    .filter((page) => page.url && page.text)
    .filter((page) => {
      if (seen.has(page.url)) return false;
      seen.add(page.url);
      return true;
    })
    .slice(0, 12)
    .map((page) => ({ ...page, text: page.text.slice(0, 6000) }));
  return {
    rawItems: items,
    pages,
    pagesCrawled: pages.length,
    text: pages.map((page) => `URL: ${page.url}\nTITLE: ${page.title}\n${page.text}`).join('\n\n').slice(0, 48000),
    evidence: pages.map((page) => ({ url: page.url, title: page.title, excerpt: page.text.slice(0, 420) })),
  };
}

// Only accept a profile link as the brand's site when the domain carries the
// handle; link hubs, shops and guest appearances belong to someone else.
export function websiteFromProfile(profile, handle = '') {
  const name = String(handle).toLowerCase().replace(/[^a-z0-9]/g, '');
  const links = [profile?.externalUrl, ...(profile?.externalUrls || []).map((item) => item?.url || item)].filter((item) => typeof item === 'string');
  for (const link of links) {
    try {
      const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);
      const label = url.hostname.toLowerCase().replace(/^www\./, '').split('.').slice(0, -1).join('').replace(/[^a-z0-9]/g, '');
      if (label.length >= 5 && (name.includes(label) || (name.length >= 5 && label.includes(name)))) return url.origin + '/';
    } catch { /* not a URL */ }
  }
  return '';
}

const websiteRequest = (body) => reportFetch('/api/website', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then((response) => response.ok ? response.json() : null).catch(() => null);

/** The server reads the pages itself, or the Web Archive copy if the site is down. */
async function readDirectly(url, options) {
  const direct = await websiteRequest({ url, deep: true, refresh: Boolean(options.refresh) });
  return direct?.pages?.length ? direct : null;
}

const collected = result => Boolean(result && result.crawlStatus !== 'site_error' && (result.text || result.pages?.length || !(result.status >= 400)));
export const SITE_ATTEMPTS = 2;

/**
 * Read a site, trying a failing one a second time. The second try only makes
 * direct requests, so it never pays for the browser crawler again. A site that
 * fails both times is recorded, because a visitor finds it broken too.
 */
export async function inspectWebsite(value, options = {}) {
  const url = String(value || '').trim();
  if (!url) return null;
  const first = await inspectOnce(url, options);
  if (collected(first)) return first;
  await new Promise(resolve => setTimeout(resolve, options.retryDelayMs ?? 3000));
  const fresh = { ...options, refresh: true };
  const direct = await readDirectly(url, fresh);
  if (direct) return direct;
  const audit = await websiteRequest({ url, refresh: true });
  if (audit && !(audit.status >= 400)) return { ...audit, crawlStatus: 'single_page' };
  return { ...(first || {}), url: first?.url || url, status: audit?.status ?? first?.status ?? null, text: '', seo: null, crawlStatus: 'site_error', attempts: SITE_ATTEMPTS, checkedAt: new Date().toISOString() };
}

/** Zero-score decision for a site that failed every attempt; undefined otherwise. */
export function failedSiteReview(business = {}) {
  const website = String(business.website || '').trim(), data = business.websiteData;
  if (!website || data?.crawlStatus !== 'site_error' || !(data.attempts >= SITE_ATTEMPTS)) return undefined;
  return { name: business.name, instagramHandle: business.instagramHandle, status: 'inactive', website, scorePolicy: 'zero', reviewedAt: data.checkedAt, sources: [website],
    note: `سایت در ${data.attempts === 2 ? 'دو' : data.attempts} بار تلاش باز نشد${data.status ? ` (کد ${data.status})` : ''}؛ نمره صفر.` };
}

/** Zero-score decision for a brand that has no working site to compare. */
export function unavailableSiteReview(business = {}) {
  if (String(business.website || '').trim()) return failedSiteReview(business);
  const handle = String(business.instagramHandle || '').trim().replace(/^@/, '');
  return { name: business.name, instagramHandle: business.instagramHandle, status: 'not_found', scorePolicy: 'zero', reviewedAt: new Date().toISOString(),
    sources: [handle ? `https://www.instagram.com/${handle}/` : 'فهرست برندهای پروژه'], note: 'وب‌سایتی برای این برند ثبت نشده است؛ نمره صفر.' };
}

async function inspectOnce(url, options) {
  try {
    const response = await websiteRequest({ url, refresh: Boolean(options.refresh) });
    // Text and SEO checks of an error page say nothing about the business.
    const failed = response?.status >= 400;
    const staticAudit = failed ? { url: response.url, status: response.status, text: '', seo: null } : response;
    // A 401/403/429 often blocks simple clients only, so the browser crawler
    // still gets its turn; a missing or broken site is not worth a paid run.
    if (failed && ![401, 403, 429].includes(response.status)) return (await readDirectly(url, options)) || { ...staticAudit, crawlStatus: 'site_error' };
    const crawlItems = await runWebsiteCrawler({
      startUrls: [{ url: /^https?:/i.test(url) ? url : `https://${url}` }],
      crawlerType: 'playwright:chrome',
      maxCrawlDepth: 2,
      maxCrawlPages: 12,
      saveMarkdown: true,
      saveHtml: false,
      saveScreenshots: false,
    }, options);
    const crawl = normalizeCrawl(crawlItems);
    if (!crawl.pagesCrawled) {
      const direct = await readDirectly(url, options);
      if (direct) return { ...(staticAudit || {}), ...direct, ...(direct.crawlStatus === 'web_archive' ? { seo: null } : {}) };
      return staticAudit ? { ...staticAudit, crawlStatus: failed ? 'site_error' : 'single_page' } : null;
    }
    return { ...(staticAudit || { url }), ...crawl, crawlStatus: 'collected' };
  } catch (error) {
    // The basic HTML audit remains useful when the optional crawler is unavailable.
    const audit = await websiteRequest({ url });
    const direct = await readDirectly(url, options);
    if (direct) return { ...(direct.crawlStatus === 'web_archive' ? {} : audit || {}), ...direct, crawlError: error.message };
    return audit && !(audit.status >= 400) ? { ...audit, crawlStatus: 'unavailable', crawlError: error.message } : null;
  }
}

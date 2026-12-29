import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSite, parseRobots, readPage, readPageSpeed } from '../server/siteAudit.mjs';
import { collectSeoAudit, collectSearchVisibility, failedChecks, keywordGap, readRankings, seoDigest, siteTopics } from '../src/utils/seoAudit.js';
import { installReportTransport } from '../src/utils/reportFetch.js';

const words = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
const html = ({ title = 'A useful page title here', extra = '', head = '', body = words } = {}) => `<html lang="fa"><head><title>${title}</title><meta content='A > B' name="description"><meta name="viewport" content="width=device-width">${head}</head><body><h1>H</h1>${body}${extra}</body></html>`;
const respond = (body, { status = 200, url = '' } = {}) => { const response = new Response(body, { status }); Object.defineProperty(response, 'url', { value: url }); return response; };
const site = routes => { const asked = []; return { asked, fetcher: async url => { asked.push(url); const target = url.replace(/^http:/, 'https:'); return routes[target] === undefined ? respond('no', { status: 404, url: target }) : typeof routes[target] === 'number' ? respond('x', { status: routes[target], url: target }) : respond(routes[target], { url: target }); } }; };
const speed = async () => ({ status: 'not_configured' });
const check = (audit, id) => audit.checks.find(item => item.id === id);

test('site audit finds broken links, duplicate titles and respects robots.txt', async () => {
  const { asked, fetcher } = site({
    'https://a.com/': html({ title: 'Life coaching in Houston', extra: '<a href="/one">1</a><a href="/one/">1</a><a href="/two">2</a><a href="/gone">x</a><a href="/closed">c</a><a href="/secret/x">s</a><a href="https://b.com/">b</a>' }),
    'https://a.com/one': html(), 'https://a.com/two': html({ head: '<meta name="robots" content="NOINDEX">', body: 'short' }), 'https://a.com/closed': 403,
    'https://a.com/robots.txt': 'User-agent: *\nDisallow: /secret\nSitemap: https://a.com/map.xml',
    'https://a.com/map.xml': '<urlset><url><loc>https://a.com/three</loc></url></urlset>', 'https://a.com/three': html(),
  });
  const audit = await auditSite('https://a.com/', fetcher, speed);
  assert.equal(audit.status, 'audited');
  assert.equal(audit.pagesRead, 4);
  assert.deepEqual(audit.brokenLinks.map(item => [item.url, item.status]), [['https://a.com/gone', 404]]);
  assert.ok(!asked.some(url => url.includes('/secret') || url.includes('b.com')));
  assert.equal(check(audit, 'title_unique').affectedCount, 2);
  // A noindex page is left out of content checks, so its short text is no fault.
  assert.equal(check(audit, 'content_length').passed, 1);
  assert.deepEqual([check(audit, 'https_redirect').passed, check(audit, 'robots').passed, audit.sitemapUrls], [1, 1, 1]);
  assert.equal(failedChecks(audit)[0].weight * (1 - failedChecks(audit)[0].passed) >= failedChecks(audit)[1].weight * (1 - failedChecks(audit)[1].passed), true);
});

test('blocked and broken sites get a reason, never a score', async () => {
  const blocked = await auditSite('https://a.com/', async () => respond('no', { status: 403 }), speed);
  const down = await auditSite('https://a.com/', async () => respond('no', { status: 500 }), speed);
  assert.deepEqual([blocked.status, down.status, down.scores], ['blocked', 'unreachable', undefined]);
});

test('missing sitemap and script-rendered text stay unknown instead of failing', async () => {
  const { fetcher } = site({ 'https://a.com/': '<html><head><title>App</title></head><body><div id="root"></div><script></script><script></script><script></script></body></html>' });
  const audit = await auditSite('https://a.com/', fetcher, speed);
  assert.deepEqual([audit.scriptRendered, check(audit, 'content_length').passed, check(audit, 'sitemap').passed, check(audit, 'broken_links').passed], [true, null, null, null]);
});

test('page reader handles attribute order, entities and structured data', () => {
  const page = readPage('https://a.com/x', { status: 200 }, `<html lang=en><head><title>A &#8230; B</title><meta content="d" name="description"><link href="/y" rel="canonical"><script type="application/ld+json">{"@type":"FAQPage"}</script></head><body><!-- <h1>no</h1> --><h1>One</h1><img src=a><img src=b alt=""></body></html>`);
  assert.deepEqual([page.title, page.description, page.canonicalElsewhere, page.schema, page.h1Count, page.imagesWithoutAlt, page.lang], ['A … B', 'd', true, ['FAQPage'], 1, 1, 'en']);
  const robots = parseRobots('User-agent: Other\nDisallow: /\nUser-agent: *\nDisallow: /a\nAllow: /a/b');
  assert.deepEqual([robots.allows('/'), robots.allows('/a/x'), robots.allows('/a/b')], [true, false, true]);
});

test('keyword gap lists rival topics that the target does not cover', () => {
  const page = (title, h1 = '') => ({ title, h1: [h1], h2: [], description: '' });
  const rival = { url: 'https://solmaz.com/', pages: [page('جلسه کوچینگ مهاجرت | Solmaz', 'ACT therapy'), page('دوره جلسه کوچینگ مهاجرت | Solmaz', 'ACT therapy')] };
  assert.ok(siteTopics(rival, 'Solmaz').some(item => item.phrase === 'جلسه کوچینگ مهاجرت'));
  const gap = keywordGap([{ name: 'T', audit: { pages: [page('ACT therapy')] } }, { name: 'Solmaz', audit: rival }]);
  assert.deepEqual(gap.map(item => item.phrase), ['جلسه کوچینگ مهاجرت']);
});

const serp = [{ searchQuery: { term: 'persian coach' }, organicResults: [{ position: 1, url: 'https://other.com/a', title: 'Other' }, { position: 2, url: 'https://www.t.com/x', title: 'T' }, { position: 3, url: 'https://www.instagram.com/rival/?hl=en', title: 'R' }, { position: 4, url: 'https://not-t.com/', title: 'N' }] }];
test('rankings match the site or profile and never a similar domain', () => {
  const result = readRankings(serp, [{ name: 'T', website: 't.com' }, { name: 'R', instagramHandle: '@Rival' }, { name: 'None' }]);
  assert.deepEqual(result.terms[0].positions.map(item => item.position), [2, 3, null]);
  assert.deepEqual(result.otherSites.map(item => item.host), ['other.com', 'not-t.com']);
});

test('search runs in the market country and is skipped without a single country', async t => {
  let input;
  installReportTransport(async (path, options) => { const body = JSON.parse(options.body); if (path === '/api/apify') { input = body; return Response.json({ items: serp }); } return Response.json({ status: 'audited', scores: { overall: 50 }, checks: [], pages: [], brokenLinks: [] }); });
  t.after(() => installReportTransport((...args) => fetch(...args)));
  const analyze = async () => ({ queries: ['persian coach', 'persian coach', 'کوچ ایرانی'] });
  const seo = await collectSeoAudit({ target: { name: 'T', location: 'آمریکا', audienceLanguage: 'fa' }, competitors: [{ name: 'R', website: 't.com' }], analyze });
  assert.equal(input.actorId, 'apify~google-search-scraper');
  assert.deepEqual([input.input.queries, input.input.countryCode, input.input.languageCode], ['persian coach\nکوچ ایرانی', 'us', 'fa']);
  assert.deepEqual([seo.sites[0].audit.status, seo.sites[1].audit.status, seo.visibility.status], ['no_website', 'audited', 'measured']);
  assert.match(JSON.stringify(seoDigest(seo)), /R: 2/);
  assert.equal((await collectSearchVisibility({ target: { location: 'سراسر دنیا' }, businesses: [], analyze })).status, 'skipped');
  assert.equal((await collectSearchVisibility({ target: { location: 'آمریکا' }, businesses: [], analyze: async () => { throw new Error('AI down'); } })).reason, 'رتبه گوگل سنجیده نشد: AI down');
});

test('PageSpeed keeps lab and real-user numbers apart and turns findings into fixes', async () => {
  const data = { loadingExperience: { origin_fallback: true, metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 3100 }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 12 } } },
    lighthouseResult: { categories: { performance: { score: 0.45 } }, audits: { a: { id: 'largest-contentful-paint', numericValue: 5000 }, b: { id: 'unused-javascript', score: 0.5, details: { overallSavingsBytes: 300000 } }, c: { id: 'unused-css-rules', score: 1, details: { overallSavingsBytes: 9 } } } } };
  data.lighthouseResult.audits['largest-contentful-paint'] = data.lighthouseResult.audits.a;
  const speed = readPageSpeed(data);
  assert.deepEqual([speed.performance, speed.lcpMs, speed.field.scope, speed.field.lcpMs, speed.field.cls, speed.fixes.length], [45, 5000, 'site', 3100, 0.12, 1]);
  assert.equal(readPageSpeed({ lighthouseResult: { runtimeError: { code: 'NO_FCP' }, categories: { performance: { score: 0 } } } }).status, 'failed');
  const { fetcher } = site({ 'https://a.com/': html() });
  assert.equal(check(await auditSite('https://a.com/', fetcher, async () => speed), 'mobile_speed').passed, 0.5);
  assert.equal(check(await auditSite('https://a.com/', fetcher, async () => ({ status: 'failed' })), 'mobile_speed').passed, null);
});

test('an empty Apify account is explained in plain Persian', async t => {
  installReportTransport(async () => Response.json({ error: 'Your remaining usage of $0.13 this billing cycle is not enough.' }, { status: 502 }));
  t.after(() => installReportTransport((...args) => fetch(...args)));
  const result = await collectSearchVisibility({ target: { location: 'آمریکا' }, businesses: [], analyze: async () => ({ queries: ['x'] }) });
  assert.match(result.reason, /^اعتبار حساب Apify/);
});

test('listing sites and video results are told apart from possible rivals', () => {
  const result = readRankings([{ searchQuery: { term: 'x' }, organicResults: ['https://www.psychologytoday.com/us/therapists/ca?category=farsi', 'https://m.yelp.com/search', 'https://iranianpsychologists.com/en/lists/a/', 'https://coach.com/', 'https://www.youtube.com/watch?v=1', 'https://www.aparat.com/v/1'].map((url, i) => ({ position: i + 1, url, title: 't' })) }], [{ name: 'T' }]);
  assert.deepEqual(result.otherSites.map(item => item.kind), ['directory', 'directory', 'directory', 'site']);
  assert.equal(result.terms[0].videoResults, 2);
});

test('a malformed AI reply gets one retry with a different prompt', async t => {
  installReportTransport(async () => Response.json({ items: serp }));
  t.after(() => installReportTransport((...args) => fetch(...args)));
  const prompts = [];
  const analyze = async prompt => { prompts.push(prompt); if (prompts.length === 1) throw Object.assign(new Error('bad'), { rawContent: '{' }); return { queries: ['persian coach'] }; };
  assert.equal((await collectSearchVisibility({ target: { location: 'آمریکا' }, businesses: [], analyze })).status, 'measured');
  assert.equal(new Set(prompts).size, 2);
});

test('a site that answers only its home page is described but not scored', async () => {
  const audit = await auditSite('https://a.com/', async url => { if (new URL(url).pathname !== '/') throw new Error('timeout'); return respond(html({ extra: '<a href="/one">1</a><a href="/cdn-cgi/l/email-protection">m</a>' }), { url: 'https://a.com/' }); }, speed);
  assert.deepEqual([audit.limited, audit.scores.overall, audit.pagesRead, audit.brokenLinks.length], [true, null, 1, 0]);
});

test('brand names and sign-up wording are not content topics', () => {
  const page = title => ({ title, h1: [], h2: [] });
  assert.deepEqual(siteTopics({ url: 'https://sudiburnett.com/', pages: [page('ثبت نام دوره - Sudi Burnett'), page('ثبت نام - Sudi Burnett')] }, 'سودی برنت'), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeInstagramPosts } from '../src/utils/apify.js';
import { businessEvidence, pageBodies } from '../src/utils/researchEvidence.js';
import { configureEngagementScoring, measuredEngagementScore } from '../src/utils/engagementScoring.js';
import { countriesIn, isWithinGeographicScope, marketCountry, marketRules } from '../src/utils/marketScope.js';
import { marketContext, marketEvidence } from '../src/utils/marketReferences.js';
import { websiteFromProfile, inspectWebsite } from '../src/utils/website.js';
import { installReportTransport } from '../src/utils/reportFetch.js';
import { stripCitations } from '../src/utils/plainLanguage.js';
import { wellFormed } from '../src/utils/wellFormed.js';
import { discoverAudienceTopics, engagingPosts } from '../src/utils/audienceTopics.js';
import { recommendationPrompt, sampleLimitations, weakestCriteria } from '../src/utils/ai.js';
import { enforceReportIntegrity } from '../src/utils/reportIntegrity.js';
import { createInteroperableReportExport } from '../src/utils/projects.js';
import { discoverIndustry } from '../src/utils/industry.js';
import { readSite, siteLinks } from '../server/website.mjs';

test('market scope: places abroad exclude Iranian businesses and never the other way round', () => {
  const us = { location: 'آمریکا', audienceLanguage: 'fa' };
  assert.equal(marketCountry(us), 'us');
  assert.equal(marketCountry({ location: 'ایرانیان مقیم امریکا' }), 'us');
  assert.equal(marketCountry({ location: 'سراسر دنیا' }), '');
  assert.equal(marketCountry({ location: 'آمریکا و کانادا' }), '');
  assert.deepEqual(countriesIn('محتوای ادبی'), []);
  assert.equal(isWithinGeographicScope({ location: 'تهران، خیابان ولیعصر' }, us), false);
  assert.equal(isWithinGeographicScope({ location: '1200 Main St, Houston, TX 77002' }, us), true);
  assert.equal(isWithinGeographicScope({ location: '', website: 'https://shop.ir' }, us), false);
  assert.equal(isWithinGeographicScope({ location: '', website: 'https://coach.com' }, us), true);
  assert.equal(isWithinGeographicScope({ location: 'Toronto, ON' }, { location: 'ایران' }), false);
  assert.equal(isWithinGeographicScope({ location: 'Tehran' }, {}), true);
  assert.match(marketRules(us), /این بازار ایران نیست/);
  for (const location of ['ایران، تهران', 'خاورمیانه', '']) assert.doesNotMatch(marketRules({ location }), /این بازار ایران نیست/);
});

test('market figures appear only for a matching market and always carry a source', () => {
  const context = marketContext({ location: 'آمریکا', audienceLanguage: 'fa', industry: 'کوچینگ' });
  assert.equal(context.facts[0].value, 570013);
  assert.ok(context.facts.some(item => item.value === 297));
  assert.ok(marketEvidence(context).every(item => item.url.startsWith('https://') && item.excerpt));
  assert.equal(marketContext({ location: 'آمریکا', audienceLanguage: 'fa', industry: 'کفش' }).facts.some(item => item.value === 297), false);
  assert.deepEqual(marketContext({ location: 'ایران', audienceLanguage: 'fa', industry: 'کوچینگ' }).facts, []);
});

test('hidden likes, viral posts and Sidecar posts do not distort the Instagram summary', () => {
  const posts = [{ likesCount: -1, commentsCount: 2, type: 'Sidecar' }, { likesCount: 10, commentsCount: 2, type: 'Image' }, { likesCount: 20, commentsCount: 4, type: 'Video' }, { likesCount: 9000, commentsCount: 2, type: 'Video' }];
  const summary = summarizeInstagramPosts(posts, 1000);
  assert.deepEqual([summary.medianLikes, summary.medianComments, summary.engagementRate, summary.hiddenLikePosts], [20, 2, 2.2, 1]);
  assert.deepEqual(summary.mediaCounts, { photos: 1, videos: 2, carousels: 1 });
  assert.equal(summarizeInstagramPosts([{ likesCount: -1, commentsCount: 5 }], 1000).engagementRate, null);
});

test('engagement is scored by the published thresholds, not by the model', () => {
  const criterion = { id: 'engagement_performance', scoring: {} };
  const score = (likes) => {
    const instagramPosts = [{ likesCount: likes, commentsCount: 0, caption: 'x' }];
    return measuredEngagementScore(criterion, businessEvidence({ instagramHandle: 'a', instagramData: { biography: 'b', followersCount: 1000 }, instagramPosts, instagramSummary: summarizeInstagramPosts(instagramPosts, 1000) }));
  };
  assert.deepEqual([0, 4, 5, 14, 15].map(value => score(value).rawScore), [0, 1, 2, 2, 3]);
  assert.deepEqual(score(15).evidenceIds, ['e1']);
  assert.equal(score(-1).rawScore, null);
  assert.equal(measuredEngagementScore({ id: 'other' }, []), undefined);
  assert.equal(configureEngagementScoring({ dependentVariables: [{ independentVariables: [criterion] }] }).engagementScoringVersion, 1);
});

test('a profile link is used as the website only when the domain matches the handle', () => {
  assert.equal(websiteFromProfile({ externalUrl: 'https://zarnooshe.com/shop?x=1' }, 'arezoozarnoosheh'), 'https://zarnooshe.com/');
  for (const externalUrl of ['https://www.filimo.com/m/v52lz', 'https://linktr.ee/arezoozarnoosheh', null]) assert.equal(websiteFromProfile({ externalUrl }, 'arezoozarnoosheh'), '');
});

const html = (body, title = 'Site') => new Response(`<title>${title}</title><body>${body}</body>`, { headers: { 'content-type': 'text/html' } });
const long = 'Persian speaking life coach in Houston with published prices. '.repeat(3);
test('site reader follows useful pages and falls back to a recent archive copy', async () => {
  assert.deepEqual(siteLinks('<a href="/zzz">z</a><a href="/services">s</a><a href="https://other.com/about">o</a><a href="/a.pdf">p</a>', 'https://a.com/'), ['https://a.com/services', 'https://a.com/zzz']);
  const live = await readSite('https://a.com/', async url => url.endsWith('/services') ? html(long, 'Services') : html(`${long}<a href="/services">Services</a>`));
  assert.deepEqual([live.crawlStatus, live.pagesCrawled], ['direct_fetch', 2]);
  const stamp = new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10).replaceAll('-', '') + '000000';
  const archive = timestamp => async url => url.startsWith('https://archive.org/') ? Response.json({ archived_snapshots: { closest: { available: true, status: '200', timestamp } } })
    : url.startsWith('https://web.archive.org/') ? html(long) : new Response('broken', { status: 500 });
  const old = await readSite('https://a.com/', archive(stamp));
  assert.deepEqual([old.crawlStatus, old.siteError, old.seo], ['web_archive', 'HTTP 500', null]);
  assert.equal(await readSite('https://a.com/', archive('20150101000000')), null);
});

test('website address is trimmed and an error page never becomes evidence', async t => {
  const bodies = [];
  installReportTransport(async (_path, options) => { const body = JSON.parse(options.body); bodies.push(body); return body.deep ? new Response('{}', { status: 404 }) : Response.json({ url: body.url, status: 500, text: 'Internal error', seo: { overall: 20 } }); });
  t.after(() => installReportTransport((...args) => fetch(...args)));
  const site = await inspectWebsite(' https://a.com ');
  assert.equal(bodies[0].url, 'https://a.com');
  assert.deepEqual([site.crawlStatus, site.text, site.seo], ['site_error', '', null]);
});

test('an unaudited site stays unaudited after reloads instead of showing null/100', () => {
  const profiles = { target: { name: 'T', website: 'https://t.com', websiteData: { text: 'archived', pages: [{ url: 'https://t.com', text: 'archived' }], crawlStatus: 'web_archive', archivedAt: '2026-08-01T00:00:00Z', seo: null } }, competitors: [] };
  const first = enforceReportIntegrity({ researchMethodology: {}, targetAnalysis: { name: 'T' } }, profiles);
  const web = enforceReportIntegrity(first, profiles).targetAnalysis.websiteAnalytics;
  assert.deepEqual([web.seoStatus, web.seoScore, web.onlineBooking, web.collection.status], ['ممیزی نشده', null, null, 'web_archive']);
});

test('cut emoji never leaves half a character', () => {
  assert.equal(wellFormed('سلام🌏'.slice(0, 5)), 'سلام');
  assert.deepEqual(wellFormed({ a: ['ok🌏', '\udf0f'] }), { a: ['ok🌏', ''] });
});

test('topics use the most engaging posts, measured numbers and evidence-first ranking', async () => {
  const instagramPosts = [100, 100, 300].map((likesCount, index) => ({ likesCount, commentsCount: 4, caption: `Post ${index}`, url: `https://www.instagram.com/p/${index}/` }));
  const items = engagingPosts([{ name: 'Brand', instagramPosts }], 2);
  assert.deepEqual([items[0].url, items[0].relativeLikes, items.length], ['https://www.instagram.com/p/2/', 3, 2]);
  const topics = await discoverAudienceTopics({ target: { location: 'آمریکا' }, report: {}, schema: '{}', platformData: { instagram: { items } }, execute: async (label) => {
    if (label.startsWith('بررسی')) return { signals: [] };
    const [, a, b] = label.match(/(\d+) تا (\d+)/).map(Number);
    return { topics: Array.from({ length: b - a + 1 }, (_, i) => ({ topic: `T${a + i}`, platformSignals: a + i === 50 ? [{ sourceUrl: items[0].url, evidence: '999999 likes' }] : [] })) };
  } });
  assert.deepEqual([topics[0].topic, topics[0].rank, topics[0].platformSignals[0].signalType, topics.length], ['T50', 1, 'engagement', 50]);
  assert.match(topics[0].platformSignals[0].evidence, /۳ برابر میانه/);
});

test('limitations name the missing data and gaps compare only scored rivals', () => {
  const text = sampleLimitations([{ name: 'A', instagramHandle: 'a', instagramData: { error: 'Restricted profile', restrictionReason: 'You must be 18 years old or over' }, instagramPosts: [], website: '' }]);
  assert.match(text, /A دریافت نشد \(محدودیت سنی/); assert.match(text, /وب‌سایتی ثبت یا پیدا نشد: A/);
  const model = { factors: [{ id: 'f', dependentVariables: [{ id: 'd', independentVariables: [{ id: 'c', label: 'C' }] }] }] };
  const row = (name, normalizedScore) => ({ name, factorScores: { f: { dependentScores: { d: { independentScores: { c: { normalizedScore } } } } } } });
  assert.deepEqual(weakestCriteria(model, [row('T', .2), row('X', .6), row('Y', null)]), [{ criterion: 'C', target: 0.2, rivalAverage: 0.6, best: 'X' }]);
  assert.deepEqual(weakestCriteria(model, [row('T', null), row('X', .6)]), []);
});

test('JSON export keeps the target, cited evidence and market data', () => {
  const evidence = [{ id: 'b1:e1', url: 'https://t.com' }];
  const { report } = createInteroperableReportExport({ targetAnalysis: { name: 'T' }, researchEvidence: evidence, marketContext: { facts: [] }, researchMethodology: { marketScope: 'x' } }, { industryIntelligence: { intro: 'i', rawCache: { maps: [1] } } });
  assert.equal(report.targetAnalysis.name, 'T');
  assert.deepEqual(report.sources, evidence);
  assert.deepEqual(report.market.context, { facts: [] });
  assert.equal(report.market.industryIntelligence.overview, 'i');
  assert.equal(JSON.stringify(report).includes('rawCache'), false);
});

test('evidence codes are removed from prose without touching ordinary brackets', () => {
  assert.deepEqual(stripCitations({ a: ['مدرک اعلام‌شده (e1، e14)', 'رزرو [b2:e3, e5]', 'آرت (هنر) (ICF)'] }), { a: ['مدرک اعلام‌شده', 'رزرو', 'آرت (هنر) (ICF)'] });
});

test('website excerpts skip the shared menu and footer but keep the first page contact details', () => {
  const menu = 'Home About Services Contact', footer = 'Tehran Street 12 phone';
  const bodies = pageBodies(['Welcome page', 'About me text', 'Service list text'].map(text => ({ text: `${menu} ${text} ${footer}` })));
  assert.match(bodies[0], /Welcome page/);
  assert.deepEqual(bodies.slice(1), ['About me', 'Service list']);
  const long = pageBodies([{ text: `${menu} ${'word '.repeat(300)}${footer}` }, { text: `${menu} About ${footer}` }]);
  assert.match(long[0], /Tehran Street 12 phone$/);
  assert.deepEqual(pageBodies([{ text: 'only page' }]), ['only page']);
});

test('discovery abroad searches with local city and account-name terms', async t => {
  const inputs = {};
  const saves = [];
  const handler = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : {};
    if (path.startsWith('/api/research-cache')) { if (options.method === 'POST') { saves.push(body); return Response.json({ ok: true }); } return new Response('{}', { status: 404 }); }
    if (path === '/api/ai') { const text = JSON.stringify({ queries: ['Persian life coach Houston'], instagramQueries: ['لایف کوچ ایرانی', 'Persian life coach'] }); return Response.json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }); }
    if (path === '/api/apify') { inputs[body.actorId] = body.input; return Response.json({ items: body.actorId.includes('google-maps') ? Array.from({ length: 12 }, (_, i) => ({ title: `Coach ${i}`, address: 'Houston, TX, United States', countryCode: 'US' })) : [] }); }
    return Response.json({});
  };
  installReportTransport(handler);
  t.after(() => installReportTransport((...args) => fetch(...args)));
  await discoverIndustry({ target: { name: 'T', industry: 'کوچینگ', location: 'آمریکا', audienceLanguage: 'fa', marketScope: 'online' }, provider: 'panel', aiConfig: { model: 'm', providerId: 'p' } });
  const maps = inputs['compass~google-maps-extractor'];
  assert.deepEqual([maps.searchStringsArray, maps.countryCode, maps.maxCrawledPlacesPerSearch], [['Persian life coach Houston'], undefined, 20]);
  const terms = inputs['apify~instagram-search-scraper'].search.split(',');
  assert.deepEqual(terms.slice(0, 2), ['لایف کوچ ایرانی', 'Persian life coach']);
  assert.equal(terms.length, 8);
  assert.ok(saves.length);
});

test('recommendations see every sampled post, so an existing event is not reported as missing', () => {
  const instagramPosts = Array.from({ length: 30 }, (_, i) => ({ url: `https://i/${i}`, caption: i === 29 ? 'یادگار از ایونت نفس' : `پست ${i}`, likesCount: 10, commentsCount: 1 }));
  const prompt = recommendationPrompt({ target: { name: 'T', location: 'آمریکا' }, profile: { name: 'T', instagramPosts }, targetAnalysis: { services: ['کوچینگ'] }, overview: {}, gaps: [], topics: [], competitors: [] });
  assert.match(prompt, /ایونت نفس/);
  assert.match(prompt, /پست 28/);
});

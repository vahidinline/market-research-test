import { reportFetch } from './reportFetch.js';
import { runApifyActor, normalizeInstagramHandle } from './apify.js';
import { mapConcurrent } from './analysisStages.js';
import { isGlobalLocation, marketCountry, marketLabel, marketRules } from './marketScope.js';

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const host = value => { try { return new URL(/^https?:/i.test(value) ? value : `https://${value}`).hostname.toLowerCase().replace(/^(?:www|m)\./, ''); } catch { return ''; } };
const normal = value => clean(value).toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const stop = new Set('the a an and or of to in for with on by at from is are be your you our we my me it its this that how what why who when do not can will more all about home page contact us blog menu welcome privacy policy terms conditions category archive و در به از که با را این آن برای یک تا بر هم یا ما شما است هست می ها های ای خود چه چرا چگونه صفحه اصلی تماس درباره وبلاگ خانه دسته بندی برچسب ثبت نام لندینگ رایگان دانلود پلتفرم فروشگاه shop free download'.split(' '));

/** Two and three word topics of at least two pages. A page title must use the topic:
 * headings alone also hold customer quotes and people's names. */
export function siteTopics(site, brand = '') {
  const own = new Set(normal(`${brand} ${host(site?.url).split('.')[0]}`).split(' '));
  const label = host(site?.url).split('.')[0].replace(/[^\p{L}\p{N}]/gu, '');
  const counts = new Map(), titled = new Set();
  for (const page of site?.pages || []) {
    const found = new Set();
    for (const [index, text] of [page.title, ...(page.h1 || []), ...(page.h2 || [])].entries()) for (const part of String(text || '').split(/[|–—\-:؛؟?!.,،&/]+/)) {
      const words = normal(part).split(' ').filter(Boolean);
      for (const size of [2, 3]) for (let i = 0; i + size <= words.length; i++) {
        const group = words.slice(i, i + size);
        if (group.some(word => stop.has(word) || own.has(word) || word.length < 2 || /^\d+$/.test(word)) || (label && label.includes(group.join('')))) continue;
        found.add(group.join(' '));
        if (!index) titled.add(group.join(' '));
      }
    }
    for (const phrase of found) counts.set(phrase, (counts.get(phrase) || 0) + 1);
  }
  const ranked = [...counts].filter(([phrase, pages]) => pages > 1 && titled.has(phrase)).map(([phrase, pages]) => ({ phrase, pages })).sort((a, b) => b.pages - a.pages || b.phrase.length - a.phrase.length);
  // Keep «life coaching session» and drop its fragments when they occur together.
  return ranked.filter(item => !ranked.some(other => other !== item && other.pages >= item.pages && ` ${other.phrase} `.includes(` ${item.phrase} `))).slice(0, 25);
}
export function keywordGap(sites) {
  const [target, ...rivals] = sites; const topics = new Map();
  const ownText = normal((target?.audit?.pages || []).flatMap(page => [page.title, page.description, ...(page.h1 || []), ...(page.h2 || [])]).join(' '));
  for (const rival of rivals) for (const topic of siteTopics(rival.audit, rival.name)) {
    if (` ${ownText} `.includes(` ${topic.phrase} `)) continue;
    const item = topics.get(topic.phrase) || { phrase: topic.phrase, pages: 0, usedBy: [] };
    item.pages += topic.pages; item.usedBy.push(rival.name); topics.set(topic.phrase, item);
  }
  return [...topics.values()].sort((a, b) => b.usedBy.length - a.usedBy.length || b.pages - a.pages).slice(0, 20);
}

const platforms = /(?:^|\.)(?:instagram|facebook|youtube|linkedin|tiktok|twitter|x|pinterest|reddit|wikipedia|google|amazon|quora|t|aparat|namasha)\.(?:com|org|me)$/;
const video = /(?:^|\.)(?:youtube|aparat|namasha|vimeo|tiktok)\.com$/;
// Listing sites are places to be registered in, not rivals.
const directories = /(?:^|\.)(?:yelp|psychologytoday|therapist|therapyden|goodtherapy|mind-diagnostics|zocdoc|healthgrades|thumbtack|bark|findacoach|approachacoach|noomii|yellowpages|clutch|trustpilot|tripadvisor|houzz|avvo)\.(?:com|org)$/;
const listingPath = /\/(?:therapists|lists|listings|directory)(?:\/|$)|atbdp_/i;
const kindOf = result => directories.test(result.host) || listingPath.test(result.url) ? 'directory' : 'site';
export function readRankings(items, businesses) {
  const results = items.flatMap(item => {
    const term = clean(item?.searchQuery?.term);
    return term && Array.isArray(item.organicResults) ? [{ term, organic: item.organicResults.map((result, index) => ({ position: Number(result.position) || index + 1, title: clean(result.title).slice(0, 140), url: String(result.url || ''), host: host(result.url) })).filter(result => result.host) }] : [];
  });
  const sites = businesses.map(item => ({ name: item.name, host: host(item.website), handle: normalizeInstagramHandle(item.instagramHandle).toLowerCase() }));
  const matches = (result, site) => Boolean((site.host && (result.host === site.host || result.host.endsWith('.' + site.host)))
    || (site.handle && result.host === 'instagram.com' && new URL(result.url).pathname.toLowerCase().split('/')[1] === site.handle));
  const others = new Map();
  for (const { term, organic } of results) for (const result of organic) {
    if (platforms.test(result.host) || sites.some(site => matches(result, site))) continue;
    const item = others.get(result.host) || { host: result.host, kind: 'site', url: result.url, title: result.title, best: result.position, terms: [] };
    if (kindOf(result) === 'directory') item.kind = 'directory';
    if (!item.terms.includes(term)) item.terms.push(term);
    if (result.position < item.best) Object.assign(item, { best: result.position, url: result.url, title: result.title });
    others.set(result.host, item);
  }
  return {
    terms: results.map(({ term, organic }) => ({ term, resultsSeen: organic.length, videoResults: organic.filter(result => video.test(result.host)).length, leader: organic[0] ? { host: organic[0].host, url: organic[0].url } : null,
      positions: sites.map(site => { const hit = organic.find(result => matches(result, site)); return { name: site.name, position: hit?.position ?? null, url: hit?.url || null }; }) })),
    otherSites: [...others.values()].sort((a, b) => b.terms.length - a.terms.length || a.best - b.best).slice(0, 12),
  };
}

export async function collectSearchVisibility({ target, businesses, analyze, refresh = false }) {
  const country = marketCountry(target);
  // One search has one country; a mixed or worldwide market would be mislabelled.
  if (!country) return { status: 'skipped', reason: isGlobalLocation(target.location) ? 'رتبه گوگل برای هر کشور فرق دارد؛ برای بازار جهانی اندازه‌گیری نشد.' : 'کشور بازار هدف مشخص نیست؛ رتبه گوگل اندازه‌گیری نشد.' };
  try {
    const prompt = `${marketRules(target)}\n۵ عبارت بساز که مشتری واقعی همین بازار برای پیدا کردن این خدمت در گوگل می‌نویسد. هر عبارت ۲ تا ۶ واژه باشد. نام هیچ برندی را نیاور. نوع خدمت را حفظ کن و اگر مخاطب به زبان خودش جست‌وجو می‌کند، بیشتر عبارت‌ها را به همان زبان و بقیه را به زبان رایج کشور بنویس. اگر شهر یا کشور برای یافتن خدمت مهم است، در بخشی از عبارت‌ها بیاور. داده: ${JSON.stringify({ industry: target.industry, category: target.category || '', location: target.location, audienceLanguage: target.audienceLanguage })}\nفقط JSON معتبر: {"queries":["..."]}`;
    // Malformed JSON gets one more try; the changed text avoids the cached reply.
    const response = await analyze(prompt).catch(error => { if (error.rawContent === undefined) throw error; return analyze(`${prompt}\nپاسخ قبلی JSON معتبر نبود. فقط JSON کامل و درست برگردان.`); });
    const terms = [...new Set((Array.isArray(response?.queries) ? response.queries : []).map(clean).filter(term => term && term.length <= 80))].slice(0, 5);
    if (!terms.length) throw new Error('عبارت جست‌وجوی معتبری ساخته نشد.');
    const items = await runApifyActor('', 'apify~google-search-scraper', { queries: terms.join('\n'), countryCode: country, ...(target.audienceLanguage && target.audienceLanguage !== 'any' ? { languageCode: target.audienceLanguage } : {}), resultsPerPage: 10, maxPagesPerQuery: 1 }, { refresh });
    const rankings = readRankings(items, businesses);
    if (!rankings.terms.length) throw new Error('گوگل نتیجه‌ای برنگرداند.');
    return { status: 'measured', market: marketLabel(target), country, measuredAt: new Date().toISOString(), ...rankings };
  } catch (error) {
    // Apify explains an empty account in English and with account links.
    const noCredit = /remaining usage|usage limit|billing|upgrad/i.test(error.message);
    return { status: 'failed', reason: noCredit ? 'اعتبار حساب Apify برای این جست‌وجو کافی نبود؛ رتبه گوگل سنجیده نشد. پس از شارژ یا شروع دوره بعد دوباره بررسی کنید.' : `رتبه گوگل سنجیده نشد: ${error.message}` };
  }
}

export async function collectSeoAudit({ target, competitors = [], analyze, onProgress = () => {}, refresh = false }) {
  const businesses = [target, ...competitors];
  onProgress('بررسی کامل سئوی وب‌سایت‌ها…');
  const audits = mapConcurrent(businesses, 3, async business => {
    const url = clean(business.website);
    if (!url) return { status: 'no_website' };
    try {
      const response = await reportFetch('/api/website', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, audit: true, refresh }) });
      return response.ok ? await response.json() : { status: 'unreachable', url };
    } catch { return { status: 'unreachable', url }; }
  });
  const [read, visibility] = await Promise.all([audits, collectSearchVisibility({ target, businesses, analyze, refresh })]);
  const sites = businesses.map((business, index) => ({ name: business.name, isTarget: index === 0, website: clean(business.website), audit: read[index] }));
  return { version: 1, generatedAt: new Date().toISOString(), sites, keywordGap: keywordGap(sites), visibility };
}

// Below this share a check is listed as a problem.
export const PASSED = 0.95;
export const failedChecks = audit => (audit?.checks || []).filter(check => check.passed != null && check.passed < PASSED)
  .sort((a, b) => b.weight * (1 - b.passed) - a.weight * (1 - a.passed));
/** The few measured facts that recommendations may use. */
export function seoDigest(seo) {
  if (!seo?.sites?.length) return null;
  const visible = seo.visibility?.status === 'measured' ? seo.visibility : null;
  return {
    sites: seo.sites.map(site => ({ name: site.name, status: site.audit?.status, score: site.audit?.scores?.overall ?? null, mobileSpeed: site.audit?.pagespeed?.performance ?? null })),
    targetProblems: failedChecks(seo.sites[0].audit).slice(0, 5).map(check => `${check.label}: ${Math.round(check.passed * 100)}٪ رعایت شده`),
    topicsOnlyRivalsCover: (seo.keywordGap || []).slice(0, 8).map(item => item.phrase),
    ...(visible ? { googleTop10: visible.terms.map(item => ({ search: item.term, videoResults: `${item.videoResults} از ${item.resultsSeen}`, positions: item.positions.map(row => `${row.name}: ${row.position ?? 'در صفحه اول نبود'}`) })), listingSitesOnGoogle: visible.otherSites.filter(site => site.kind === 'directory').slice(0, 5).map(site => site.host) } : {}),
  };
}

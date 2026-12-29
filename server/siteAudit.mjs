import { mapConcurrent } from '../src/utils/analysisStages.js';
import { safeFetch } from './http-utils.mjs';
import { htmlText } from './website.mjs';

const PAGES = 20, LINK_CHECKS = 20, TIME_LIMIT = 50000;
const skipped = /\.(?:jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|rar|docx?|xlsx?|mp[34]|webm|css|js|json|xml|txt|woff2?)$/i;
const privatePath = /\/(?:wp-admin|wp-login|wp-json|cdn-cgi|feed|login|cart|checkout|(?:my-)?account)(?:\/|$)/i;

export function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b((?:[^>"']|"[^"]*"|'[^']*')*)>`, 'gi'))].map(([, body]) =>
    Object.fromEntries([...body.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map(([, key, a, b, c]) => [key.toLowerCase(), (a ?? b ?? c ?? '').replaceAll('&amp;', '&').trim()])));
}
const decode = text => text.replace(/&#(x[\da-f]+|\d+);/gi, (whole, code) => { const point = /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code); return point > 0 && point < 0x110000 ? String.fromCodePoint(point) : whole; });
const inner = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'gi'))].map(match => decode(htmlText(match[1]))).filter(Boolean);
// One address per page, so that a trailing slash or fragment is not a second page.
export function pageKey(value, base) {
  try {
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol)) return '';
    return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '') || '/'}${url.search}`;
  } catch { return ''; }
}
const siteHost = url => new URL(url).hostname.replace(/^www\./, '');

export function readPage(url, response, html, ms = null) {
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template)\b(?![^>]*ld\+json)[\s\S]*?<\/\1>/gi, ' ');
  const meta = tags(body, 'meta'), named = name => meta.find(item => (item.name || item.property || '').toLowerCase() === name)?.content || '';
  const links = tags(body, 'link'), images = tags(body, 'img');
  const canonical = links.find(item => /(^|\s)canonical(\s|$)/i.test(item.rel || ''))?.href || '';
  const schema = [...new Set([...body.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map(match => match[1]))].slice(0, 12);
  const text = htmlText(body.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<head\b[\s\S]*?<\/head>/i, ' '));
  const finalUrl = response.url || url;
  return { url: finalUrl, status: response.status, ms,
    title: inner(body.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' '), 'title')[0] || '', description: named('description'),
    h1: inner(body, 'h1').slice(0, 5), h1Count: tags(body, 'h1').length, h2: inner(body, 'h2').slice(0, 12), words: text ? text.split(/\s+/).length : 0,
    canonical, canonicalElsewhere: Boolean(canonical && pageKey(canonical, finalUrl) !== pageKey(finalUrl)),
    noindex: /noindex|none/i.test(`${named('robots')} ${named('googlebot')}`), viewport: Boolean(named('viewport')), lang: tags(body, 'html')[0]?.lang || '',
    hreflang: links.filter(item => item.hreflang).map(item => item.hreflang).slice(0, 10), openGraph: Boolean(named('og:title')),
    schema: schema.length ? schema : tags(body, '[a-z]+').some(item => /schema\.org/i.test(item.itemtype || '')) ? ['microdata'] : [],
    images: images.length, imagesWithoutAlt: images.filter(item => item.alt === undefined).length,
    links: [...new Set(tags(body, 'a').map(item => item.href).filter(Boolean))].slice(0, 300) };
}

export function parseRobots(text) {
  const rules = []; let applies = false, readingAgents = false; const sitemaps = [];
  for (const line of String(text).split(/\r?\n/)) {
    const [, key, value] = line.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/) || [];
    if (!key) continue;
    const name = key.toLowerCase();
    if (name === 'sitemap') sitemaps.push(value);
    else if (name === 'user-agent') { if (!readingAgents) applies = false; readingAgents = true; if (value === '*') applies = true; }
    else { readingAgents = false; if (applies && value && ['allow', 'disallow'].includes(name)) rules.push({ allow: name === 'allow', path: value }); }
  }
  const matches = (rule, path) => { const end = rule.endsWith('$'); return new RegExp('^' + (end ? rule.slice(0, -1) : rule).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : '')).test(path); };
  return { sitemaps, allows(path) {
    const best = rules.filter(rule => matches(rule.path, path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
    return !best || best.allow;
  } };
}
const locations = xml => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map(match => match[1].replaceAll('&amp;', '&'));

const round = value => Math.round(value * 100) / 100;
/** Every check states what was tested, how many pages passed and how to fix it. */
export function auditChecks(site) {
  const live = site.pages.filter(page => page.status >= 200 && page.status < 300);
  const home = live.find(page => page.home) || live[0];
  const pages = live.filter(page => !page.noindex && !page.canonicalElsewhere);
  const checks = [];
  // passed is a share from 0 to 1; null means it could not be tested and is not scored.
  const add = (group, id, weight, label, passed, urls, why, fix) => checks.push({ group, id, weight, label, passed: passed == null ? null : round(passed), affected: [...new Set(urls)].slice(0, 10), affectedCount: new Set(urls).size, why, fix });
  const each = (group, id, weight, label, ok, why, fix, list = pages) => { const bad = list.filter(page => !ok(page)); add(group, id, weight, label, list.length ? 1 - bad.length / list.length : null, bad.map(page => page.url), why, fix); };
  const repeated = key => { const seen = new Map(); for (const page of pages) { const value = page[key].toLowerCase(); if (value) seen.set(value, [...(seen.get(value) || []), page.url]); } return [...seen.values()].filter(urls => urls.length > 1).flat(); };
  const unique = (id, key, weight, label, why, fix) => { const urls = repeated(key), filled = pages.filter(page => page[key]).length; add('content', id, weight, label, filled > 1 ? 1 - urls.length / filled : null, urls, why, fix); };

  add('technical', 'https', 3, 'اتصال امن (HTTPS)', home ? Number(home.url.startsWith('https:')) : null, home?.url.startsWith('https:') === false ? [home.url] : [], 'مرورگر سایت بدون HTTPS را ناامن نشان می‌دهد.', 'گواهی SSL را فعال و همه صفحه‌ها را به https منتقل کنید.');
  add('technical', 'https_redirect', 2, 'انتقال خودکار http به https', site.httpRedirect == null ? null : Number(site.httpRedirect), site.httpRedirect === false ? [`http://${siteHost(site.url)}/`] : [], 'نسخه http جدا باعث دو نشانی برای یک صفحه می‌شود.', 'برای همه نشانی‌های http انتقال دائمی 301 به https بگذارید.');
  add('technical', 'home_indexable', 3, 'امکان نمایش صفحه اصلی در گوگل', home ? Number(!home.noindex && site.homeAllowed !== false) : null, home && (home.noindex || site.homeAllowed === false) ? [home.url] : [], 'صفحه‌ای که noindex دارد یا در robots.txt بسته شده، درست در نتایج گوگل نمایش داده نمی‌شود.', 'تگ noindex یا قانون Disallow را از صفحه اصلی بردارید.');
  add('technical', 'robots', 1, 'فایل robots.txt', site.robots == null ? null : Number(site.robots), [], 'این فایل راه خواندن سایت و نشانی نقشه سایت را به موتور جست‌وجو می‌گوید.', 'یک فایل robots.txt بسازید و نشانی نقشه سایت را در آن بنویسید.');
  add('technical', 'sitemap', 2, 'نقشه سایت (sitemap)', site.sitemapUrls > 0 ? 1 : null, [], 'نقشه سایت به گوگل کمک می‌کند صفحه‌ها را زودتر پیدا کند.', 'نقشه سایت XML بسازید و آن را در Google Search Console ثبت کنید.');
  add('technical', 'broken_links', 3, 'لینک‌های داخلی سالم', site.linksChecked ? 1 - site.brokenLinks.length / site.linksChecked : null, site.brokenLinks.map(item => item.url), 'لینک خراب بازدیدکننده و موتور جست‌وجو را به بن‌بست می‌برد.', 'لینک‌های خراب را اصلاح کنید یا به صفحه مرتبط انتقال 301 بدهید.');
  const speed = site.pagespeed?.status === 'measured' ? site.pagespeed : null;
  // Google itself calls 90 and above good.
  add('technical', 'mobile_speed', 3, 'سرعت در موبایل', speed ? Math.min(1, speed.performance / 90) : null, speed && speed.performance < 90 ? [site.url] : [], 'صفحه کند بازدیدکننده موبایل را از دست می‌دهد و بر تجربه‌ای که گوگل می‌سنجد اثر دارد.', speed?.fixes[0] || 'عکس‌ها و کدهای سنگین صفحه اصلی را سبک کنید.');
  each('technical', 'canonical', 1, 'نشانی اصلی (canonical)', page => page.canonical, 'بدون آن ممکن است چند نشانی یک صفحه با هم رقابت کنند.', 'در هر صفحه تگ canonical با نشانی اصلی همان صفحه بگذارید.');
  each('technical', 'viewport', 2, 'تنظیم نمایش موبایل', page => page.viewport, 'گوگل نسخه موبایل سایت را مبنا قرار می‌دهد.', 'تگ viewport را به قالب سایت اضافه کنید.');
  each('technical', 'lang', 1, 'زبان صفحه', page => page.lang, 'زبان صفحه برای مرورگر و ابزارهای دسترسی لازم است.', 'ویژگی lang را در تگ html بنویسید؛ مثلاً fa یا en.');

  each('content', 'title', 3, 'عنوان صفحه', page => page.title, 'عنوان همان خط آبی نتیجه گوگل است.', 'برای هر صفحه یک عنوان بنویسید که خدمت و مخاطب آن را بگوید.');
  each('content', 'title_length', 1, 'طول مناسب عنوان', page => page.title.length >= 15 && page.title.length <= 65, 'عنوان خیلی کوتاه مبهم است و عنوان بلند در گوگل بریده می‌شود.', 'عنوان را بین ۱۵ تا ۶۵ حرف نگه دارید.', pages.filter(page => page.title));
  unique('title_unique', 'title', 2, 'عنوان غیرتکراری', 'عنوان یکسان باعث می‌شود گوگل فرق صفحه‌ها را نفهمد.', 'برای هر صفحه عنوان جدا بنویسید.');
  each('content', 'description', 2, 'توضیح نتیجه گوگل (meta description)', page => page.description, 'این متن می‌تواند زیر عنوان در گوگل دیده شود و بر کلیک اثر دارد.', 'برای هر صفحه توضیحی ۷۰ تا ۱۶۰ حرفی با دعوت به اقدام بنویسید.');
  unique('description_unique', 'description', 1, 'توضیح غیرتکراری', 'توضیح تکراری موضوع هر صفحه را نشان نمی‌دهد.', 'توضیح هر صفحه را جدا بنویسید.');
  each('content', 'h1', 2, 'یک تیتر اصلی (H1)', page => page.h1Count === 1, 'تیتر اصلی موضوع صفحه را مشخص می‌کند.', 'در هر صفحه دقیقاً یک H1 مرتبط با موضوع بگذارید.');
  // Pages drawn by JavaScript look empty here, so their length proves nothing.
  each('content', 'content_length', 2, 'متن کافی در صفحه', page => page.words >= 150, 'صفحه‌ای که متن کمی دارد، کمتر به سؤال مخاطب جواب می‌دهد.', 'در صفحه‌های مهم خدمت، مخاطب، روند کار و پرسش‌های رایج را توضیح دهید.', site.scriptRendered ? [] : pages);
  const images = pages.reduce((sum, page) => sum + page.images, 0), noAlt = pages.reduce((sum, page) => sum + page.imagesWithoutAlt, 0);
  add('content', 'image_alt', 1, 'متن جایگزین عکس‌ها (alt)', images ? 1 - noAlt / images : null, pages.filter(page => page.imagesWithoutAlt).map(page => page.url), 'این متن به جست‌وجوی تصویر و کاربران کم‌بینا کمک می‌کند.', 'برای عکس‌های مهم توضیح کوتاه بنویسید و برای عکس تزئینی alt خالی بگذارید.');
  add('content', 'schema', 1, 'داده ساختاریافته (Schema)', pages.length ? Number(pages.some(page => page.schema.length)) : null, [], 'به گوگل می‌گوید این سایت چه کسب‌وکار یا خدمتی را معرفی می‌کند.', 'برای صفحه اصلی و خدمات، Schema مناسب مثل ProfessionalService یا FAQPage اضافه کنید.');
  each('content', 'open_graph', 1, 'پیش‌نمایش اشتراک‌گذاری (Open Graph)', page => page.openGraph, 'لینک سایت در واتساپ و تلگرام بدون آن عنوان و عکس مناسبی ندارد.', 'تگ‌های og:title، og:description و og:image را اضافه کنید.');
  return checks;
}
export function scoreChecks(checks, group = null) {
  const used = checks.filter(check => check.passed != null && (!group || check.group === group));
  const total = used.reduce((sum, check) => sum + check.weight, 0);
  return total ? Math.round(used.reduce((sum, check) => sum + check.weight * check.passed, 0) / total * 100) : null;
}

// The few Lighthouse findings a site owner can act on, in plain words.
const SPEED_FIXES = [
  [/^(?:image-delivery-insight|uses-optimized-images|modern-image-formats|uses-responsive-images)$/, 'عکس‌ها را فشرده کنید، در اندازه نمایش و با قالب WebP یا AVIF بگذارید.'],
  [/^(?:offscreen-images|lcp-lazy-loaded)$/, 'فقط عکس‌های پایین صفحه را با تأخیر بارگذاری کنید، نه عکس اصلی بالای صفحه.'],
  [/^(?:unused-javascript|unminified-javascript|duplicated-javascript-insight|legacy-javascript(?:-insight)?)$/, 'کدهای JavaScript بی‌استفاده، تکراری و فشرده‌نشده را حذف یا سبک کنید.'],
  [/^(?:bootup-time|mainthread-work-breakdown|third-party-summary|third-parties-insight)$/, 'اجرای افزونه‌ها و ابزارهای جانبی سنگین را کم کنید یا به بعد از نمایش صفحه ببرید.'],
  [/^(?:unused-css-rules|unminified-css)$/, 'کدهای CSS بی‌استفاده را حذف و فایل‌ها را فشرده کنید.'],
  [/^(?:render-blocking-insight|render-blocking-resources)$/, 'فایل‌هایی را که جلوی نمایش صفحه را می‌گیرند به بعد منتقل کنید.'],
  [/^(?:server-response-time|document-latency-insight)$/, 'پاسخ سرور را با کش یا میزبانی سریع‌تر کوتاه کنید.'],
  [/^(?:font-display|font-display-insight)$/, 'فونت را طوری تنظیم کنید که متن پیش از بارگذاری آن دیده شود.'],
  [/^(?:unsized-images|cls-culprits-insight|layout-shifts)$/, 'برای عکس‌ها و بخش‌های متغیر، جای ثابت در نظر بگیرید تا صفحه جابه‌جا نشود.'],
  [/^(?:uses-long-cache-ttl|cache-insight)$/, 'مدت کش فایل‌های ثابت را بیشتر کنید.'],
];
export function readPageSpeed(data) {
  const lab = data?.lighthouseResult, score = lab?.categories?.performance?.score;
  if (typeof score !== 'number' || lab.runtimeError) return { status: 'failed' };
  const value = id => lab.audits?.[id]?.numericValue ?? null;
  const gain = audit => Object.values(audit.metricSavings || {}).reduce((sum, saving) => sum + (Number(saving) || 0), 0) + (audit.details?.overallSavingsBytes || 0) / 1000;
  const fixes = new Map();
  for (const audit of Object.values(lab.audits || {})) {
    const fix = audit.score != null && audit.score < 0.9 && gain(audit) > 0 && SPEED_FIXES.find(([ids]) => ids.test(audit.id))?.[1];
    if (fix) fixes.set(fix, (fixes.get(fix) || 0) + gain(audit));
  }
  // Data of real Chrome users; small sites have it for the whole site only, or not at all.
  const metrics = data.loadingExperience?.metrics || {}, measured = metrics.LARGEST_CONTENTFUL_PAINT_MS?.percentile;
  return { status: 'measured', source: 'Google PageSpeed Insights', strategy: 'mobile', measuredAt: lab.fetchTime || null, performance: Math.round(score * 100),
    lcpMs: value('largest-contentful-paint'), cls: value('cumulative-layout-shift'), tbtMs: value('total-blocking-time'),
    field: measured == null ? null : { scope: data.loadingExperience.origin_fallback ? 'site' : 'page', lcpMs: measured, inpMs: metrics.INTERACTION_TO_NEXT_PAINT?.percentile ?? null, cls: metrics.CUMULATIVE_LAYOUT_SHIFT_SCORE ? metrics.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100 : null },
    fixes: [...fixes].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([fix]) => fix) };
}
// Optional: Google needs a free key; without one speed is reported as not measured.
async function pageSpeed(url, key = process.env.PAGESPEED_API_KEY) {
  if (!key) return { status: 'not_configured' };
  try {
    const query = new URLSearchParams({ url, strategy: 'mobile', category: 'performance', key });
    const response = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${query}`, { signal: AbortSignal.timeout(75000) });
    return response.ok ? readPageSpeed(await response.json()) : { status: 'failed' };
  } catch { return { status: 'failed' }; }
}

export async function auditSite(input, fetcher = safeFetch, speed = pageSpeed) {
  const deadline = Date.now() + TIME_LIMIT;
  const get = async url => { const started = Date.now(); const response = await fetcher(url); const body = await response.text(); return { response, body, ms: Date.now() - started }; };
  const auditedAt = new Date().toISOString();
  let first;
  try { first = await get(input); } catch (error) { return { status: 'unreachable', url: input, auditedAt, reason: error.message }; }
  if (!first.response.ok) return { status: [401, 403, 429].includes(first.response.status) ? 'blocked' : 'unreachable', url: input, auditedAt, httpStatus: first.response.status };
  const home = { ...readPage(input, first.response, first.body, first.ms), home: true };
  const origin = new URL(home.url).origin, host = siteHost(home.url);
  const speedResult = speed(home.url).catch(() => ({ status: 'failed' })); // slow; read the pages meanwhile
  const [robotsFile, plainHttp] = await Promise.all([
    get(origin + '/robots.txt').catch(() => null),
    get(`http://${new URL(home.url).hostname}/`).catch(() => null),
  ]);
  const robotsText = robotsFile?.response.ok && !/<html|<!doctype/i.test(robotsFile.body) ? robotsFile.body : '';
  const robots = parseRobots(robotsText);
  const own = url => { try { return siteHost(url) === host; } catch { return false; } };
  // Sitemap index files point to further sitemaps; a few of them are enough here.
  const sitemapPages = [], queue = [...new Set([...robots.sitemaps, origin + '/sitemap.xml', origin + '/sitemap_index.xml'])].filter(own).slice(0, 4);
  for (let read = 0; queue.length && read < 7 && Date.now() < deadline; read++) {
    const file = await get(queue.shift()).catch(() => null);
    if (!file?.response.ok || !/<(?:[\w-]+:)?(?:urlset|sitemapindex)\b/i.test(file.body)) continue;
    const found = locations(file.body).filter(own);
    if (/<(?:[\w-]+:)?sitemapindex\b/i.test(file.body)) queue.unshift(...found.slice(0, 4)); else sitemapPages.push(...found);
  }
  const readable = url => { const { pathname, search } = new URL(url); return !skipped.test(pathname) && !privatePath.test(pathname) && robots.allows(pathname + search); };
  const internal = page => page.links.map(link => { try { return new URL(link, page.url); } catch { return null; } }).filter(url => url && /^https?:$/.test(url.protocol) && own(url.href)).map(url => { url.hash = ''; return url.href; });
  const seen = new Set([pageKey(home.url)]), pages = [home], statuses = new Map([[pageKey(home.url), home.status]]);
  // Pages linked from the home page matter most, then the rest of the sitemap.
  // A slow server answers fewer requests at once.
  const parallel = home.ms > 4000 ? 2 : 4;
  let waiting = [...internal(home).filter(url => !new URL(url).search), ...sitemapPages];
  while (pages.length < PAGES && Date.now() < deadline) {
    const batch = [];
    for (const url of waiting) { const key = pageKey(url); if (batch.length + pages.length < PAGES && batch.length < parallel * 2 && !seen.has(key) && readable(url)) { seen.add(key); batch.push(url); } }
    if (!batch.length) break;
    const read = await mapConcurrent(batch, parallel, async url => {
      const item = await get(url).catch(() => null);
      statuses.set(pageKey(url), item?.response.status ?? null);
      return item?.response.ok && own(item.response.url || url) && /<html|<body|<title/i.test(item.body) ? readPage(url, item.response, item.body, item.ms) : null;
    });
    for (const page of read) if (page && !pages.some(other => pageKey(other.url) === pageKey(page.url))) { pages.push(page); seen.add(pageKey(page.url)); }
    waiting = [...waiting, ...read.filter(Boolean).flatMap(internal).filter(url => !new URL(url).search)];
  }
  const linkedFrom = new Map();
  for (const page of pages) for (const url of internal(page)) if (!linkedFrom.has(pageKey(url))) linkedFrom.set(pageKey(url), { url, from: page.url });
  const unchecked = [...linkedFrom].filter(([key, item]) => !statuses.has(key) && readable(item.url)).slice(0, LINK_CHECKS);
  await mapConcurrent(unchecked, parallel, async ([key, item]) => { if (Date.now() < deadline) statuses.set(key, await get(item.url).then(result => result.response.status, () => null)); });
  // Blocked or failed connections are unknown, not broken.
  const known = [...linkedFrom].map(([key, item]) => ({ ...item, status: statuses.get(key) })).filter(item => item.status && ![401, 403, 405, 429].includes(item.status));
  const site = { status: 'audited', version: 1, url: home.url, auditedAt, pages, robots: robotsText ? true : [404, 410].includes(robotsFile?.response.status) ? false : null, homeAllowed: robots.allows(new URL(home.url).pathname),
    sitemapUrls: new Set(sitemapPages.map(url => pageKey(url))).size, httpRedirect: plainHttp ? (plainHttp.response.url || '').startsWith('https:') : null,
    linksChecked: known.length, brokenLinks: known.filter(item => item.status >= 400), scriptRendered: home.words < 60 && (first.body.match(/<script\b/gi) || []).length > 2, pagespeed: await speedResult };
  // One or two pages of a larger site cannot be compared with twenty of another.
  const limited = pages.length < 3 && [...linkedFrom].some(([key, item]) => readable(item.url) && statuses.get(key) == null);
  const checks = auditChecks(site), times = pages.map(page => page.ms).sort((a, b) => a - b);
  return { ...site, limited, checks, scores: limited ? { overall: null, technical: null, content: null } : { overall: scoreChecks(checks), technical: scoreChecks(checks, 'technical'), content: scoreChecks(checks, 'content') },
    responseMs: times[Math.floor(times.length / 2)], pagesRead: pages.length,
    pages: pages.map(({ links, ...page }) => ({ ...page, internalLinks: links.length })) };
}

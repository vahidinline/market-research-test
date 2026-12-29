import { reportFetch } from './reportFetch.js';
import { researchScope } from './researchPolicy.js';
import { runApifyActor } from './apify.js';

const platforms = ['youtube', 'linkedin', 'reddit'];
let configPromise;
async function platformConfig() {
  if (!configPromise) configPromise = reportFetch('/api/collection-config').then(async response => {
    if (!response.ok) throw new Error('دریافت تنظیمات کانال‌ها ناموفق بود.');
    return (await response.json()).adapters || {};
  }).catch(error => { configPromise = null; throw error; });
  return configPromise;
}

export async function collectPlatformData(apiToken, platform, urls = []) {
  const adapters = await platformConfig();
  const actorId = adapters[platform]?.actorId;
  const validUrls = urls.filter(Boolean);
  if (!actorId || !validUrls.length) return { status: actorId ? 'not_provided' : 'actor_not_configured', items: [] };
  try {
    const adapter = platformAdapter(platform, actorId, adapters);
    const items = await runApifyActor(apiToken, actorId, { ...adapter.defaults, [adapter.urlField]: adapter.urlObjects ? validUrls.map(url => ({ url })) : validUrls });
    return { status: 'collected', items };
  } catch (error) {
    return { status: 'error', error: error.message, items: [] };
  }
}

export async function collectAllPlatformData(apiToken, businesses, target = {}) {
  const selected = researchScope(target);
  const result = [];
  for (const business of businesses) {
    const channels = {};
    for (const platform of platforms) {
      if (!selected.includes(platform)) continue;
      const sourceUrl = business[platform];
      channels[platform] = { ...(await collectPlatformData(apiToken, platform, sourceUrl ? [sourceUrl] : [])), sourceUrl: sourceUrl || null, owner: business.name };
    }
    result.push(channels);
  }
  return result;
}

// Topic discovery is market-wide: it searches public conversations and content
// by query, independently of whether the target brand owns a channel profile.
export async function collectTopicDiscoveryData(apiToken, queries = [], target = {}) {
  const searchTerms = [...new Set(queries.map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 20);
  if (!searchTerms.length) throw new Error('عبارت جست‌وجوی معتبری برای کشف موضوعات ساخته نشد.');
  const result = {};
  for (const platform of platforms) {
    if (!researchScope(target).includes(platform)) continue;
    const adapters = await platformConfig();
    const actorId = adapters[platform]?.actorId;
    if (!actorId) {
      result[platform] = { status: 'actor_not_configured', items: [], queries: searchTerms };
      continue;
    }
    try {
      const adapter = platformAdapter(platform, actorId, adapters);
      if (!adapter.queryField) throw new Error('جست‌وجوی موضوعی برای این Actor تأیید نشده است.');
      const items = await runApifyActor(apiToken, actorId, { ...adapter.defaults, [adapter.queryField]: adapter.queryArray ? searchTerms : searchTerms.join(', ') });
      result[platform] = { status: 'collected', items, queries: searchTerms };
    } catch (error) {
      result[platform] = { status: 'error', error: error.message, items: [], queries: searchTerms };
    }
  }
  return result;
}

function platformAdapter(platform, actorId, adapters) {
  const adapter = adapters[platform];
  if (!adapter || adapter.actorId !== actorId || !adapter.urlField) throw new Error('قرارداد ورودی این Actor تنظیم نشده است.');
  return adapter;
}

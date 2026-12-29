import { reportFetch } from './reportFetch.js';
const INDUSTRY_PREFIX = 'industry_raw_v1:';

export async function loadResearchCache(key) {
  const response = await reportFetch(`/api/research-cache?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('خواندن کش MongoDB ناموفق بود.');
  return (await response.json()).payload || null;
}

export async function loadResearchCacheFromKeys(keys) {
  for (const key of [...new Set(keys.filter(Boolean))]) {
    const payload = await loadResearchCache(key);
    if (payload?.profiles || payload?.posts) return { payload, matchedKey: key };
  }
  return { payload: null, matchedKey: null };
}

export async function saveResearchCache(key, payload) {
  const response = await reportFetch('/api/research-cache', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, payload }),
  });
  if (!response.ok) throw new Error('ذخیره داده در MongoDB ناموفق بود.');
  return { mongoSaved: true };
}
export async function loadIndustryResearchCache(key) {
  return loadResearchCache(INDUSTRY_PREFIX + key);
}
export async function saveIndustryResearchCache(key, payload) {
  return saveResearchCache(INDUSTRY_PREFIX + key, payload);
}

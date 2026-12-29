import { reportFetch } from './reportFetch.js';
import { isInstagramFailure } from './instagramStatus.js';
import { ENGAGEMENT_METHOD } from './engagementScoring.js';
/**
 * Apify API utilities for fetching Instagram profile data
 */

export function normalizeInstagramHandle(value) {
  if (!value) return '';
  let handle = String(value).trim();
  try {
    if (/^https?:\/\//i.test(handle)) {
      const url = new URL(handle);
      if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return '';
      handle = url.pathname.replace(/^\/+/, '');
    }
  } catch {
    return '';
  }
  return handle
    .replace(/^(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .trim();
}

/**
 * Run an Apify actor and wait for results
 */
export async function runApifyActor(apiToken, actorId, input, options = {}) {
  return startAndCollectApifyRun({ actorId, input, refresh: Boolean(options.refresh) });
}

/** Runs the website crawler configured server-side. The actor ID and Apify token
 * remain in Cloudflare secrets, so neither needs to be shipped in the bundle. */
export async function runWebsiteCrawler(input, options = {}) {
  return startAndCollectApifyRun({ mode: 'website', input, refresh: Boolean(options.refresh) });
}

async function startAndCollectApifyRun(payload) {
  try {
    const proxy = await reportFetch('/api/apify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...payload, limit: 500 }) });
    const body = await proxy.json().catch(() => ({}));
    if (!proxy.ok) throw new Error(body.error || `Apify proxy failed (${proxy.status})`);
    if (Array.isArray(body.items)) return body.items;
    const collectionQuery = `collectionKey=${encodeURIComponent(body.collectionKey)}`;
    let status=body.status;
    let failures = 0;
    for (let attempt = 0; ['READY','RUNNING','TIMING-OUT','ABORTING'].includes(status) && attempt < 900; attempt++) {
      await new Promise(resolve => setTimeout(resolve, Math.min(20000, 5000 + failures * 2500)));
      try {
        const response = await reportFetch(`/api/apify?action=status&${collectionQuery}`);
        const state = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(state.error || `Apify status failed (${response.status})`);
        status = state.status; failures = 0;
      } catch (error) {
        if (++failures > 6) throw error;
      }
    }
    if(status!=='SUCCEEDED') throw new Error(`اجرای Apify با وضعیت ${status||'UNKNOWN'} پایان یافت.`);
    const result=await reportFetch(`/api/apify?action=results&${collectionQuery}&limit=500`); const dataset=await result.json().catch(()=>({}));
    if(!result.ok) throw new Error(dataset.error||`Apify dataset failed (${result.status})`); return dataset.items||[];
  } catch (error) {
    if (error instanceof TypeError) throw new Error('ارتباط با سرویس جمع‌آوری داده برقرار نشد. سرویس /api/apify در دسترس نیست.');
    throw error;
  }
  /* Direct browser implementation retained below for reference, but intentionally unreachable. */
  /*
  // Start the actor run
  const runRes = await fetch(
    `${APIFY_BASE_URL}/acts/${actorId}/runs?token=${apiToken}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );

  if (!runRes.ok) {
    const err = await runRes.json().catch(() => ({}));
    throw new Error(err.error?.message || `Apify error: ${runRes.status}`);
  }

  const { data: run } = await runRes.json();
  const runId = run.id;

  // Poll until finished
  let status = run.status;
  let attempts = 0;
  while (['READY', 'RUNNING'].includes(status) && attempts < 60) {
    await sleep(3000);
    const pollRes = await fetch(
      `${APIFY_BASE_URL}/actor-runs/${runId}?token=${apiToken}`,
    );
    const { data: pollData } = await pollRes.json();
    status = pollData.status;
    attempts++;
  }

  if (status !== 'SUCCEEDED') {
    throw new Error(`Apify actor run ${status}. Check your token and inputs.`);
  }

  // Fetch dataset items
  const datasetRes = await fetch(
    `${APIFY_BASE_URL}/actor-runs/${runId}/dataset/items?token=${apiToken}&limit=10`,
  );
  if (!datasetRes.ok) {
    throw new Error(`Failed to fetch dataset: ${datasetRes.status}`);
  }
  return datasetRes.json(); */
}

/**
 * Fetch Instagram profiles for a list of usernames using apify/instagram-profile-scraper
 */
async function mapLimited(items, limit, operation) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await operation(items[index]);
    }
  }));
  return results;
}

export async function fetchInstagramProfiles(apiToken, usernames) {
  const normalizedUsernames = usernames.map(normalizeInstagramHandle).filter((name) => /^[A-Za-z0-9._-]+$/.test(name));
  if (!normalizedUsernames.length) return [];
  const handles = [...new Set(normalizedUsernames.map(value => value.toLowerCase()))];
  return (await mapLimited(handles, 3, username => runApifyActor(
    apiToken, 'apify~instagram-profile-scraper', { usernames: [username] },
  ))).flat();
}

/** Fetch recent public posts/reels for profile handles. Kept separate from profile
 * collection so callers can skip the more expensive post-level run when needed. */
export async function fetchInstagramPosts(apiToken, usernames, resultsLimit = 30) {
  const normalizedUsernames = usernames.map(normalizeInstagramHandle).filter((name) => /^[A-Za-z0-9._-]+$/.test(name));
  if (!normalizedUsernames.length) return [];
  const handles = [...new Set(normalizedUsernames.map(value => value.toLowerCase()))];
  return (await mapLimited(handles, 3, username => runApifyActor(apiToken, 'apify~instagram-scraper', {
    directUrls: ['https://www.instagram.com/' + username + '/'], resultsLimit, resultsType: 'posts',
  }))).flat();
}

const count = (value) => {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};
/** Hidden likes arrive as -1; null keeps them apart from a real zero. */
export const postLikes = (post) => count(post?.likesCount ?? post?.likes);
export const postComments = (post) => count(post?.commentsCount ?? post?.comments);
export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return !sorted.length ? null : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function summarizeInstagramPosts(posts = [], followers = 0) {
  const timestampOf = (post) => {
    const value = post?.timestamp ?? post?.takenAt ?? post?.taken_at ?? post?.date;
    const time = value == null ? NaN : new Date(value).getTime();
    return Number.isFinite(time) ? time : null;
  };
  const rows = posts.filter((post) => post && !isInstagramFailure(post)).map((post) => ({ post, time: timestampOf(post) }));
  const datedRows = rows.filter((row) => row.time != null).sort((a, b) => a.time - b.time);
  const rawRows = rows.map((row) => row.post);
  const likes = rawRows.map(postLikes).filter((value) => value != null);
  const comments = rawRows.map(postComments).filter((value) => value != null);
  const views = rawRows.map((p) => count(p.videoViewCount ?? p.videoPlayCount ?? p.views)).filter((value) => value > 0);
  const avg = (values) => values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)) : null;
  const typeOf = (p) => {
    const type = String(p.type || p.mediaType || '');
    // Instagram's own name for a carousel is "Sidecar".
    return /sidecar|carousel|album/i.test(type) ? 'carousels' : /video|reel/i.test(type) || p.isVideo ? 'videos' : 'photos';
  };
  const counts = rawRows.reduce((acc, p) => { acc[typeOf(p)] += 1; return acc; }, { photos: 0, videos: 0, carousels: 0 });
  const percent = (value) => Number(((value / rawRows.length) * 100).toFixed(1));
  const distribution = rawRows.length ? Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, percent(value)])) : {};
  const medianLikes = median(likes);
  const medianComments = median(comments);
  // One viral post should not decide the rate, so use medians.
  const engagementRate = followers && medianLikes != null ? ((medianLikes + (medianComments ?? 0)) / followers) * 100 : null;
  const score = (p) => (postLikes(p) ?? 0) + (2 * (postComments(p) ?? 0));
  const scored = [...rawRows].sort((a, b) => score(b) - score(a));
  const oldest = datedRows[0]?.post;
  const newest = datedRows.at(-1)?.post;
  return {
    postsAnalyzed: rawRows.length,
    oldestSampledPost: oldest?.timestamp || oldest?.takenAt || oldest?.taken_at || null,
    latestSampledPost: newest?.timestamp || newest?.takenAt || newest?.taken_at || null,
    firstPost: null,
    firstPostStatus: 'not_collected',
    averageLikes: avg(likes), averageComments: avg(comments), averageViews: avg(views),
    medianLikes, medianComments, medianViews: median(views),
    hiddenLikePosts: rawRows.filter((post) => postLikes(post) == null).length,
    engagementMethod: ENGAGEMENT_METHOD,
    engagementRate: engagementRate == null ? null : Number(engagementRate.toFixed(2)),
    mediaDistribution: distribution,
    mediaCounts: rawRows.length ? counts : {},
    bestPost: scored[0] || null,
    source: 'apify_sample',
  };
}

/**
 * Extract normalized profile data from Apify Instagram scraper result
 */
export function normalizeProfile(rawProfile) {
  if (!rawProfile) return null;
  // A failed or restricted profile has unknown counts, not zero.
  const missing = isInstagramFailure(rawProfile) ? null : 0;
  return {
    ...rawProfile, raw: rawProfile,
    username: rawProfile.username || rawProfile.handle || '',
    fullName: rawProfile.fullName || rawProfile.name || '',
    biography: rawProfile.biography || rawProfile.bio || '',
    followersCount: rawProfile.followersCount ?? rawProfile.followers ?? missing,
    followingCount: rawProfile.followingCount ?? rawProfile.following ?? missing,
    postsCount: rawProfile.postsCount ?? rawProfile.posts ?? missing,
    isVerified: rawProfile.verified ?? rawProfile.isVerified ?? false,
    profilePicUrl: rawProfile.profilePicUrl || rawProfile.profilePicture || '',
    externalUrl: rawProfile.externalUrl || rawProfile.website || '',
    avgLikes:
      rawProfile.latestIgtvVideos?.[0]?.likesCount ??
      rawProfile.avgLikes ??
      null,
    engagementRate: rawProfile.engagementRate ?? null,
  };
}

/**
 * Estimate engagement rate from profile data (if not provided)
 */
export function estimateEngagementRate(profile) {
  if (profile.engagementRate != null) return profile.engagementRate;
  return null;
}

export function postOwnerHandle(post) {
  const explicit = post?.ownerUsername || post?.username || post?.owner?.username;
  if (explicit) return normalizeInstagramHandle(explicit).toLowerCase();
  const candidate = normalizeInstagramHandle(post?.profileUrl || post?.inputUrl || post?.url || '').toLowerCase();
  return ['p', 'reel', 'reels', 'tv', 'explore'].includes(candidate) ? '' : candidate;
}

/** Import historical report caches without starting any paid Actor. */
export async function importLegacyInstagram(profiles, posts, handles) {
  for (const username of handles) {
    const profile = profiles.filter(item => normalizeInstagramHandle(item.username).toLowerCase() === username);
    const resources = [
      ['apify~instagram-profile-scraper', { usernames: [username] }, profile],
      ['apify~instagram-scraper', { directUrls: [`https://www.instagram.com/${username}/`], resultsLimit: 30, resultsType: 'posts' }, posts.filter(item => postOwnerHandle(item) === username)],
    ];
    for (const [actorId, input, legacyItems] of resources) {
      if (!legacyItems.length) continue;
      const response = await reportFetch('/api/apify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actorId, input, legacyItems }) });
      if (!response.ok) throw new Error('انتقال داده قبلی به مخزن دائمی ناموفق بود؛ دریافت پولی جدید انجام نشد.');
    }
  }
}

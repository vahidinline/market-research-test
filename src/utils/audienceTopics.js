import { fingerprint } from './analysisStages.js';
import { compactEvidence } from './aiEvidence.js';
import { median, postComments, postLikes } from './apify.js';
import { marketRules } from './marketScope.js';
import { wellFormed } from './wellFormed.js';

const short = (value, limit = 600) => typeof value === 'string' ? wellFormed(value.slice(0, limit)) : '';
const identity = (value) => short(value, 300).trim().toLocaleLowerCase().replace(/\s+/g, ' ');

export function topicContext(target = {}, report = {}) {
  return {
    target: { name: short(target.name), industry: short(target.industry), location: short(target.location), audienceLanguage: short(target.audienceLanguage), outputLanguage: target.outputLanguage, website: short(target.website, 400) },
    marketOverview: short(report.industryOverview, 2400),
    services: compactEvidence(report.targetAnalysis?.services, 2000),
    swot: compactEvidence(report.swot, 3000),
    instagramEvidence: compactEvidence([report.targetAnalysis, ...(report.competitorAnalysis || []).slice(0, 10)].filter(Boolean).map((item) => ({ name: short(item.name, 160), bestContent: item.instagramAnalytics?.bestContent, contentAnalysis: item.instagramAnalytics?.contentAnalysis })), 3500),
    competitors: (report.competitorAnalysis || report.competitorList || []).slice(0, 15).map((item) => ({ name: short(item.name, 160), services: compactEvidence(item.services, 600) })),
  };
}

const evidenceItem = (item = {}) => ({
  title: short(item.title || item.name, 200),
  text: short(item.text || item.body || item.selftext || item.description || item.caption || item.content, 400),
  url: short(item.url || item.postUrl || item.link || item.webUrl, 500),
  author: short(item.authorName || item.channelName || item.username || item.author, 100),
  likes: numeric(item.likes ?? item.likeCount ?? item.score ?? item.numLikes),
  comments: numeric(item.commentCount ?? item.numComments ?? item.comments),
  views: numeric(item.views ?? item.viewCount),
  ...(item.relativeLikes != null ? { likesVersusPageMedian: item.relativeLikes } : {}),
});
const STRONG = 1.8;
/**
 * Every collected post, ordered by how strongly that page's own audience reacted. Likes are compared with
 * that page's median, so a large page does not drown out a small one.
 */
export function engagingPosts(businesses = [], perBrand = 30) {
  return businesses.flatMap((business) => {
    const posts = (business?.instagramPosts || []).filter((post) => String(post?.caption || '').trim() && post.url);
    const likes = median(posts.map(postLikes).filter((value) => value != null));
    const comments = median(posts.map(postComments).filter((value) => value != null));
    return posts.map((post) => {
      const relativeLikes = likes && postLikes(post) != null ? Number((postLikes(post) / likes).toFixed(1)) : null;
      const relativeComments = comments ? (postComments(post) ?? 0) / comments : 0;
      return { title: business.name, text: post.caption, url: post.url, likes: postLikes(post), comments: postComments(post), relativeLikes, strength: Math.max(relativeLikes ?? 0, relativeComments) };
    }).sort((a, b) => b.strength - a.strength).slice(0, perBrand);
  });
}
const fa = (value) => Number(value).toLocaleString('fa-IR');
// Numbers come from the collected post, never from the model.
const measuredSignal = (post) => ({ signalType: post.relativeLikes >= STRONG ? 'engagement' : 'repetition',
  evidence: `پست ${post.title}: ${post.comments == null ? 'تعداد نظر نامشخص' : `${fa(post.comments)} نظر`}${post.relativeLikes == null ? '؛ تعداد لایک پنهان است' : `؛ لایک آن ${fa(post.relativeLikes)} برابر میانه همان صفحه است`}` });
const strengthOf = (topic) => topic.platformSignals?.some((item) => item.sourceUrl && item.signalType === 'engagement') ? 2 : topic.platformSignals?.some((item) => item.sourceUrl) ? 1 : 0;
const numeric = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;

// Successful units are persisted before the next request starts. A failed unit
// is split, and resuming never repeats an already completed unit.
export async function discoverAudienceTopics({ target, report, platformData, execute, checkpoint, schema, progress = () => {} }) {
  const context = topicContext(target, report);
  const rules = marketRules(target);
  const inputVersion = await fingerprint({ context, platformData, version: 'audience-v4' });
  const root = checkpoint?.chunks || {};
  const chunks = root[`audience-v4:${inputVersion}`] ||= {};
  const save = async (key, value) => {
    chunks[key] = structuredClone(value);
    if (checkpoint) await checkpoint.save();
  };
  const signalGroups = [];
  for (const [platform, payload] of Object.entries(platformData || {})) {
    const items = Array.isArray(payload?.items) ? payload.items : [];
    // Collected posts are sent as short captions, so relevance is judged across
    // all of them without more requests than long documents need.
    const captions = items[0]?.strength != null;
    const size = captions ? 30 : 10;
    const limit = captions ? 8 : 5;
    for (let offset = 0; offset < items.length; offset += size) {
      const key = `audience:v2:evidence:${platform}:${offset}`;
      let signals = chunks[key];
      if (!signals) {
        const evidence = items.slice(offset, offset + size).map(evidenceItem).map(item => captions ? { title: item.title, text: short(item.text, 220), url: item.url, comments: item.comments, likesVersusPageMedian: item.likesVersusPageMedian } : item);
        const label = `بررسی شواهد ${platform}: ${offset + 1} تا ${Math.min(offset + size, items.length)}...`;
        const prompt = `Extract at most ${limit} distinct audience questions or concerns from this evidence. Return JSON only: {"signals":[{"concern":"...","evidence":"...","sourceUrl":"...","platform":"${platform}"}]}. Write in ${target.outputLanguage === 'en' ? 'English' : 'Persian'}. Only cite supplied URLs; do not invent search demand or metrics. ${rules} Prefer concerns that many readers of this market would share; likesVersusPageMedian above 1 means the page's audience reacted more than usual. Industry: ${short(target.industry)}. Evidence: ${JSON.stringify(evidence)}`;
        const result = await execute(label, prompt);
        if (!Array.isArray(result?.signals)) throw new Error(`${label} پاسخ شواهد معتبر نیست؛ ادامه از همین دسته انجام می‌شود.`);
        const urls = new Set(evidence.map((item) => item.url).filter(Boolean));
        signals = result.signals.slice(0, limit).map((signal) => ({ concern: short(signal.concern, 200), evidence: short(signal.evidence, 300), sourceUrl: urls.has(signal.sourceUrl) ? signal.sourceUrl : null, platform }));
        await save(key, signals);
      } else progress(`بازیابی شواهد ذخیره‌شده ${platform}: ${offset + 1}...`);
      signalGroups.push(signals);
    }
  }
  const allowedUrls = new Set(Object.values(platformData || {}).flatMap(payload => (payload.items || []).map(item => evidenceItem(item).url)).filter(Boolean));
  const measured = new Map(Object.values(platformData || {}).flatMap(payload => payload.items || []).filter(item => item.strength != null).map(item => [evidenceItem(item).url, item]));
  const topics = [];
  const generate = async (start, end) => {
    const key = `audience:v2:topics:${start}:${end}`;
    if (chunks[key]) { topics.push(...structuredClone(chunks[key])); progress(`ادامه از موضوع ${topics.length + 1}؛ ${topics.length} موضوع ذخیره شده است.`); return; }
    const middle = Math.floor((start + end) / 2);
    const splitKey = `${key}:split`;
    if (start < end && chunks[splitKey]) {
      await generate(start, middle);
      await generate(middle + 1, end);
      return;
    }
    const label = `کشف موضوعات دغدغه‌محور ${start} تا ${end}...`;
    // Rotate across evidence groups; never embed raw report or scraper trees.
    const groups = Array.from({ length: Math.min(4, signalGroups.length) }, (_, index) => signalGroups[((start - 1) + index) % signalGroups.length]);
    const data = { ...context, signals: groups, previousTopics: topics.map((item) => short(item.topic, 200)) };
    const prompt = `Return valid JSON only in ${target.outputLanguage === 'en' ? 'English' : 'Persian'}. ${rules} Generate exactly ${end - start + 1} distinct evergreen audience concerns, questions or buying decisions for ranks ${start} to ${end}. These must be specific topics, not content formats or entertainment hooks. Do not repeat previousTopics. Each topic needs 3 concrete contentAngles. Use only supplied evidence and URLs; without direct evidence use hypothesis, low confidence and not_observed. Do not invent Google/PAA demand, URLs or metrics. Keep descriptions concise. Data: ${JSON.stringify(data)}. Output: ${schema}`;
    try {
      const result = await execute(label, prompt);
      const generated = Array.isArray(result?.topics) ? result.topics : [];
      const seen = new Set(topics.map((item) => identity(item.topic)));
      if (generated.length !== end - start + 1 || generated.some((item) => { const name = identity(item?.topic); if (!name || seen.has(name)) return true; seen.add(name); return false; })) throw new Error('تعداد یا یکتایی موضوعات معتبر نیست.');
      const batch = generated.map((item, index) => {
        const signals = (item.platformSignals || []).map(signal => allowedUrls.has(signal.sourceUrl) ? { ...signal, ...(measured.has(signal.sourceUrl) ? { platform: 'Instagram', ...measuredSignal(measured.get(signal.sourceUrl)) } : {}) } : { ...signal, sourceUrl: null, evidence: 'not_observed' });
        const observed = signals.some(signal => signal.sourceUrl);
        return { ...item, platformSignals: signals, validationStatus: observed ? 'partially_observed' : 'hypothesis', confidence: observed ? 'medium' : 'low', rank: start + index };
      });
      await save(key, batch);
      topics.push(...batch);
    } catch (error) {
      // Storage failures must not trigger more model calls.
      if (chunks[key] || start === end) throw error;
      progress(`دسته ${start} تا ${end} کامل نشد؛ ادامه با دسته کوچک‌تر...`);
      await save(splitKey, true);
      await generate(start, middle);
      await generate(middle + 1, end);
    }
  };
  for (let start = 1; start <= 50; start += 5) await generate(start, start + 4);
  // Topics backed by a real post come first; unproven ideas follow.
  return topics.sort((a, b) => strengthOf(b) - strengthOf(a) || a.rank - b.rank).map((topic, index) => ({ ...topic, rank: index + 1 }));
}

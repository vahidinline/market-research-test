import { fixedDigitalCriterion, VISUAL_REVIEW_NOTICE } from './socialCriteria.js';
import { recentPosts } from './researchPolicy.js';
import { postComments, postLikes } from './apify.js';
import { ENGAGEMENT_METHOD } from './engagementScoring.js';
import { wellFormed } from './wellFormed.js';
const text = (value, size = 1100) => wellFormed(String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, size));
/**
 * Site text usually opens with the same menu and ends with the same footer.
 * Drop them so the short excerpt shows what each page is about, and keep the
 * end of the first page, where the address and contact details are.
 */
export function pageBodies(pages) {
  const words = pages.map(page => {
    const title = text(page.title, 300), body = text(page.text, 6000);
    return (title && body.startsWith(title) ? body.slice(title.length).trim() : body).split(' ');
  });
  if (words.length < 2) return words.map(list => list.join(' '));
  const shared = fromEnd => {
    let count = 0;
    const at = list => fromEnd ? list[list.length - 1 - count] : list[count];
    while (count < 400 && at(words[1]) && words.slice(1).every(list => at(list) === at(words[1]))) count++;
    return count;
  };
  const head = shared(false), tail = shared(true);
  const same = (list, count, fromEnd) => count > 0 && words[1].length > count && (fromEnd ? list.slice(-count).join(' ') === words[1].slice(-count).join(' ') : list.slice(0, count).join(' ') === words[1].slice(0, count).join(' '));
  return words.map((list, index) => {
    const body = list.slice(same(list, head, false) && list.length > head ? head : 0, same(list, tail, true) && list.length > head + tail ? -tail || undefined : undefined).join(' ');
    if (index) return body;
    const ending = list.slice(-45).join(' ');
    return body.length > 480 ? `${body.slice(0, 480)} … ${ending}` : body;
  });
}
const engagementMetrics = summary => summary?.engagementMethod === ENGAGEMENT_METHOD && summary.engagementRate != null
  ? { engagement: { method: ENGAGEMENT_METHOD, rate: summary.engagementRate, medianLikes: summary.medianLikes, medianComments: summary.medianComments, posts: summary.postsAnalyzed, hiddenLikePosts: summary.hiddenLikePosts } } : {};
// Reach and collaborations are what a market sees of a brand beyond its offer.
export function publicSignals(business = {}) {
  const posts = business.instagramPosts || [];
  if (!posts.length) return {};
  const clean = value => String(value || '').replace(/^@/, '').replace(/[.]+$/, '').toLowerCase();
  const own = clean(business.instagramHandle || business.instagramData?.username);
  const bare = value => value.replace(/[^a-z0-9]/g, '');
  const others = post => [...(post.mentions || []), ...(String(post.caption || '').match(/@[\w.]+/g) || []),
    ...(post.taggedUsers || []).map(user => user?.username), ...(post.coauthorProducers || []).map(user => user?.username)]
    // A second page of the same brand is not a collaboration.
    .map(clean).filter(name => name && (!own || !(bare(name).includes(bare(own)) || (bare(name).length >= 5 && bare(own).includes(bare(name))))));
  const linked = posts.map(others);
  const views = posts.map(post => post.videoPlayCount ?? post.videoViewCount).filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  return { publicSignals: {
    postsReviewed: posts.length, postsWithOtherAccounts: linked.filter(names => names.length).length,
    otherAccounts: [...new Set(linked.flat())].slice(0, 12), paidPartnershipPosts: posts.filter(post => post.paidPartnership === true).length,
    medianVideoViews: views.length ? views[Math.floor(views.length / 2)] : null,
  } };
}
const OFFER_PAGE = /service|product|price|pricing|plan|package|shop|store|course|about|faq|guarantee|portfolio|خدمات|محصول|قیمت|تعرفه|هزینه|پکیج|دوره|فروشگاه|درباره|سوال|سؤال|ضمانت|گارانتی|نمونه.?کار/i;
const decoded = url => { try { return decodeURIComponent(url || ''); } catch { return String(url || ''); } };
export function businessEvidence(business = {}) {
  const entries = []; const seen = new Set();
  const add = (channel, url, content, metrics = null) => {
    const excerpt = text(content, channel === 'instagram' ? 600 : 800); if (!excerpt && !metrics) return;
    const fingerprint = `${channel}|${url}|${excerpt}`; if (seen.has(fingerprint)) return; seen.add(fingerprint);
    entries.push({ id: `e${entries.length + 1}`, channel, url: text(url, 600) || null, excerpt, ...(metrics ? { metrics } : {}) });
  };
  const profile = business.instagramData;
  // A failed lookup carries no facts about the business and is not evidence.
  const emptyFailure = profile?.error && !profile.biography && !profile.fullName && profile.followersCount == null;
  if (profile && !emptyFailure) add('instagram', `https://www.instagram.com/${business.instagramHandle || profile.username}/`, profile.biography || profile.bio || profile.fullName, { followers: profile.followersCount ?? null, posts: profile.postsCount ?? null, ...(profile.externalUrl ? { bioLink: text(profile.externalUrl, 200) } : {}), ...(profile.businessCategoryName || profile.categoryName ? { category: text(profile.businessCategoryName || profile.categoryName, 100) } : {}), ...(profile.isVerified != null ? { verified: Boolean(profile.isVerified) } : {}), ...publicSignals(business), ...engagementMetrics(business.instagramSummary) });
  for (const post of recentPosts(business.instagramPosts)) add('instagram', post.url, post.caption, { likes: postLikes(post), comments: postComments(post), views: post.videoViewCount ?? null, timestamp: post.timestamp ?? null });
  const pages = business.websiteData?.pages || [];
  const bodies = pageBodies(pages.slice(0, 6));
  for (const [index, page] of pages.slice(0, 6).entries()) add('website', page.url || business.website, `${page.title || ''} ${bodies[index]}`);
  if (!pages.length && business.websiteData?.text) add('website', business.website, business.websiteData.text);
  for (const [channel, payload] of Object.entries(business.platformData || {})) for (const item of (payload.items || []).slice(0, 5)) add(channel, item.url || item.postUrl || payload.sourceUrl, item.text || item.description || item.title);
  // The crawler already performs an HTML audit. Keep its measurements available
  // to scoring instead of sending page text and incorrectly treating them as absent.
  const audit = business.websiteData;
  if (audit?.seo && Number.isFinite(audit.seo.overall)) {
    const checks = audit.seo.checks || {};
    add('website', audit.url || business.website,
      'بررسی خودکار HTML وب‌سایت؛ امتیازها و بررسی‌های فنی در metrics ثبت شده‌اند. وجود واژه رزرو یا تماس، آزمون موفق فرم یا رزرو واقعی نیست. این بررسی رتبه واقعی گوگل، سرعت بارگذاری یا نتیجه خدمات را اندازه نمی‌گیرد.',
      { auditType: 'html_checks', seo: audit.seo, httpStatus: audit.status ?? checks.status ?? null,
        bookingKeywordFound: Boolean(audit.hasBooking), contactKeywordFound: Boolean(audit.hasContact),
        mobileViewportFound: Boolean(audit.mobileMeta), interactionTested: false });
  }
  // Pages about the offer beyond the first six. They come last so evidence IDs
  // cited by saved reports keep pointing to the same source.
  const offers = pages.slice(6).filter(page => OFFER_PAGE.test(`${decoded(page.url)} ${page.title || ''}`)).slice(0, 4);
  const offerBodies = offers.length ? pageBodies([pages[0], ...offers]).slice(1) : [];
  for (const [index, page] of offers.entries()) add('website', page.url || business.website, `${page.title || ''} ${offerBodies[index]}`);
  return entries;
}
export function validateEvidenceIds(ids, evidence) {
  const allowed = new Set(evidence.map(item => item.id));
  if (!Array.isArray(ids) || !ids.length || ids.some(id => !allowed.has(id))) throw new Error('ارجاع شاهد ناقص یا خارج از داده‌های ارسالی است.');
  return ids;
}
export function validateIndicatorEvidence(model, evidence) {
  for (const factor of model.factors || []) for (const dependent of factor.dependentVariables || []) for (const criterion of dependent.independentVariables || []) {
    try { if (!fixedDigitalCriterion(criterion)) validateEvidenceIds(criterion.evidenceIds, evidence); }
    catch {
      const sourceHint = factor.id === 'social' && !evidence.some(item => item.channel === 'instagram')
        ? ' هیچ شاهد Instagram در داده‌های جمع‌آوری‌شده وجود ندارد؛ پروفایل معتبر اضافه کنید یا دامنه مدل را بازبینی کنید.' : '';
      throw new Error(`ارجاع شاهد شاخص «${criterion.label || criterion.id}» (${criterion.id}) ناقص یا خارج از داده‌های ارسالی است.${sourceHint}`);
    }
    if (!String(criterion.definition || '').trim() || !String(criterion.reason || '').trim()) throw new Error(`تعریف و دلیل شاخص ${criterion.id} ناقص است.`);
    const levels = criterion.scoring?.rubricLevels;
    const min = criterion.scoring?.min ?? 0; const max = criterion.scoring?.max;
    if (!Array.isArray(levels) || levels.length < 2 || new Set(levels.map(level => level.score)).size !== levels.length || levels.some(level => typeof level.score !== 'number' || level.score < min || level.score > max || !String(level.description || '').trim())) throw new Error(`سطوح امتیاز شاخص ${criterion.id} باید تعریف شوند.`);
  }
  return model;
}
export function sanitizeProfileAnalysis(generated, business) {
  const result = structuredClone(generated);
  const unavailable = VISUAL_REVIEW_NOTICE;
  result.overallScore = null;
  result.instagramAnalytics = { ...(result.instagramAnalytics || {}), ...business.instagramSummary, followers: business.instagramData?.followersCount ?? null, totalPosts: business.instagramData?.postsCount ?? null };
  result.instagramAnalytics.contentAnalysis = { ...(result.instagramAnalytics.contentAnalysis || {}), visualQuality: unavailable, creativity: unavailable, storytelling: unavailable, highlights: unavailable, layout: unavailable };
  result.websiteAnalytics = { ...(result.websiteAnalytics || {}), uxScore: null, mobileFriendly: null, viewportPresent: business.websiteData?.mobileMeta ?? null };
  return result;
}

export function preserveIndicatorIds(previous, repaired) {
  const ids = model => (model?.factors || []).flatMap(factor => (factor.dependentVariables || []).flatMap(dependent => (dependent.independentVariables || []).map(criterion => criterion.id))).filter(Boolean);
  const retained = new Set(ids(repaired));
  if (ids(previous).some(id => !retained.has(id))) throw new Error('اصلاح ساختار نباید شاخص‌های ذخیره‌شده را حذف یا جایگزین کند.');
  return repaired;
}

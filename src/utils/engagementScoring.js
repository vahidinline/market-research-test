// Versioned, opt-in scoring like the website audit: reports approved before
// this rule keep the methodology their operator approved.
export const ENGAGEMENT_METHOD = 'median_visible_likes_plus_comments_over_followers';
const LEVELS = [{ score: 3, from: 1.5 }, { score: 2, from: 0.5 }, { score: 1, from: 0 }];
const fa = value => Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 2 });

export function configureEngagementScoring(factor) {
  factor.engagementScoringVersion = 1;
  for (const group of factor.dependentVariables || []) for (const criterion of group.independentVariables || []) {
    if (criterion.id !== 'engagement_performance') continue;
    criterion.definition = 'میانه لایک‌های قابل مشاهده به‌علاوه میانه نظرها، تقسیم بر تعداد دنبال‌کننده. لایک‌های پنهان کنار گذاشته می‌شوند.';
    criterion.scoring = { ...criterion.scoring, type: 'range', min: 0, max: 3, normalization: 'min-max', rubricLevels: [
      { score: 0, description: 'در پست‌های بررسی‌شده هیچ لایک یا نظری ثبت نشده است.' },
      { score: 1, description: 'کمتر از ۰٫۵ درصد' }, { score: 2, description: 'از ۰٫۵ تا کمتر از ۱٫۵ درصد' }, { score: 3, description: '۱٫۵ درصد یا بیشتر' }] };
  }
  return factor;
}
export function measuredEngagementScore(criterion, evidence) {
  if (criterion.id !== 'engagement_performance') return undefined;
  const entry = evidence?.find(item => item.channel === 'instagram' && item.metrics?.engagement);
  const data = entry?.metrics.engagement;
  if (data?.method !== ENGAGEMENT_METHOD || !Number.isFinite(data.rate)) return { rawScore: null, evidenceIds: [], evidence: 'لایک، نظر یا تعداد دنبال‌کننده کافی در دسترس نبود؛ نرخ تعامل امتیاز نگرفته است.' };
  const rawScore = data.rate === 0 ? 0 : LEVELS.find(level => data.rate >= level.from).score;
  return { rawScore, evidenceIds: [entry.id], evidence: `نرخ تعامل ${fa(data.rate)} درصد است و از میانه لایک‌های قابل مشاهده و نظرها در ${fa(data.posts)} پست به دست آمده است.${data.hiddenLikePosts ? ` لایک ${fa(data.hiddenLikePosts)} پست پنهان بود و حساب نشد.` : ''} صفحه‌های کوچک معمولاً نرخ بالاتری دارند.` };
}

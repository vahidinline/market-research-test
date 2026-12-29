/**
 * Explains why Instagram data is missing, using what the collector returned.
 * A missing sample must never look like "zero posts" or "zero engagement".
 */

/** Scrapers return failures as ordinary dataset rows; those rows are not posts. */
export const isInstagramFailure = (item) => Boolean(item?.error || item?.isRestrictedProfile);

const clean = (value) => [...String(value ?? '').replace(/\s+/g, ' ').trim()].slice(0, 300).join('');

const MESSAGES = {
  no_handle: ['بدون نشانی', 'نشانی اینستاگرام برای این کسب‌وکار ثبت نشده است؛ بنابراین داده‌ای از اینستاگرام درخواست نشد.'],
  age_restricted: ['محدودیت سنی ۱۸+', 'این صفحه در اینستاگرام محدودیت سنی دارد و فقط برای کاربران واردشده بالای ۱۸ سال نمایش داده می‌شود. ابزار جمع‌آوری بدون ورود به حساب کار می‌کند، پس پست‌ها دریافت نشدند و نرخ تعامل قابل محاسبه نیست.'],
  restricted: ['صفحه محدودشده', 'اینستاگرام نمایش عمومی این صفحه را محدود کرده است؛ به همین دلیل پست‌ها دریافت نشدند و نرخ تعامل قابل محاسبه نیست.'],
  private: ['صفحه خصوصی', 'این صفحه خصوصی است و پست‌های آن فقط برای دنبال‌کنندگان تأییدشده نمایش داده می‌شود؛ به همین دلیل نرخ تعامل قابل محاسبه نیست.'],
  not_found: ['صفحه پیدا نشد', 'صفحه‌ای با این نشانی در اینستاگرام پیدا نشد. ممکن است نشانی اشتباه باشد، تغییر کرده باشد یا صفحه حذف شده باشد.'],
  no_public_posts: ['بدون پست عمومی', 'اینستاگرام برای این صفحه هیچ پستی گزارش نکرده است؛ بنابراین محتوایی برای بررسی و محاسبه نرخ تعامل وجود نداشت.'],
  empty_or_private: ['بدون داده عمومی', 'ابزار جمع‌آوری برای این صفحه داده عمومی پیدا نکرد. صفحه ممکن است خالی یا خصوصی باشد؛ ابزار مشخص نکرده کدام‌یک.'],
  failed: ['خطا در دریافت', 'ابزار جمع‌آوری هنگام دریافت پست‌های این صفحه خطا داد؛ به همین دلیل نرخ تعامل قابل محاسبه نیست.'],
  no_response: ['علت نامشخص', 'پستی از این صفحه دریافت نشد و ابزار جمع‌آوری علتی اعلام نکرد؛ بنابراین علت دقیق مشخص نیست.'],
};

function classify(business, failures) {
  const profile = business.instagramData;
  const reason = clean(failures.map(item => item.restrictionReason).find(Boolean));
  const errors = clean([...new Set(failures.flatMap(item => [item.error, item.errorDescription]).filter(value => typeof value === 'string'))].join(' — '));
  if (!String(business.instagramHandle || '').trim()) return ['no_handle', ''];
  if (/\b18\b|years old|\bage\b/i.test(reason)) return ['age_restricted', reason];
  if (reason || failures.some(item => item.isRestrictedProfile)) return ['restricted', reason || errors];
  if (profile?.private || profile?.isPrivate) return ['private', ''];
  if (/empty or private|no_items/i.test(errors)) return ['empty_or_private', errors];
  if (/not[ _-]?found|does(n't| not) exist/i.test(errors)) return ['not_found', errors];
  if (errors) return ['failed', errors];
  // normalizeProfile turns an absent count into 0, so trust only a reported zero.
  if (profile && (profile.raw ? profile.raw.postsCount ?? profile.raw.posts : profile.postsCount) === 0) return ['no_public_posts', ''];
  return ['no_response', ''];
}

/** Returns null when nothing was collected for this business (legacy records). */
export function instagramCollection(business = {}) {
  if (business.instagramCollection?.message) return business.instagramCollection;
  if (business.instagramData === undefined && business.instagramPosts === undefined) return null;
  const posts = business.instagramPosts || [];
  if (posts.some(item => item && !isInstagramFailure(item)) || (business.instagramPosts === undefined && business.instagramSummary?.postsAnalyzed > 0)) return { status: 'collected', label: '', message: '', sourceMessage: '' };
  const [status, sourceMessage] = classify(business, [business.instagramData, ...posts].filter(isInstagramFailure));
  const [label, message] = MESSAGES[status];
  return { status, label, message, sourceMessage };
}

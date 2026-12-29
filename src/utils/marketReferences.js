import { marketCountry } from './marketScope.js';
/**
 * Published figures checked by hand against the linked source. Add a row only
 * after opening its source; the report shows no market figure without one.
 */
const REFERENCES = [
  { country: 'us', language: 'fa', label: 'فارسی یا دری‌زبانان ۵ سال به بالا در آمریکا', value: 570013, margin: 22039, unit: 'نفر', year: 2024, sourceName: 'اداره سرشماری آمریکا، جدول B16001', sourceUrl: 'https://data.census.gov/table/ACSDT1Y2024.B16001', checkedAt: '2026-12-29' },
  { country: 'us', language: 'fa', label: 'از این گروه، کسانی که انگلیسی را کمتر از «خیلی خوب» صحبت می‌کنند', value: 213566, unit: 'نفر', year: 2024, sourceName: 'اداره سرشماری آمریکا، جدول B16001', sourceUrl: 'https://data.census.gov/table/ACSDT1Y2024.B16001', checkedAt: '2026-12-29' },
  { country: 'us', language: 'fa', place: /houston|texas|هیوستون|تگزاس/i, label: 'فارسی یا دری‌زبانان کلان‌شهر هیوستون', value: 19063, margin: 4149, unit: 'نفر', year: 2024, sourceName: 'اداره سرشماری آمریکا، جدول B16001', sourceUrl: 'https://data.census.gov/table/ACSDT1Y2024.B16001', checkedAt: '2026-12-29' },
  { country: 'us', language: 'fa', label: 'فارسی یا دری‌زبانان کلان‌شهر لس‌آنجلس', value: 124846, margin: 11249, unit: 'نفر', year: 2024, sourceName: 'اداره سرشماری آمریکا، جدول B16001', sourceUrl: 'https://data.census.gov/table/ACSDT1Y2024.B16001', checkedAt: '2026-12-29' },
  { country: 'us', language: 'fa', label: 'فارسی یا دری‌زبانان کلان‌شهر واشنگتن', value: 44796, margin: 5893, unit: 'نفر', year: 2024, sourceName: 'اداره سرشماری آمریکا، جدول B16001', sourceUrl: 'https://data.census.gov/table/ACSDT1Y2024.B16001', checkedAt: '2026-12-29' },
  ...['us', 'ca'].flatMap(country => [
    { country, industry: /کوچ|coach/i, label: 'میانگین نرخ هر ساعت کوچینگ در آمریکای شمالی', value: 297, unit: 'دلار', year: 2025, sourceName: 'مطالعه جهانی کوچینگ ICF', sourceUrl: 'https://icahq.com/icf/2025-global-coaching-study-final-report.pdf', checkedAt: '2026-12-29' },
    { country, industry: /کوچ|coach/i, label: 'میانگین مراجع فعال هر کوچ در آمریکای شمالی', value: 14, unit: 'نفر', year: 2025, sourceName: 'مطالعه جهانی کوچینگ ICF', sourceUrl: 'https://icahq.com/icf/2025-global-coaching-study-final-report.pdf', checkedAt: '2026-12-29' },
    { country, industry: /کوچ|coach/i, label: 'تعداد کوچ‌های فعال در آمریکای شمالی', value: 44270, unit: 'نفر', year: 2025, sourceName: 'مطالعه جهانی کوچینگ ICF', sourceUrl: 'https://icahq.com/icf/2025-global-coaching-study-final-report.pdf', checkedAt: '2026-12-29' },
  ]),
];
const SHARE_REASON = 'سهم بازار محاسبه نشده است، چون فروش یا تعداد مشتری رقبا منتشر نشده و هر درصدی حدس خواهد بود.';

export function marketContext(target = {}) {
  const country = marketCountry(target);
  const industry = `${target.industry || ''} ${target.category || ''}`;
  const facts = REFERENCES.filter(item => item.country === country
    && (!item.language || item.language === target.audienceLanguage)
    && (!item.industry || item.industry.test(industry))
    && (!item.place || item.place.test(target.location || '') || countryWide(target.location)))
    .map(({ country: _country, language: _language, industry: _industry, place: _place, ...fact }, index) => ({ id: `market:e${index + 1}`, ...fact }));
  return { version: 1, marketShareEstimated: false, reason: SHARE_REASON, facts,
    note: facts.length ? 'ارقام از منبع منتشرشده آمده‌اند و اندازه مخاطب یا معیار بازار را نشان می‌دهند، نه تعداد مشتری قطعی.' : 'برای این بازار و صنعت، رقم بررسی‌شده‌ای در مرجع سیستم ثبت نشده است؛ عددی حدس زده نشد.' };
}
const countryWide = location => /^(?:usa?|united states|america|آمریکا|امریکا|ایالات متحده(?: آمریکا)?)$/i.test(String(location || '').trim());

export const marketEvidence = context => (context?.facts || []).map(fact => ({ id: fact.id, business: 'داده عمومی بازار', channel: 'public_source', url: fact.sourceUrl,
  excerpt: `${fact.label}: ${fact.value.toLocaleString('en-US')} ${fact.unit}${fact.margin ? ` (خطا ±${fact.margin.toLocaleString('en-US')})` : ''}؛ ${fact.sourceName}، ${fact.year}.` }));

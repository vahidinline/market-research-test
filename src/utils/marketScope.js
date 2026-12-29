/** One definition of the market under research, shared by discovery, filtering and prompts. */
const COUNTRIES = [
  { code: 'ir', name: 'ایران', words: 'iran|tehran|isfahan|mashhad|shiraz|tabriz|karaj|ایران|تهران|اصفهان|مشهد|شیراز|تبریز|کرج|اهواز|رشت|یزد|کرمان' },
  { code: 'us', name: 'آمریکا', words: 'usa|u\\.s\\.a?\\.?|united states|america|houston|dallas|austin|texas|california|los angeles|san diego|san francisco|irvine|new york|washington|virginia|maryland|chicago|seattle|atlanta|florida|آمریکا|امریکا|ایالات متحده|هیوستون|تگزاس|کالیفرنیا|لس ?آنجلس|نیویورک|واشنگتن', pattern: /,\s*[A-Z]{2}\s+\d{5}\b|^US$/ },
  { code: 'ca', name: 'کانادا', words: 'canada|toronto|vancouver|montreal|ottawa|calgary|ontario|british columbia|quebec|کانادا|تورنتو|ونکوور|مونترال|انتاریو', pattern: /\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/ },
  { code: 'gb', name: 'بریتانیا', words: 'uk|united kingdom|england|scotland|london|manchester|انگلیس|انگلستان|بریتانیا|لندن|منچستر' },
  { code: 'de', name: 'آلمان', words: 'germany|deutschland|berlin|hamburg|munich|münchen|frankfurt|cologne|köln|آلمان|برلین|هامبورگ|مونیخ|فرانکفورت' },
  { code: 'fr', name: 'فرانسه', words: 'france|paris|فرانسه|پاریس' },
  { code: 'nl', name: 'هلند', words: 'netherlands|amsterdam|rotterdam|هلند|آمستردام' },
  { code: 'se', name: 'سوئد', words: 'sweden|stockholm|gothenburg|سوئد|استکهلم' },
  { code: 'at', name: 'اتریش', words: 'austria|vienna|wien|اتریش|وین' },
  { code: 'au', name: 'استرالیا', words: 'australia|sydney|melbourne|brisbane|استرالیا|سیدنی|ملبورن' },
  { code: 'ae', name: 'امارات', words: 'uae|united arab emirates|dubai|abu dhabi|امارات|دبی|ابوظبی' },
  { code: 'tr', name: 'ترکیه', words: 'turkey|türkiye|istanbul|ankara|antalya|ترکیه|استانبول|آنکارا|آنتالیا' },
].map(item => ({ ...item, regex: new RegExp(`(?<![\\p{L}\\p{N}])(?:${item.words})(?![\\p{L}\\p{N}])`, 'iu') }));
const LANGUAGES = { fa: 'فارسی', en: 'انگلیسی', ar: 'عربی', tr: 'ترکی', de: 'آلمانی', fr: 'فرانسوی' };
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();

export const isGlobalLocation = value => /کل دنیا|سراسر دنیا|بین.?المللی|جهانی|global|worldwide|international/i.test(clean(value));
export function countriesIn(value) {
  // «ایرانیان آمریکا» names an audience in America, not a place in Iran: word boundaries keep them apart.
  const text = clean(value).replace(/\u200c/g, ' ');
  return COUNTRIES.filter(item => item.regex.test(text) || item.pattern?.test(text)).map(item => item.code);
}
/** The single country under research, or '' for global, regional and multi-country scopes. */
export function marketCountry(target = {}) {
  if (isGlobalLocation(target.location)) return '';
  const codes = countriesIn(target.location);
  return codes.length === 1 ? codes[0] : '';
}
export function marketLabel(target = {}) {
  const audience = LANGUAGES[target.audienceLanguage];
  const place = clean(target.location) && !isGlobalLocation(target.location) ? clean(target.location) : 'بدون محدودیت جغرافیایی';
  return `${place}${audience ? `؛ مخاطب ${audience}‌زبان` : ''}`;
}
/** Shared instruction so no stage silently assumes a default country. */
export function marketRules(target = {}) {
  const codes = countriesIn(target.location);
  const outsideIran = codes.length > 0 && !codes.includes('ir');
  return `بازار این پژوهش: «${marketLabel(target)}». همه تحلیل‌ها، فرصت‌ها، تهدیدها، قیمت‌ها و پیشنهادها باید برای همین بازار باشد.${outsideIran ? ' این بازار ایران نیست؛ شرایط، قانون، مجوز، درگاه پرداخت یا رفتار بازار داخل ایران را به آن نسبت نده. فارسی بودن زبان مخاطب به معنی حضور او در ایران نیست.' : ''} اگر شاهدی از خدمت‌رسانی یک برند به این بازار نیست، همین را بگو و حدس نزن.`;
}
export function isWithinGeographicScope(business, target = {}) {
  if (!clean(target.location) || isGlobalLocation(target.location)) return true;
  const scope = countriesIn(target.location);
  if (!scope.length) return true;
  const found = countriesIn(business.location);
  if (found.length) return found.some(code => scope.includes(code));
  // Without an address, a national domain is the only reliable signal.
  let host = '';
  try { host = new URL(/^https?:/i.test(business.website) ? business.website : `https://${business.website}`).hostname; } catch { /* no website */ }
  return !(host.endsWith('.ir') && !scope.includes('ir'));
}

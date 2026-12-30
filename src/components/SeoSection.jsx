import { useState } from 'react';
import { failedChecks, PASSED } from '../utils/seoAudit.js';

const fa = value => Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 1 });
const score = value => value == null ? '—' : fa(value);
const percent = value => `${fa(Math.round(value * 100))}٪`;
const seconds = ms => `${fa(ms / 1000)} ثانیه`;
const readable = url => { try { const { hostname, pathname } = new URL(url); return hostname.replace(/^www\./, '') + decodeURI(pathname); } catch { return url; } };
const priority = weight => weight >= 3 ? ['high', 'مهم'] : weight === 2 ? ['medium', 'متوسط'] : ['low', 'کم'];
// A brand without a working site has no SEO at all; a site that only refuses our reader may be fine.
const scoresZero = audit => ['no_website', 'unreachable'].includes(audit?.status);
const missing = audit => audit?.status === 'no_website' ? 'وب‌سایت ندارد؛ نمره SEO صفر.'
  : audit?.status === 'blocked' ? `سایت اجازه بررسی خودکار نداد${audit.httpStatus ? ` (کد ${fa(audit.httpStatus)})` : ''}؛ این به معنی ضعف SEO نیست.`
    : `سایت هنگام بررسی باز نشد${audit?.httpStatus ? ` (کد ${fa(audit.httpStatus)})` : ''}؛ نمره SEO صفر.`;
const External = ({ url, children }) => <a href={url} target="_blank" rel="noreferrer" dir="ltr">{children || readable(url)}</a>;

function Speed({ audit }) {
  const speed = audit.pagespeed;
  if (speed?.status !== 'measured') return <p className="rd-empty">{speed?.status === 'failed' ? 'گوگل برای سرعت این سایت پاسخی نداد.' : 'سرعت موبایل سنجیده نشد؛ کلید رایگان Google PageSpeed در سرور تنظیم نشده است.'}</p>;
  const items = (lab, prefix) => [
    ['نمایش محتوای اصلی (LCP)', lab.lcpMs, seconds, 2500, 4000],
    ['پاسخ به لمس (INP)', lab.inpMs, value => `${fa(value)} میلی‌ثانیه`, 200, 500],
    ['انتظار برای پاسخ (TBT)', lab.tbtMs, value => `${fa(Math.round(value))} میلی‌ثانیه`, 200, 600],
    ['جابه‌جایی صفحه (CLS)', lab.cls, value => Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 2 }), 0.1, 0.25],
  ].filter(([, value]) => value != null).map(([label, value, format, good, poor]) => { const [level, text] = value <= good ? ['good', 'خوب'] : value <= poor ? ['medium', 'نیاز به بهبود'] : ['high', 'ضعیف'];
    return <div key={prefix + label}><dt>{label}</dt><dd>{format(value)} <small className={`seo-priority ${level}`}>{text}</small></dd></div>; });
  return <>
    <p>امتیاز سرعت موبایل: <b>{fa(speed.performance)} از ۱۰۰</b></p>
    <h4>آزمایش گوگل روی گوشی متوسط</h4><dl className="seo-facts">{items(speed, 'lab')}</dl>
    {speed.field && <><h4>کاربران واقعی در ۲۸ روز گذشته{speed.field.scope === 'site' ? ' (کل سایت)' : ''}</h4><dl className="seo-facts">{items(speed.field, 'field')}</dl></>}
    {!speed.field && <p className="seo-note">تعداد کاربران این سایت برای آمار واقعی گوگل کافی نیست.</p>}
    {speed.fixes.length > 0 && <><h4>برای سریع‌تر شدن</h4><ul className="seo-others">{speed.fixes.map(fix => <li key={fix}>{fix}</li>)}</ul></>}
    <p className="seo-note">فقط صفحه اصلی سنجیده شده و امتیاز آزمایشی گوگل در هر بار اجرا کمی تغییر می‌کند.</p>
  </>;
}

function Site({ site }) {
  const { audit } = site;
  if (audit?.status !== 'audited') return <p className="rd-empty">{missing(audit)}</p>;
  const problems = failedChecks(audit), passed = audit.checks.filter(check => check.passed != null && check.passed >= PASSED), unknown = audit.checks.filter(check => check.passed == null);
  return <>
    <div className="seo-summary">
      <div><span>امتیاز کلی</span><strong>{score(audit.scores.overall)}</strong></div>
      <div><span>فنی</span><strong>{score(audit.scores.technical)}</strong></div>
      <div><span>محتوا و صفحه‌ها</span><strong>{score(audit.scores.content)}</strong></div>
      <div><span>صفحه بررسی‌شده</span><strong>{score(audit.pagesRead)}</strong></div>
    </div>
    {audit.limited && <p className="rd-ig-reason">سایت خیلی کند پاسخ داد و فقط {fa(audit.pagesRead)} صفحه خوانده شد؛ برای مقایسه منصفانه با بقیه، امتیاز داده نشده است. موارد زیر فقط درباره همین صفحه‌هاست.</p>}
    {audit.scriptRendered && <p className="rd-ig-reason">متن این سایت با JavaScript ساخته می‌شود؛ بخشی از محتوا در این بررسی دیده نشده و طول متن امتیاز نگرفته است.</p>}
    <h3>{problems.length ? 'مواردی که باید اصلاح شوند' : 'در موارد سنجیده‌شده مشکل مهمی دیده نشد'}</h3>
    <div className="seo-problems">{problems.map(check => { const [level, label] = priority(check.weight); return <article key={check.id}>
      <header><b className={`seo-priority ${level}`}>{label}</b><strong>{check.label}</strong><span>{check.id === 'mobile_speed' ? `${fa(audit.pagespeed.performance)} از ۱۰۰` : `${percent(check.passed)} رعایت شده`}</span></header>
      <p>{check.why}</p><p><b>راه‌حل:</b> {check.fix}</p>
      {check.affected.length > 0 && <details><summary>{fa(check.affectedCount)} نشانی</summary><ul>{check.affected.map(url => <li key={url}><External url={url} /></li>)}</ul>{check.affectedCount > check.affected.length && <small>{fa(check.affected.length)} مورد اول نمایش داده شده است.</small>}</details>}
    </article>; })}</div>
    {passed.length > 0 && <><h3>رعایت شده</h3><div className="seo-checks">{passed.map(check => <span key={check.id}>✓ {check.label}</span>)}</div></>}
    {unknown.length > 0 && <p className="seo-note">سنجیده نشد: {unknown.map(check => check.label).join('، ')}</p>}
    <h3>سرعت</h3>
    <Speed audit={audit} />
  </>;
}

// Broken pages and bare addresses are no titles.
const usefulTitle = title => /\p{L}{2}/u.test(title) && !/^https?:/i.test(title) ? ` — ${title}` : '';
function OtherSites({ title, note, sites }) {
  if (!sites.length) return null;
  return <><h3>{title}</h3><p>{note}</p><ul className="seo-others">{sites.map(site => <li key={site.host}><External url={site.url}>{site.host}</External>{usefulTitle(site.title)} <small>({fa(site.terms.length)} عبارت، بهترین رتبه {fa(site.best)})</small></li>)}</ul></>;
}

function Rankings({ visibility }) {
  if (visibility?.status !== 'measured') return <p className="rd-empty">{visibility?.reason || 'رتبه گوگل اندازه‌گیری نشده است.'}</p>;
  const names = visibility.terms[0].positions.map(item => item.name);
  const videos = visibility.terms.filter(item => item.videoResults > item.resultsSeen / 2);
  return <>
    <div className="rd-table"><table className="seo-table"><thead><tr><th>عبارت جست‌وجو</th>{names.map(name => <th key={name}>{name}</th>)}<th>نتیجه اول</th></tr></thead>
      <tbody>{visibility.terms.map(item => <tr key={item.term}><td>{item.term}</td>{item.positions.map(row => <td key={row.name}>{row.position ? <External url={row.url}>{fa(row.position)}</External> : 'دیده نشد'}</td>)}<td>{item.leader && <External url={item.leader.url}>{item.leader.host}</External>}</td></tr>)}</tbody></table></div>
    <p className="seo-note">«دیده نشد» یعنی برند در نتایج صفحه اول این جست‌وجو نبود. رتبه با زمان، شهر و سابقه کاربر تغییر می‌کند.</p>
    {videos.length > 0 && <p>در {videos.map(item => `«${item.term}»`).join(' و ')} بیشتر نتیجه‌ها ویدئو است؛ برای این موضوع‌ها ویدئوی یوتیوب احتمالاً بیشتر از صفحه متنی دیده می‌شود.</p>}
    <OtherSites title="سایت‌های معرفی متخصص و کسب‌وکار" note="این‌ها رقیب نیستند؛ اگر شرایطشان با خدمت شما جور است، ثبت شدن در آن‌ها راهی برای دیده شدن در همین جست‌وجوهاست." sites={visibility.otherSites.filter(site => site.kind === 'directory')} />
    <OtherSites title="سایت‌های دیگری که دیده شدند" note="برای یافتن رقیب تازه از این فهرست کمک بگیرید؛ رقیب بودن آن‌ها تأیید نشده است." sites={visibility.otherSites.filter(site => site.kind !== 'directory')} />
  </>;
}

export default function SeoSection({ seo, onRefresh }) {
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState({ busy: false, text: '', error: '' });
  const refresh = async () => {
    setStatus({ busy: true, text: 'آماده‌سازی…', error: '' });
    try { await onRefresh(text => setStatus({ busy: true, text, error: '' })); setSelected(0); setStatus({ busy: false, text: 'بررسی SEO به‌روز و ذخیره شد.', error: '' }); }
    catch (error) { setStatus({ busy: false, text: '', error: error.message || 'بررسی SEO ناموفق بود.' }); }
  };
  const site = seo?.sites?.[selected] || seo?.sites?.[0];
  return <div className="rd-grid seo-section">
    <section className="rd-panel rd-span-2">
      <header><span>SEO OVERVIEW</span><h2>مقایسه SEO</h2></header>
      {onRefresh && <button type="button" className="seo-refresh" onClick={refresh} disabled={status.busy}>{status.busy ? 'در حال بررسی…' : seo ? 'بررسی دوباره SEO' : 'اجرای بررسی SEO'}</button>}
      {onRefresh && <p className="seo-note">جست‌وجوی گوگل با Apify انجام می‌شود و هر بررسی هزینه کمی دارد.</p>}
      {status.text && <p role="status">{status.text}</p>}
      {status.error && <p role="alert" className="presentation-error">{status.error}</p>}
      {!seo ? <p className="rd-empty">بررسی کامل SEO برای این گزارش هنوز اجرا نشده است.</p>
        : <div className="rd-table"><table className="seo-table"><thead><tr><th>کسب‌وکار</th><th>کلی</th><th>فنی</th><th>محتوا</th><th>سرعت موبایل</th><th>لینک خراب</th><th>صفحه خوانده‌شده</th><th>صفحه در نقشه سایت</th></tr></thead>
          <tbody>{seo.sites.map(({ name, isTarget, audit }) => <tr key={name}><td>{isTarget ? 'هدف · ' : ''}{name}</td>{audit?.status === 'audited'
            ? <><td>{score(audit.scores.overall)}</td><td>{score(audit.scores.technical)}</td><td>{score(audit.scores.content)}</td><td>{audit.pagespeed?.performance == null ? 'سنجیده نشد' : fa(audit.pagespeed.performance)}</td><td>{fa(audit.brokenLinks.length)} از {fa(audit.linksChecked)}</td><td>{fa(audit.pagesRead)}</td><td>{audit.sitemapUrls ? fa(audit.sitemapUrls) : 'پیدا نشد'}</td></>
            : scoresZero(audit) ? <><td>{fa(0)}</td><td>{fa(0)}</td><td>{fa(0)}</td><td colSpan={4}>{missing(audit)}</td></>
              : <td colSpan={7}>{missing(audit)}</td>}</tr>)}</tbody></table></div>}
      {seo && <p className="seo-note">امتیاز، میانگین وزنی همان مواردی است که سنجیده شده‌اند؛ تا ۲۰ صفحه از هر سایت خوانده می‌شود. این امتیاز رتبه گوگل را پیش‌بینی نمی‌کند. بک‌لینک و میزان جست‌وجوی ماهانه به منبع پولی نیاز دارند و سنجیده نشده‌اند.</p>}
    </section>
    {seo && <section className="rd-panel rd-span-2">
      <header><span>SITE AUDIT</span><h2>بررسی هر سایت</h2></header>
      <div className="rd-subtabs">{seo.sites.map((item, index) => <button key={item.name} type="button" className={index === selected ? 'active' : ''} onClick={() => setSelected(index)}>{item.name}</button>)}</div>
      <Site site={site} />
    </section>}
    {seo && <section className="rd-panel rd-span-2"><header><span>GOOGLE</span><h2>جایگاه در جست‌وجوی گوگل</h2></header><Rankings visibility={seo.visibility} /></section>}
    {seo && <section className="rd-panel rd-span-2"><header><span>CONTENT GAP</span><h2>موضوعاتی که سایت رقبا پوشش داده است</h2></header>
      {seo.keywordGap.length ? <><p>این عبارت‌ها در عنوان و تیتر چند صفحه رقبا هست{seo.sites[0].audit?.status === 'audited' ? ' و در صفحه‌های بررسی‌شده هدف دیده نشد' : '. سایت هدف بررسی نشده است؛ از این فهرست برای انتخاب صفحه‌های سایت کمک بگیرید'}.</p><div className="seo-checks">{seo.keywordGap.map(item => <span key={item.phrase} dir="auto" title={`${item.usedBy.join('، ')} · ${fa(item.pages)} صفحه`}>{item.phrase} · {fa(item.pages)}</span>)}</div></> : <p className="seo-note">در صفحه‌های خوانده‌شده موضوع مشترکی برای مقایسه پیدا نشد.</p>}
    </section>}
  </div>;
}

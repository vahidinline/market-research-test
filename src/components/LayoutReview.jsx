import { useState } from 'react';
import { HARMONY_LABELS, LAYOUT_LABELS, patternLabel } from '../utils/instagramLayout.js';
import { VISUAL_ASPECTS } from '../utils/visualQuality.js';

const fa = value => Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 2 });
const rowsText = rows => `ردیف ${rows.map(fa).join('، ')}`;
const score = value => value == null ? '—' : Number(value).toLocaleString('fa-IR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Changes({ proposal, busy, onSave, onCancel }) {
  const reviewed = proposal.layoutReviews.reviews.filter(item => item.status === 'reviewed' && !item.retryNote).length;
  return <section aria-label="تغییر امتیازها پیش از ذخیره">
    <h3>تغییر امتیازها پیش از ذخیره</h3>
    <p>{fa(reviewed)} صفحه از {fa(proposal.layoutReviews.reviews.length)} صفحه بررسی شد. هنوز چیزی ذخیره نشده است.</p>
    <div className="rd-table"><table className="seo-table"><thead><tr><th>برند</th><th>کیفیت بصری (از ۳)</th><th>سوشال: قبل ← بعد</th><th>امتیاز کل: قبل ← بعد</th><th>پوشش شواهد</th></tr></thead>
      <tbody>{proposal.changes.map(item => <tr key={item.name}><td>{item.isTarget ? 'هدف · ' : ''}{item.name}</td><td>{item.visual == null ? '—' : fa(item.visual)}</td><td>{score(item.socialBefore)} ← {score(item.socialAfter)}</td><td>{score(item.before)} ← {score(item.after)}</td><td>{item.coverage == null ? '—' : `${fa(Math.round(item.coverage * 100))}٪`}</td></tr>)}</tbody></table></div>
    <p className="seo-note">با ذخیره، جدول CPM و نقشه جایگاه به‌روز می‌شوند. متن تحلیل‌ها و پیشنهادها دوباره نوشته نمی‌شود.</p>
    <div className="rd-subtabs"><button type="button" className="active" disabled={busy} onClick={onSave}>ذخیره در گزارش</button><button type="button" disabled={busy} onClick={onCancel}>انصراف</button></div>
  </section>;
}

export default function LayoutReview({ review, onRefresh, onSave }) {
  const [status, setStatus] = useState({ busy: false, text: '', error: '' });
  const [proposal, setProposal] = useState(null);
  const run = async (operation, failure) => {
    setStatus({ busy: true, text: 'آماده‌سازی…', error: '' });
    try { setStatus({ busy: false, text: await operation(text => setStatus({ busy: true, text, error: '' })), error: '' }); }
    catch (error) { setStatus({ busy: false, text: '', error: error.message || failure }); }
  };
  const refresh = () => run(async progress => { setProposal(null); setProposal(await onRefresh(progress)); return ''; }, 'بررسی ناموفق بود.');
  const save = () => run(async progress => { progress('در حال ذخیره…'); await onSave(proposal.layoutReviews); setProposal(null); return 'نتیجه و امتیازهای تازه ذخیره شد.'; }, 'ذخیره ناموفق بود.');
  const quality = review?.visualQuality;
  return <>
    {onRefresh && <><button type="button" className="seo-refresh" onClick={refresh} disabled={status.busy}>{status.busy ? 'در حال انجام…' : 'بررسی لایوت و کیفیت بصری همه برندها'}</button>
      <p className="seo-note">عکس پست‌ها به مدل انتخاب‌شده فرستاده می‌شود و کمی هزینه مدل دارد. Apify دوباره اجرا نمی‌شود. پیش از ذخیره، تغییر امتیازها را می‌بینید.</p></>}
    {status.text && <p role="status">{status.text}</p>}
    {status.error && <p role="alert" className="presentation-error">{status.error}</p>}
    {proposal && <Changes proposal={proposal} busy={status.busy} onSave={save} onCancel={() => setProposal(null)} />}
    {review?.status === 'reviewed' ? <div className="layout-review">
      <img src={`data:image/jpeg;base64,${review.preview}`} alt={`بازسازی شبکه پست‌های ${review.name}`} />
      <div>
        <h3>{LAYOUT_LABELS[review.verdict]}{review.verdict !== 'no' && ` · ${patternLabel(review.pattern)}`}</h3>
        <p>{review.summary}</p>
        <p><b>پایبندی به الگو:</b> {fa(review.consistentRows.length)} ردیف از {fa(review.rows)} ردیف</p>
        {review.harmony ? <><h3>{HARMONY_LABELS[review.harmony.verdict]}</h3>
          <p>{review.harmony.summary}</p>
          <p><b>ردیف‌های هماهنگ:</b> {fa(review.harmony.rows.length)} ردیف از {fa(review.rows)} ردیف</p></>
          : <p className="rd-ig-reason">این نتیجه با روش قبلی به دست آمده و هماهنگی رنگ و قالب را جدا نسنجیده است؛ بررسی را دوباره اجرا کنید.</p>}
        <ul>{review.observations.map(item => <li key={item.text}><b>{rowsText(item.rows)}:</b> {item.text}</li>)}</ul>
        {quality?.status === 'scored' ? <><h3>کیفیت بصری</h3><ul>{Object.entries(quality.aspects).map(([id, item]) => <li key={id}><b>{VISUAL_ASPECTS[id]}: {fa(item.score)} از ۳</b> — {item.note}</li>)}</ul></>
          : quality?.reason && <p className="seo-note">کیفیت بصری: {quality.reason}</p>}
        <p className="seo-note">این تصویر از کاور {fa(review.postsReviewed)} پست بازسازی شده و ممکن است با برش یا ترتیب صفحه واقعی کمی فرق کند. نتیجه‌ها برداشت مدل‌اند. فقط کیفیت بصری در امتیاز CPM اثر دارد؛ چیدمان و هماهنگی اثری ندارند.</p>
        {review.retryNote && <p className="seo-note">بررسی تازه انجام نشد و نتیجه قبلی مانده است: {review.retryNote}</p>}
      </div>
    </div> : <p className="rd-empty">{review?.reason || 'لایوت این صفحه هنوز بررسی نشده است.'}</p>}
  </>;
}

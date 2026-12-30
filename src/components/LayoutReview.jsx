import { useState } from 'react';
import { HARMONY_LABELS } from '../utils/instagramLayout.js';
import { categoryLabel, HIGHLIGHT_LABELS, ISSUE_LABELS, missingTitles } from '../utils/instagramHighlights.js';
import { VISUAL_ASPECTS } from '../utils/visualQuality.js';

const fa = value => Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 2 });
const score = value => value == null ? '—' : Number(value).toLocaleString('fa-IR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Changes({ proposal, busy, onSave, onCancel }) {
  const reviewed = proposal.layoutReviews.reviews.filter(item => item.status === 'reviewed' && !item.retryNote).length;
  return <section aria-label="تغییر امتیازها پیش از ذخیره">
    <h3>تغییر امتیازها پیش از ذخیره</h3>
    <p>{fa(reviewed)} صفحه از {fa(proposal.layoutReviews.reviews.length)} صفحه از نظر ظاهر و {fa(proposal.layoutReviews.reviews.filter(item => ['reviewed', 'none'].includes(item.highlights?.status)).length)} صفحه از نظر هایلایت بررسی شد. هنوز چیزی ذخیره نشده است.</p>
    <div className="rd-table"><table className="seo-table"><thead><tr><th>برند</th><th>کیفیت بصری (از ۳)</th><th>سوشال: قبل ← بعد</th><th>امتیاز کل: قبل ← بعد</th><th>پوشش شواهد</th></tr></thead>
      <tbody>{proposal.changes.map(item => <tr key={item.name}><td>{item.isTarget ? 'هدف · ' : ''}{item.name}</td><td>{item.visual == null ? '—' : fa(item.visual)}</td><td>{score(item.socialBefore)} ← {score(item.socialAfter)}</td><td>{score(item.before)} ← {score(item.after)}</td><td>{item.coverage == null ? '—' : `${fa(Math.round(item.coverage * 100))}٪`}</td></tr>)}</tbody></table></div>
    <p className="seo-note">با ذخیره، جدول CPM و نقشه جایگاه به‌روز می‌شوند. متن تحلیل‌ها و پیشنهادها دوباره نوشته نمی‌شود.</p>
    <div className="rd-subtabs"><button type="button" className="active" disabled={busy} onClick={onSave}>ذخیره در گزارش</button><button type="button" disabled={busy} onClick={onCancel}>انصراف</button></div>
  </section>;
}

function Highlights({ data }) {
  if (data?.status !== 'reviewed') return <><h3>هایلایت‌ها</h3><p className="rd-empty">{data?.reason || 'عنوان هایلایت‌های این صفحه هنوز بررسی نشده است.'}</p></>;
  return <>
    <h3>{HIGHLIGHT_LABELS[data.verdict]}</h3>
    <p>{data.summary}</p>
    <p><b>عنوان‌های گویا:</b> {fa(data.standard)} از {fa(data.items.length)}</p>
    <div className="rd-table"><table className="seo-table"><thead><tr><th>ترتیب</th><th>عنوان</th><th>موضوع</th><th>وضعیت</th></tr></thead>
      <tbody>{data.items.map((item, i) => <tr key={i}><td>{fa(i + 1)}</td><td dir="auto">{item.title || '—'}</td><td>{categoryLabel(item.category)}</td><td>{item.issues.map(issue => ISSUE_LABELS[issue]).join('، ') || 'مناسب'}</td></tr>)}</tbody></table></div>
    {data.missing.length > 0 && <p><b>موضوع‌هایی که در عنوان‌ها دیده نشد:</b> {missingTitles(data).join('، ')}</p>}
    <p><b>ترتیب:</b> {data.front >= 2 ? 'موضوع‌های اصلی در چهار هایلایت اول آمده‌اند.' : 'بهتر است معرفی، خدمات، نظر مراجعان و راه تماس در چهار هایلایت اول باشند.'}</p>
    <p className="seo-note">فقط عنوان‌ها و ترتیبی که ابزار جمع‌آوری برگردانده بررسی شده‌اند؛ کاور و استوری‌های داخل هایلایت دیده نشده‌اند. این نتیجه در امتیاز CPM اثر ندارد.</p>
  </>;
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
    {onRefresh && <><button type="button" className="seo-refresh" onClick={refresh} disabled={status.busy}>{status.busy ? 'در حال انجام…' : 'بررسی هایلایت و ظاهر همه برندها'}</button>
      <p className="seo-note">عکس پست‌ها به مدل انتخاب‌شده فرستاده می‌شود و کمی هزینه مدل دارد؛ هماهنگی ظاهر هر صفحه سه بار سنجیده و رأی اکثریت ثبت می‌شود. عنوان هایلایت‌ها با Apify گرفته می‌شود؛ حدود ۱ سنت برای هر صفحه و تا چند روز از نتیجه ذخیره‌شده استفاده می‌شود. پیش از ذخیره، تغییر امتیازها را می‌بینید.</p></>}
    {status.text && <p role="status">{status.text}</p>}
    {status.error && <p role="alert" className="presentation-error">{status.error}</p>}
    {proposal && <Changes proposal={proposal} busy={status.busy} onSave={save} onCancel={() => setProposal(null)} />}
    <Highlights data={review?.highlights} />
    {review?.status === 'reviewed' ? <div className="layout-review">
      <img src={`data:image/jpeg;base64,${review.preview}`} alt={`بازسازی شبکه پست‌های ${review.name}`} />
      <div>
        {review.harmony ? <><h3>{HARMONY_LABELS[review.harmony.verdict]}</h3>
          <p>{review.harmony.summary}</p>
          <p><b>ردیف‌های هماهنگ:</b> {fa(review.harmony.rows.length)} ردیف از {fa(review.rows)} ردیف</p>
          {review.harmony.votes ? <p><b>{new Set(review.harmony.votes).size === 3 ? 'سه نتیجه متفاوت؛ حد وسط ثبت شد:' : 'رأی اکثریت:'}</b> {fa(review.harmony.votes.filter(vote => vote === review.harmony.verdict).length)} از {fa(review.harmony.votes.length)} سنجش همین نتیجه را داد.</p>
            : <p className="seo-note">این نتیجه فقط از یک سنجش آمده است؛ برای رأی اکثریت، بررسی را دوباره اجرا کنید.</p>}</>
          : <p className="rd-ig-reason">{review.harmonyReason || 'هماهنگی ظاهر این صفحه هنوز سنجیده نشده است.'}</p>}
        {quality?.status === 'scored' ? <><h3>کیفیت بصری</h3><ul>{Object.entries(quality.aspects).map(([id, item]) => <li key={id}><b>{VISUAL_ASPECTS[id]}: {fa(item.score)} از ۳</b> — {item.note}</li>)}</ul></>
          : quality?.reason && <p className="seo-note">کیفیت بصری: {quality.reason}</p>}
        <p className="seo-note">این تصویر از کاور {fa(review.postsReviewed)} پست بازسازی شده و ممکن است با برش یا ترتیب صفحه واقعی کمی فرق کند. نتیجه‌ها برداشت مدل‌اند. از این بخش فقط کیفیت بصری در امتیاز CPM اثر دارد.</p>
        {review.retryNote && <p className="seo-note">بررسی تازه ظاهر انجام نشد و نتیجه قبلی مانده است: {review.retryNote}</p>}
      </div>
    </div> : <p className="rd-empty">{review?.reason || 'ظاهر این صفحه هنوز بررسی نشده است.'}</p>}
  </>;
}

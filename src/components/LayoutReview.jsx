import { useState } from 'react';
import { LAYOUT_LABELS, patternLabel } from '../utils/instagramLayout.js';

const fa = value => Number(value).toLocaleString('fa-IR');
const rowsText = rows => `ردیف ${rows.map(fa).join('، ')}`;

export default function LayoutReview({ review, onRefresh }) {
  const [status, setStatus] = useState({ busy: false, text: '', error: '' });
  const refresh = async () => {
    setStatus({ busy: true, text: 'آماده‌سازی…', error: '' });
    try {
      const { reviews } = await onRefresh(text => setStatus({ busy: true, text, error: '' }));
      const reviewed = reviews.filter(item => item.status === 'reviewed' && !item.retryNote).length;
      setStatus({ busy: false, text: `لایوت ${fa(reviewed)} صفحه از ${fa(reviews.length)} صفحه بررسی و ذخیره شد.`, error: '' });
    } catch (error) { setStatus({ busy: false, text: '', error: error.message || 'بررسی لایوت ناموفق بود.' }); }
  };
  return <>
    {onRefresh && <><button type="button" className="seo-refresh" onClick={refresh} disabled={status.busy}>{status.busy ? 'در حال بررسی…' : 'بررسی لایوت هدف و رقبا'}</button>
      <p className="seo-note">عکس پست‌ها به مدل انتخاب‌شده فرستاده می‌شود و کمی هزینه مدل دارد. Apify دوباره اجرا نمی‌شود.</p></>}
    {status.text && <p role="status">{status.text}</p>}
    {status.error && <p role="alert" className="presentation-error">{status.error}</p>}
    {review?.status === 'reviewed' ? <div className="layout-review">
      <img src={`data:image/jpeg;base64,${review.preview}`} alt={`بازسازی شبکه پست‌های ${review.name}`} />
      <div>
        <h3>{LAYOUT_LABELS[review.verdict]}{review.verdict !== 'no' && ` · ${patternLabel(review.pattern)}`}</h3>
        <p>{review.summary}</p>
        <p><b>پایبندی به الگو:</b> {fa(review.consistentRows.length)} ردیف از {fa(review.rows)} ردیف</p>
        <ul>{review.observations.map(item => <li key={item.text}><b>{rowsText(item.rows)}:</b> {item.text}</li>)}</ul>
        <p className="seo-note">این تصویر از کاور {fa(review.postsReviewed)} پست بازسازی شده و ممکن است با برش یا ترتیب صفحه واقعی کمی فرق کند. نتیجه، برداشت مدل است و در امتیاز CPM اثر ندارد.</p>
        {review.retryNote && <p className="seo-note">بررسی تازه انجام نشد و نتیجه قبلی مانده است: {review.retryNote}</p>}
      </div>
    </div> : <p className="rd-empty">{review?.reason || 'لایوت این صفحه هنوز بررسی نشده است.'}</p>}
  </>;
}

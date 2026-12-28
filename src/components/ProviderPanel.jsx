import { useEffect, useState } from 'react';
const defaults = { type: 'openai-compatible', name: '', model: '', baseUrl: '', apiKey: '', maxOutputTokens: 7000, requestsPerMinute: 60, tokensPerMinute: 100000 };
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'content-type': 'application/json' } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'خطای ارتباط');
  return body;
}
export default function ProviderPanel({ selected, onSelect }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState('');
  const [usage, setUsage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [apify, setApify] = useState(null);
  const [problems, setProblems] = useState([]);
  const reload = async () => {
    const data = await api('/api/providers');
    setItems(data.providers);
    if (!selected && data.providers.length) onSelect(data.providers[0]);
  };
  useEffect(() => {
    reload().catch(e => setMessage(e.message));
    api('/api/apify/settings').then(x => setApify({ ...x, apiKey: '' })).catch(e => setMessage(e.message));
  }, []); // Initial server-side settings
  const save = async event => {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const result = await api('/api/providers', { method: 'POST', body: JSON.stringify(form) });
      setForm(null); await reload(); onSelect(result.provider); setMessage('تنظیمات ذخیره شد.');
    } catch (e) { setMessage(e.message); } finally { setBusy(false); }
  };
  const remove = async id => {
    if (!window.confirm('این ارائه‌دهنده حذف شود؟')) return;
    try { await api('/api/providers?id=' + encodeURIComponent(id), { method: 'DELETE' }); if (selected === id) onSelect(null); await reload(); setMessage('حذف شد.'); }
    catch (e) { setMessage(e.message); }
  };
  const field = (name, label, type = 'text') => <label key={name}>{label}<input className="modal-field" type={type}
    value={form[name] ?? ''} autoComplete={type === 'password' ? 'new-password' : 'off'}
    onChange={e => setForm({ ...form, [name]: type === 'number' ? Number(e.target.value) : e.target.value })} /></label>;
  return <div className="settings-model-picker" dir="rtl">
    <p>ارائه‌دهنده و مدل تحلیل را انتخاب یا در سرور ذخیره کنید.</p>
    <select className="modal-field" value={selected || ''} onChange={e => onSelect(items.find(x => x.id === e.target.value) || null)}>
      <option value="">انتخاب ارائه‌دهنده</option>{items.map(p => <option key={p.id} value={p.id}>{p.name} · {p.model}</option>)}
    </select>
    <div className="project-transfer-actions">
      <button type="button" onClick={() => setForm({ ...defaults })}>افزودن ارائه‌دهنده</button>
      {selected && <><button type="button" onClick={() => setForm({ ...items.find(x => x.id === selected), apiKey: '' })}>ویرایش</button>
      <button type="button" onClick={() => remove(selected)}>حذف</button></>}
      <button type="button" onClick={async () => { try { setUsage((await api('/api/ai/usage')).usage); } catch(e) { setMessage(e.message); } }}>مصرف توکن</button>
    </div>
    {form && <div className="settings-model-picker">
      <label>نوع اتصال<select className="modal-field" value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
        {['openai-compatible','openai','gemini','anthropic'].map(t => <option key={t}>{t}</option>)}</select></label>
      {field('name','نام اتصال')}{field('model','شناسه مدل')}{field('baseUrl','نشانی پایه HTTPS (برای سرویس‌های استاندارد اختیاری)')}
      {field('apiKey',form.id ? 'کلید جدید، در صورت تغییر' : 'کلید API','password')}
      {field('maxOutputTokens','سقف توکن خروجی','number')}{field('requestsPerMinute','درخواست در دقیقه','number')}{field('tokensPerMinute','توکن در دقیقه','number')}
      <button type="button" onClick={save} disabled={busy}>ذخیره</button> <button type="button" onClick={() => setForm(null)}>انصراف</button>
    </div>}
    {apify && <section className="settings-model-picker">
      <h3>تنظیمات Apify</h3><p>{apify.configured ? 'توکن ثبت شده است.' : 'توکن ثبت نشده است.'} · اجراهای امروز {apify.usedToday || 0}</p>
      <label>توکن جدید<input className="modal-field" type="password" autoComplete="new-password" value={apify.apiKey}
        onChange={e => setApify({ ...apify, apiKey: e.target.value })}/></label>
      <label>سقف اجرای روزانه<input className="modal-field" type="number" min="1" value={apify.dailyLimit}
        onChange={e => setApify({ ...apify, dailyLimit: Number(e.target.value) })}/></label>
      <label>اعتبار کش به روز<input className="modal-field" type="number" min="1" max="365" value={apify.cacheDays}
        onChange={e => setApify({ ...apify, cacheDays: Number(e.target.value) })}/></label>
      <button type="button" onClick={async () => {
        try { await api('/api/apify/settings', { method: 'POST', body: JSON.stringify(apify) });
          const saved = await api('/api/apify/settings'); setApify({ ...saved, apiKey: '' }); setMessage('تنظیمات Apify ذخیره شد.');
        } catch(e) { setMessage(e.message); }
      }}>ذخیره تنظیمات Apify</button>
    </section>}
    <button type="button" onClick={async () => {
      try { setProblems((await api('/api/apify/problems')).collections); } catch(e) { setMessage(e.message); }
    }}>بررسی اجراهای نامشخص Apify</button>
    {problems.map(row => <div key={row._id} className="settings-model-picker">
      <p>{row.actor} · {row.status}</p><small dir="ltr">{row._id}</small>
      <button type="button" onClick={async () => {
        const runId = window.prompt('شناسه اجرای موجود در Apify را وارد کنید. برای لغو خالی بگذارید.');
        if (!runId) return;
        try { await api('/api/apify/reconcile', { method: 'POST', body: JSON.stringify({ collectionKey: row._id, runId }) });
          setProblems(problems.filter(x => x._id !== row._id)); setMessage('اجرای موجود متصل شد.');
        } catch(e) { setMessage(e.message); }
      }}>اتصال به اجرای موجود</button>
      <button type="button" onClick={async () => {
        if (!window.confirm('آیا در پنل Apify بررسی کرده‌اید که اجرای پولی ایجاد نشده است؟')) return;
        try { await api('/api/apify/reconcile', { method: 'POST', body: JSON.stringify({ collectionKey: row._id, confirmedNoRun: true }) });
          setProblems(problems.filter(x => x._id !== row._id)); setMessage('وضعیت بازنشانی شد.');
        } catch(e) { setMessage(e.message); }
      }}>بازنشانی پس از بررسی</button>
    </div>)}
    {message && <p role="status">{message}</p>}
    {usage && <div><h3>آخرین درخواست‌ها</h3>{usage.map(u => <p key={u._id}>{new Date(u.at).toLocaleString('fa-IR')} · {u.status} · {u.actualUsage ? JSON.stringify(u.actualUsage) : u.reservedTokens + ' تخمینی'}</p>)}</div>}
  </div>;
}

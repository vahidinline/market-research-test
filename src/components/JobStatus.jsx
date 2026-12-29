import { useState,useEffect } from 'react';
import { Loader2,PauseCircle } from 'lucide-react';

export async function jobRequest(id,body){
  const response=await fetch('/api/jobs?id='+encodeURIComponent(id),{
    cache:'no-store',signal:AbortSignal.timeout(30000),
    ...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})
  });
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'ارتباط با سرور برقرار نشد.');
  return data.job;
}
export default function JobStatus({id,initial,onBack,onChange}){
  const [job,setJob]=useState(initial);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true,timer;
    async function poll(){
      try{
        const current=await jobRequest(id);
        if(!active)return;
        if(!current)return;
        if(['approval','done'].includes(current.state)){onChange();return}
        setJob(current);setNotice('');
      }catch{if(active)setNotice('وضعیت تازه دریافت نشد. چند لحظه دیگر دوباره بررسی می‌کنیم.')}
      if(active)timer=setTimeout(poll,5000);
    }
    timer=setTimeout(poll,2500);
    return ()=>{active=false;clearTimeout(timer)};
  },[id,onChange]);
  const paused=job.state==='paused';
  return <main dir="rtl" className="min-h-screen grid place-items-center bg-slate-950 p-5 text-slate-100">
    <section className="w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 p-8 space-y-5">
      {paused?<PauseCircle className="text-sky-300"/>:<Loader2 className="animate-spin text-sky-300"/>}
      <h1 className="text-xl font-bold">{paused?'تحلیل فعلاً متوقف شده':job.state==='queued'?'تحقیق در صف اجراست':'تحقیق روی سرور در حال اجراست'}</h1>
      <p role="status" className="leading-7">{notice||job.message||'در حال آماده‌سازی تحقیق…'}</p>
      <p className="text-sm text-sky-200">{(job.completed||0).toLocaleString('fa-IR')} بخش تحلیل ذخیره شده · {new Date(job.updatedAt).toLocaleString('fa-IR')}</p>
      <p className="text-sm leading-7 text-slate-300">می‌توانید این صفحه را ببندید و بعداً وضعیت را در «پروژه‌های ذخیره‌شده» ببینید. امتیازدهی فقط پس از تأیید شما شروع می‌شود.</p>
      {paused&&<button disabled={busy} className="rounded-xl bg-blue-600 p-3" onClick={async()=>{
        setBusy(true);
        try{setJob(await jobRequest(id,{action:'resume'}));setNotice('')}catch(e){setNotice(e.message)}finally{setBusy(false)}
      }}>ادامه از آخرین بخش ذخیره‌شده</button>}
      <button className="block text-sky-300" onClick={onBack}>بازگشت به پروژه‌ها</button>
    </section>
  </main>;
}

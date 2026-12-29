import { requireUser } from './auth.mjs';
import { getSnapshot, putSnapshot, randomUUID } from './store.mjs';
import { fail, json } from './http-utils.mjs';
import { approveCpmModel } from '../src/utils/cpm.js';
export const active = ['queued','running'];
export function publicJob(job) {
  if (!job) return null;
  const {state,message,step,updatedAt,completed,revision} = job;
  return {state,message,step,updatedAt,completed,revision};
}
export function version(draft,model,status) {
  (draft.indicatorVersions ||= []).push({id:randomUUID(),createdAt:new Date().toISOString(),status,model:structuredClone(model)});
}
export async function jobs(request,db) {
  const user=await requireUser(request,db,true);
  const c=db.collection('projects');
  const id=new URL(request.url).searchParams.get('id');
  const p=await c.findOne({_id:id});
  if(!p) throw fail(404,'پروژه پیدا نشد.');
  if(request.method==='GET') return json({job:publicJob(p.job)});
  if(request.method!=='POST') throw fail(405,'POST required');
  const {action,model,revision}=await request.json();
  if(active.includes(p.job?.state)) return json({job:publicJob(p.job)});
  const snapshot=await getSnapshot(db,p.blob,p.format);
  const d=snapshot._draft;
  if(!d) throw fail(409,'گزارش نهایی شده است.');
  let state='queued';
  if(action==='approve'||action==='edit'){
    if(p.job?.state!=='approval'||revision!==p.job.revision||!d.preliminary||!model || model.framework!==d.preliminary.cpmModel.framework) throw fail(409,'نسخه معیارها تغییر کرده است. پروژه را دوباره باز کنید.');
    if(action==='approve'){
      try { d.approvedModel=approveCpmModel(model,{operatorEdited:model.operatorEdited}); }
      catch(e){throw fail(400,e.message)}
      version(d,d.approvedModel,'approved');
      d.stage='scoring';
    }else{
      d.preliminary.cpmModel=model;
      version(d,model,'edited');
      state='approval';
    }
  }else if(action!=='resume'||(p.job && p.job.state!=='paused')) throw fail(409,'منتظر تأیید معیارها هستیم.');
  d.error=null;
  const blob=await putSnapshot(db,snapshot);
  const job={state,userId:user._id,revision:randomUUID(),updatedAt:new Date(),step:p.job?.step||0};
  const result=await c.updateOne({_id:id,blob:p.blob,'job.revision':p.job?.revision??null},{$set:{job,blob,format:'snapshot-split-v1',updatedAt:new Date(),'summary._draft':{stage:d.stage}}});
  if(!result.matchedCount) throw fail(409,'وضعیت پروژه تغییر کرد. دوباره بررسی کنید.');
  return json({job:publicJob(job)});
}

import { AsyncLocalStorage } from 'node:async_hooks';
import { api } from './api.mjs';
import { workerUsers } from './auth.mjs';
import { getSnapshot,putSnapshot,randomUUID } from './store.mjs';
import { installReportTransport } from '../src/utils/reportFetch.js';
import { progressMessage } from '../src/utils/reportStatus.js';
import { pipeline } from './pipeline.mjs';

const context=new AsyncLocalStorage();
const lease=90000;
installReportTransport(async (path,options={})=>{
  const {db,filter,userId}=context.getStore();
  const request=new Request(new URL(path,'http://worker.internal'),options);
  if(!['/api/ai','/api/website','/api/instagram-grid','/api/apify','/api/collection-config','/api/research-cache'].includes(new URL(request.url).pathname)) throw Error('Invalid worker route');
  if(!await db.collection('projects').findOne(filter,{projection:{_id:1}})) throw Error('Lease lost');
  workerUsers.set(request,userId);
  return api(request,db);
});

export async function runNext(db,execute=pipeline){
  const c=db.collection('projects'), owner=randomUUID();
  const row=await c.findOneAndUpdate({$or:[{'job.state':'queued'},{'job.state':'running','job.until':{$lte:new Date()}}]},
    {$set:{'job.state':'running','job.owner':owner,'job.until':new Date(Date.now()+lease),'job.updatedAt':new Date()}},
    {sort:{'job.updatedAt':1},returnDocument:'after'});
  if(!row)return false;
  const filter={_id:row._id,'job.owner':owner,'job.state':'running'};
  const update=async fields=>{
    const r=await c.updateOne(filter,{$set:{...fields,'job.updatedAt':new Date()}});
    if(!r.matchedCount)throw Error('Lease lost');
  };
  const timer=setInterval(()=>update({'job.until':new Date(Date.now()+lease)}).catch(()=>{}),20000);
  let tail=Promise.resolve();
  const progress=(message,step)=> {
    const label=progressMessage(message);
    void update({'job.message':label,...(step!=null?{'job.step':step}:{})}).catch(()=>{});
  };
  function save(snapshot,state='running'){
    const copy=structuredClone(snapshot);
    tail=tail.catch(()=>{}).then(async()=>{
      const d=copy._draft;
      const blob=await putSnapshot(db,copy);
      const summary={_project:row.summary?._project,...(d?{_draft:{stage:d.stage}}:{})};
      await update({blob,summary,format:'snapshot-split-v1',updatedAt:new Date(),'job.state':state,
        'job.step':d?(d.profilesData?2:0):3,'job.completed':d?Object.values(d.chunks).reduce((n,v)=>n+(v?.['analysis-metrics-v1']?.length||0),0):copy.analysisMetrics?.length||0});
      return {persistence:'remote'};
    });
    return tail;
  }
  try {
    const snapshot=await getSnapshot(db,row.blob,row.format);
    if(!snapshot._draft)throw Error('Missing draft');
    await context.run({db,filter,userId:row.job.userId},()=>execute(snapshot,save,progress));
  }catch(error){
    await tail.catch(()=>{});
    const attempts=(row.job.attempts||0)+1;
    const retry=attempts<=2 && (error.retryable||/MongoNetwork|MongoServerSelection/.test(error.name));
    console.warn('Research paused',row._id,error.name,error.code);
    await update({'job.state':retry?'queued':'paused','job.attempts':attempts,
      'job.message':retry?'در صف تلاش دوباره…':'این مرحله کامل نشد. از آخرین بخش ذخیره‌شده ادامه دهید.'}).catch(()=>{});
  }finally{clearInterval(timer)}
  return true;
}
export function startWorker(db){
  let stopped=false,timer;
  async function tick(){
    let busy=false;
    try{busy=await runNext(db)}catch(e){console.warn('Research queue',e.name)}
    if(!stopped)timer=setTimeout(tick,busy?100:4000);
  }
  void tick();
  return ()=>{stopped=true;clearTimeout(timer)};
}

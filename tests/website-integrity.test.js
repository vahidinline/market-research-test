import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCpmRow } from '../src/utils/cpm.js';
import { enforceReportIntegrity } from '../src/utils/reportIntegrity.js';

const model = {
  status: 'locked', factors: ['website', 'product_service'].map((id) => ({
    id, label: id, weight: 0.5, dependentVariables: [{ id: 'quality', label: 'Quality', weight: 1,
      independentVariables: [{ id: 'metric', label: 'Metric', weight: 1, scoring: { type: 'range', min: 1, max: 5, normalization: 'min-max' } }],
    }],
  })),
};
const evaluation = { factorScores: Object.fromEntries(['website', 'product_service'].map((id) => [id, {
  dependentScores: { quality: { independentScores: { metric: { rawScore: 5, evidence: 'Excellent responsive website with booking' } } } },
}])) };

test('AI high score cannot override an observed absence of a website, including scales starting above zero', () => {
  const row = calculateCpmRow(model, evaluation, { name: 'Brand', hasWebsite: false });
  assert.equal(row.factorScores.website.score, 0);
  const metric = row.factorScores.website.dependentScores.quality.independentScores.metric;
  assert.equal(metric.rawScore, 0);
  assert.equal(metric.normalizedScore, 0);
  assert.equal(metric.evidence, 'وب‌سایت ندارد؛ امتیاز صفر.');
  assert.equal(row.factorScores.product_service.score, 1);
  assert.equal(row.total, 0.5);
});

test('a URL without collected evidence has no invented website score', () => {
  const row = calculateCpmRow(model, evaluation, { name: 'Brand', hasWebsite: true, hasWebsiteEvidence: false });
  assert.equal(row.factorScores.website.score, null);
  assert.equal(row.factorScores.website.dependentScores.quality.independentScores.metric.rawScore, null);
});

test('repair removes invented URL, UX claims and raw evaluation scores from a saved report', () => {
  const report = { cpmModel: model, cpmEvaluations: [evaluation], targetAnalysis: { name: 'Brand', website: 'https://invented.test', followers: 20, instagramAnalytics: { followers: 20 }, websiteAnalytics: { uxScore: 10, mobileFriendly: true, narrative: 'Excellent website' } }, factorOverviews: { website: 'Brand has an excellent website' } };
  const repaired = enforceReportIntegrity(report, { target: { name: 'Brand', website: '' }, competitors: [] });
  assert.equal(repaired.targetAnalysis.website, '');
  assert.equal(repaired.targetAnalysis.websiteAnalytics.uxScore, null);
  assert.equal(repaired.targetAnalysis.websiteAnalytics.status, 'absent');
  assert.equal(repaired.targetAnalysis.followers, 20);
  assert.equal(repaired.cpmMatrix.rows[0].factorScores.website.score, 0);
  assert.equal(repaired.cpmEvaluations[0].factorScores.website.dependentScores.quality.independentScores.metric.rawScore, 0);
  assert.ok(!repaired.factorOverviews.website.includes('excellent'));
  assert.equal(report.targetAnalysis.websiteAnalytics.uxScore, 10);
});

test('audited website scores survive save and reload using recorded evidence provenance', () => {
  const report = { cpmModel: model, cpmEvaluations: [evaluation], targetAnalysis: { name: 'Brand', websiteAnalytics: { uxScore: 8 } } };
  const first = enforceReportIntegrity(report, { target: { name: 'Brand', website: 'https://real.test', websiteData: { text: 'Actual collected page content' } } });
  assert.equal(first.cpmMatrix.rows[0].factorScores.website.score, 1);
  const reloaded = enforceReportIntegrity(first, { target: { name: 'Brand', website: 'https://real.test' } });
  assert.equal(reloaded.cpmMatrix.rows[0].factorScores.website.score, 1);
  assert.equal(reloaded.targetAnalysis.websiteAnalytics.uxScore, 8);
});

test('legacy website breakdowns are zeroed for businesses without sites', () => {
  const repaired = enforceReportIntegrity({ cpmMatrix: { rows: [{ name: 'Brand', websiteBreakdown: { ux: 10, seo: 9 } }] } }, { target: { name: 'Brand', website: '' } });
  assert.equal(repaired.cpmMatrix.rows[0].website, 0);
  assert.deepEqual(repaired.cpmMatrix.rows[0].websiteBreakdown, { ux: 0, seo: 0 });
});

test('reviewed missing website stays zero through estimates and reload, without claiming audit coverage', async () => {
  const {completeCpmEstimates}=await import('../src/utils/cpmEstimates.js');
  const websiteModel={...model,factors:[{...model.factors[0],weight:1}]};
  const review={name:'Brand',status:'not_found',scorePolicy:'zero',reviewedAt:'2026-11-22',sources:['https://www.instagram.com/brand/'],note:'No official website found in reviewed sources; zero by scoring policy.'};
  const report={researchMethodology:{},cpmModel:websiteModel,cpmEvaluations:[{}],websitePresenceReviews:[review],cpmEstimation:{enabled:true}};
  const identities={target:{name:'Brand',website:''}};
  const first=enforceReportIntegrity(report,identities);
  const reloaded=enforceReportIntegrity(first,identities);
  for(const matrix of [first.cpmMatrix,reloaded.cpmMatrix,completeCpmEstimates(websiteModel,reloaded.cpmMatrix)]) {
    assert.equal(matrix.rows[0].factorScores.website.score,0);
    assert.equal(matrix.rows[0].factorScores.website.coverage,0);
    assert.equal(matrix.rows[0].total,0);
  }
});

test('inactive-site decision applies only to the reviewed URL; unreviewed missing sites stay unknown', () => {
 const websiteModel={...model,factors:[{...model.factors[0],weight:1}]};
 const review={status:'inactive',website:'https://old.test/',scorePolicy:'zero',reviewedAt:'2026-11-22',sources:['https://old.test/']};
 const identity={name:'Brand',strictEvidence:true,hasWebsite:true,hasWebsiteEvidence:false,websiteUrl:'https://old.test/',websiteReview:review};
 assert.equal(calculateCpmRow(websiteModel,{},identity).factorScores.website.score,0);
 assert.equal(calculateCpmRow(websiteModel,{}, {...identity,websiteUrl:'https://new.test/'}).factorScores.website.score,null);
 assert.equal(calculateCpmRow(websiteModel,{}, {...identity,hasWebsite:false,websiteReview:undefined}).factorScores.website.score,null);
});

test('a site is tried twice; only a repeated failure becomes a zero that survives reload', async t => {
 const { inspectWebsite, failedSiteReview } = await import('../src/utils/website.js');
 let calls=0,recovers=false;
 t.mock.method(globalThis,'fetch',async(_url,init)=>{calls++;const body=JSON.parse(init.body);
  if(recovers&&body.refresh)return Response.json({url:body.url,status:200,text:'متن',pages:[{url:body.url,text:'متن'}]});
  return Response.json({url:body.url,status:500,text:'error page'});});
 const down=await inspectWebsite('https://down.test/',{retryDelayMs:0});
 assert.equal(down.crawlStatus,'site_error');assert.equal(down.attempts,2);assert.equal(down.text,'');assert.ok(calls>=3);
 recovers=true;
 const back=await inspectWebsite('https://down.test/',{retryDelayMs:0});
 assert.equal(back.text,'متن');assert.equal(failedSiteReview({website:'https://down.test/',websiteData:back}),undefined);
 const websiteModel={...model,factors:[{...model.factors[0],weight:1}]};
 const first=enforceReportIntegrity({researchMethodology:{},cpmModel:websiteModel,cpmEvaluations:[{}]},{target:{name:'Brand',website:'https://down.test/',websiteData:down}});
 assert.equal(first.cpmMatrix.rows[0].factorScores.website.score,0);
 assert.equal(enforceReportIntegrity(first,{target:{name:'Brand',website:'https://down.test/'}}).cpmMatrix.rows[0].factorScores.website.score,0);
});

test('a brand without a site scores zero, until a site is added', async () => {
 const { unavailableSiteReview } = await import('../src/utils/website.js');
 const websiteModel={...model,factors:[{...model.factors[0],weight:1}]};
 const review=unavailableSiteReview({name:'Brand',instagramHandle:'@brand'});
 const report={researchMethodology:{},cpmModel:websiteModel,cpmEvaluations:[{}],websitePresenceReviews:[review]};
 const score=(source)=>enforceReportIntegrity(report,{target:{name:'Brand',instagramHandle:'@brand',...source}});
 const first=score({website:''});
 assert.equal(first.cpmMatrix.rows[0].factorScores.website.score,0);
 assert.match(first.targetAnalysis?.websiteAnalytics?.narrative||first.factorOverviews.website,/نمره صفر/);
 assert.equal(score({website:'https://new.test/'}).cpmMatrix.rows[0].factorScores.website.score,null);
 assert.equal(unavailableSiteReview({name:'Brand',website:'https://new.test/'}),undefined);
 const broken=score({website:'https://new.test/',websiteData:{crawlStatus:'site_error',attempts:2,checkedAt:'2026-12-30'}});
 assert.equal(broken.cpmMatrix.rows[0].factorScores.website.score,0);
 assert.deepEqual(broken.websitePresenceReviews.map(item=>item.status),['inactive']);
});

test('missing data scores zero with its reason, and what no brand was scored on is left out', async () => {
 const { calculateCpmMatrix, comparableModel } = await import('../src/utils/cpm.js');
 const scoring={type:'rubric',min:0,max:3};
 const three={status:'locked',factors:[{id:'product_service',label:'P',weight:1,dependentVariables:[{id:'g',label:'G',weight:1,independentVariables:[
  {id:'a',label:'A',weight:0.25,scoring},{id:'b',label:'B',weight:0.25,scoring},{id:'none',label:'N',weight:0.5,scoring}]}]}]};
 const row=(a,b,evidence='')=>({factorScores:{product_service:{dependentScores:{g:{independentScores:{a:{rawScore:a},b:{rawScore:b,evidence},none:{rawScore:null}}}}}}});
 const ids=[{name:'One'},{name:'Two'}];
 const plain=calculateCpmMatrix(three,[row(3,3),row(3,null)],ids).matrix.rows;
 assert.equal(plain[1].factorScores.product_service.dependentScores.g.independentScores.b.rawScore,null);
 const {rows}=calculateCpmMatrix(three,[row(3,3),row(3,null,'پست‌ها دریافت نشد؛ امتیازی ثبت نشده است.')],ids,{zeroMissing:true}).matrix;
 const read=item=>item.factorScores.product_service.dependentScores.g.independentScores;
 assert.equal(read(rows[1]).b.normalizedScore,0);assert.equal(read(rows[1]).b.evidence,'پست‌ها دریافت نشد؛ نمره صفر.');
 assert.equal(read(rows[1]).none.rawScore,null);assert.equal(rows[0].total,1);assert.equal(rows[1].total,0.5);
 const strict=ids.map(id=>({...id,strictEvidence:true}));
 const again=calculateCpmMatrix(three,[row(null,null),rows[1]].map((item,i)=>i?{factorScores:{product_service:{dependentScores:{g:{independentScores:{...read(item),a:{rawScore:null}}}}}}}:item),strict,{zeroMissing:true}).matrix.rows;
 assert.equal(read(again[1]).b.rawScore,null);
 const shown=comparableModel(three,rows).factors[0].dependentVariables[0].independentVariables;
 assert.deepEqual(shown.map(item=>[item.id,item.weight]),[['a',0.5],['b',0.5]]);
 const noSite=structuredClone(rows);Object.assign(read(noSite[1]).none,{rawScore:0,normalizedScore:0,status:'policy_zero'});
 assert.equal(comparableModel(three,noSite).factors[0].dependentVariables[0].independentVariables.length,2);
});

test('SEO is written in Latin letters without touching similar words, quotes or names', async () => {
 const { displayTerms } = await import('../src/utils/plainLanguage.js');
 assert.deepEqual(displayTerms({ label:'عملکرد سئو و رتبه', note:'سئوی فنی؛ مسئولیت‌پذیری', name:'آژانس سئو', _rawSources:{ caption:'سئو' } }),
  { label:'عملکرد SEO و رتبه', note:'SEO فنی؛ مسئولیت‌پذیری', name:'آژانس سئو', _rawSources:{ caption:'سئو' } });
});

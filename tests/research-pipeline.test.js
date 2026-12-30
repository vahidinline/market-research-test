import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareResearchMethodology, completeResearchWithApprovedCpm } from '../src/utils/ai.js';
import { approveCpmModel } from '../src/utils/cpm.js';
import { enforceReportIntegrity } from '../src/utils/reportIntegrity.js';
const factors = [['social', 'سوشال'], ['website', 'وب‌سایت'], ['product_service', 'محصول/خدمت'], ['industry_specific', 'عوامل اثرگذار ویژه صنعت']];
const criterion = (id, evidenceId) => ({ id, label: id, definition: 'Published evidence', reason: 'Customer comparison', weight: 1, evidenceIds: [evidenceId], scoring: { type: 'binary', min: 0, max: 1, normalization: 'min-max', rubricLevels: [{ score: 0, description: 'Absent' }, { score: 1, description: 'Observed' }] } });
const model = () => ({ framework: 'four_factor_v1', factors: factors.map(([id, label]) => ({ id, label, weight: 0.25, industryFactorCase: id === 'industry_specific' ? { customerDecisionRole: 'Published differentiation', industrySignals: [{ observation: 'offer', source: 'b1:e2' }] } : undefined, dependentVariables: [{ id: `${id}_dependent`, label: id, weight: 1, independentVariables: [criterion(`${id}_criterion`, id === 'social' ? 'b1:e1' : 'b1:e2')] }] })) });
const rawBusiness = name => ({ name, website: `https://${name}.test`, instagramHandle: name, instagramData: { username: name, biography: 'Published offer', followersCount: 100 }, instagramPosts: [], websiteData: { text: 'Published product and price', pages: [{ url: `https://${name}.test`, text: 'Published product and price' }] } });

function mockModel(t, failing) {
  let modelCalls = 0; let scoreCalls = 0;
  const datasets = new Map();
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    if (_url.includes('api.apify.com/')) {
      if (_url.includes('/acts/')) {
        const input = JSON.parse(init.body);
        const id = String(datasets.size);
        const items = input.startUrls ? [{url:input.startUrls[0].url,text:'Published product and price'}]
          : input.usernames ? [rawBusiness(input.usernames[0]).instagramData] : [];
        datasets.set(id,items);
        return Response.json({data:{id,status:'SUCCEEDED'}});
      }
      if (_url.includes('/actor-runs/')) return Response.json({data:{status:'SUCCEEDED',defaultDatasetId:_url.split('/').pop()}});
      return Response.json(datasets.get(_url.split('/datasets/')[1].split('/')[0]));
    }
    const body = JSON.parse(init.body);
    const prompt = body.prompt ?? body.messages.at(-1).content;
    let result;
    if (prompt.includes('Task:\nاین کسب‌وکار هدف') || prompt.includes('Task:\nاین رقیب')) result = { competitor: { services: ['offer'], strengths: ['published offer'], weaknesses: ['limited evidence'], instagramAnalytics: {}, websiteAnalytics: {} } };
    else if (prompt.includes('Task:\nSummarize')) result = { summary: 'Observed web and Instagram competition' };
    else if (prompt.includes('Task:\nتحلیل صنعت و SWOT')) result = { industryOverview: 'Digital competition', sourceIds: ['b1:e1'], swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] } };
    else if (prompt.includes('Task:\nیک مدل CPM')) { modelCalls++; result = { cpmModel: model() }; }
    else if (prompt.includes('Task:\nدقیقاً ۴ عامل')) result = { factorCandidatePool: Array.from({ length: 4 }, (_, index) => ({ id: `candidate_${index}`, label: `Published ${index}`, status: 'excluded', classificationReason: 'Already covered', proposedCriterion: criterion(`candidate_${index}`, 'b1:e2') })) };
    else if (prompt.includes('Task:\nPilot test')) { const data = JSON.parse(prompt.split('\nData:\n')[1].split('\nOutput:')[0]); result = { results: data.indicators.map(item => ({ key: item.key, measurable: true, level: 1, evidenceIds: ['e2'] })) }; }
    else if (prompt.includes('Task:\nList exactly 8 content topics')) result = { topics: Array.from({ length: 8 }, (_, index) => `Topic ${index + 1}`) };
    else if (prompt.includes('Task:\nLabel every Instagram post')) { const data = JSON.parse(prompt.split('\n\nData:\n')[1].split('\n\nExact output structure:')[0]); result = { posts: data.posts.map(post => ({ n: post.n, sales: true, engagement: false, branding: false, topic: 1 })) }; }
    else if (prompt.includes('Task:\nScore only')) {
      scoreCalls++;
      const data = JSON.parse(prompt.split('\n\nData:\n')[1].split('\n\nExact output structure:')[0]);
      const factor = data.factor;
      result = { evaluation: { factorScores: { [factor.id]: { dependentScores: Object.fromEntries(factor.dependentVariables.map(dependent => [dependent.id, { independentScores: Object.fromEntries(dependent.independentVariables.map(item => [item.id, { rawScore: 1, evidence: 'Published evidence', evidenceIds: [factor.id === 'social' ? 'e1' : 'e2'] }])) }])) } } } };
    } else if (prompt.includes('Factor:')) { const rows = JSON.parse(prompt.split('\nData:\n')[1].split('\nOutput:')[0]); result = { summary: 'Based on observed evidence', factIds: rows.slice(0,3).map(row => row.factId) }; }
    else if (prompt.includes('Rewrite each supplied text')) { result = { edits: JSON.parse(prompt.split('\nTexts:\n')[1].split('\nOutput:')[0]) }; }
    else if (prompt.includes('Check each proposed edit')) { result = { approvedIds: JSON.parse(prompt.split('\nOriginals:\n')[1].split('\nEdits:')[0]).map(row => row.id) }; }
    else if (prompt.includes('Task:\nبر اساس تحلیل صنعت')) {
      if (failing) return Response.json({ error: 'simulated final-stage failure', retryable: false }, { status: 400 });
      result = { recommendations: Array.from({ length: 5 }, (_, index) => ({ priority: index + 1, title: 'Improve published offer', actionSteps: ['Review evidence'] })) };
    } else if (prompt.includes('Generate exactly')) {
      const [, count, first] = prompt.match(/Generate exactly (\d+).*?ranks (\d+) to/s);
      result = { topics: Array.from({ length: Number(count) }, (_, index) => ({ topic: `Question ${Number(first) + index}` })) };
    } else if (prompt.startsWith('Extract at most')) result = { signals: [] };
    else throw new Error(`Unexpected test stage: ${prompt.slice(0, 100)}`);
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'stop' }] });
  });
  return { get modelCalls(){return modelCalls}, get scoreCalls(){return scoreCalls}, recover(){failing=false} };
}

test('full methodology and scoring resume after a late failure without regenerating indicators', async t => {
  const mock = mockModel(t, true);
  const target = { ...rawBusiness('target'), industry: 'Retail' };
  const competitors = [rawBusiness('competitor')];
  const profilesData = { target, competitors };
  const versions = [];
  const methodology = { chunks: {}, save: async () => ({ persistence: 'remote' }), saveIndicators: async (value, status) => versions.push({ value: structuredClone(value), status }) };
  const preliminary = await prepareResearchMethodology('9router', { model: 'test' }, target, competitors, profilesData, () => {}, methodology);
  assert.equal(mock.modelCalls, 1);
  assert.equal(preliminary.cpmModel.factors[0].dependentVariables[0].independentVariables[0].id, 'visual_quality');
  const approved = approveCpmModel(preliminary.cpmModel);
  const completion = { chunks: {}, save: async () => ({ persistence: 'remote' }) };
  const run = () => completeResearchWithApprovedCpm('9router', { model: 'test' }, target, competitors, profilesData, preliminary, approved, () => {}, completion);
  await assert.rejects(run(), /simulated final-stage failure/);
  assert.equal(mock.scoreCalls, 8);
  mock.recover();
  const result = enforceReportIntegrity(await run(), profilesData);
  assert.equal(mock.modelCalls, 1); assert.equal(mock.scoreCalls, 8);
  assert.ok(result.cpmMatrix.rows[0].coverage > 0 && result.cpmMatrix.rows[0].coverage < 1); // Visual standards remain visible but unscored without images.
  assert.equal(result.cpmMatrix.rows[0].factorScores.social.dependentScores.social_content_quality.independentScores.visual_quality.status, 'needs_visual_review');
  const reloaded = enforceReportIntegrity(structuredClone(result), { target: { name: target.name, website: target.website, instagramHandle: target.instagramHandle }, competitors: competitors.map(item => ({ name: item.name, website: item.website, instagramHandle: item.instagramHandle })) });
  assert.equal(reloaded.cpmMatrix.rows[0].total, result.cpmMatrix.rows[0].total);
  assert.equal(result.targetAnalysis.websiteAnalytics.uxScore, null);
  assert.deepEqual(result.marketCategories, []);
  assert.ok(versions.some(version => version.status === 'ready_for_review'));
});

test('server job waits for manual approval, recovers an expired lease and publishes the complete report', {skip: !process.env.MONGODB_TEST_URI}, async t => {
  const {MongoClient}=await import('mongodb');
  const {runNext}=await import('../server/worker.mjs');
  const {api}=await import('../server/api.mjs');
  const {workerUsers}=await import('../server/auth.mjs');
  const {encrypt,putBlob,hash}=await import('../server/store.mjs');
  const client=await new MongoClient(process.env.MONGODB_TEST_URI).connect();
  const db=client.db('mr_test_'+crypto.randomUUID());
  const old=process.env.APP_ENCRYPTION_KEY;
  t.after(async()=>{
    if(old===undefined) delete process.env.APP_ENCRYPTION_KEY; else process.env.APP_ENCRYPTION_KEY=old;
    await db.dropDatabase();await client.close();
  });
  process.env.APP_ENCRYPTION_KEY='ab'.repeat(32);
  await db.collection('users').insertOne({_id:'operator',role:'root'});
  await db.collection('providers').insertOne({_id:'p',type:'openai-compatible',baseUrl:'https://1.1.1.1/v1',model:'test',maxOutputTokens:7000,tokensPerMinute:10000000,requestsPerMinute:999,updatedAt:new Date(),encryptedKey:encrypt('test')});
  const mock=mockModel(t,false);
  async function call(path,body,status=200){
    const req=new Request('http://localhost/api/'+path,body?{method:'POST',body:JSON.stringify(body)}:{});
    workerUsers.set(req,'operator');
    const res=await api(req,db);
    const data=await res.json();
    assert.equal(res.status,status,data.error);
    return data;
  }
  const target={...rawBusiness('target'),industry:'Retail'},competitors=[rawBusiness('competitor')];
  const form={target,competitors,aiConfig:{providerId:'p',model:'test'}};
  await call('projects',{id:'job1',name:'test',enqueue:true,snapshot:{id:'job1',_project:{target},_draft:{form}}});
  const projects=db.collection('projects');
  const read=()=>call('projects?id=job1');
  await db.collection('service_settings').insertOne({_id:'apify',encryptedKey:encrypt('test')});
  for(const {website} of [target,...competitors]){
    await db.collection('website_cache').insertOne({_id:'website:'+hash(new URL(website).href),expiresAt:new Date(Date.now()+60000),blob:await putBlob(db,{url:website})});
  }
  assert.equal((await call('projects?id=job1&lightweight=true')).snapshot,undefined);
  await runNext(db);
  const review=await read();
  assert.equal(review.job.state,'approval');
  assert.equal(await runNext(db),false);
  assert.equal(mock.scoreCalls,0);
  const decision={action:'approve',model:review.snapshot._draft.preliminary.cpmModel};
  await call('jobs?id=job1',decision,409);
  await call('jobs?id=job1',{...decision,revision:review.job.revision});
  await projects.updateOne({_id:'job1'},{$set:{'job.state':'running','job.until':new Date(0)}});
  await runNext(db);
  const result=await read();
  assert.equal(result.job.state,'done');
  assert.equal(mock.modelCalls,1);
  assert.equal(mock.scoreCalls,8);
  assert.equal(result.snapshot.audienceTopics.length,50);
  assert.ok(result.snapshot._rawSources.target.websiteData.text);
  assert.equal(result.snapshot._rawSources.target.instagramData.username,'target');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isDisclosureLabel, applyPilot, dropUnscorableCriteria, pilotItems, pilotPrompt, pilotSample, readPilot, scoreSilenceAsZero, selectDesignEvidence } from '../src/utils/measurability.js';
import { restoreSocialCriteria } from '../src/utils/socialCriteria.js';
import { businessEvidence } from '../src/utils/researchEvidence.js';
import { promptBudget } from '../src/utils/analysisStages.js';
import { validateCpmModel, approveCpmModel, FIXED_CPM_FACTORS } from '../src/utils/cpm.js';

const criterion = (id, label = id) => ({ id, label, weight: 1 / 3, definition: 'تعریف', reason: 'دلیل', evidenceIds: ['b1:e1'], scoring: { type: 'range', min: 0, max: 1, rubricLevels: [{ score: 0, description: 'الف' }, { score: 1, description: 'ب' }] } });
const candidate = (id, factorId) => ({ id, label: id, suggestedFactorId: factorId, status: 'review', classificationReason: 'دلیل', proposedCriterion: criterion(id) });
function model() {
  const base = { framework: 'four_factor_v1', factors: FIXED_CPM_FACTORS.map(({ id, label }) => ({ id, label, weight: .25, dependentVariables: [{ id: 'g', label: 'g', weight: 1, independentVariables: ['a', 'b', 'c'].map(key => criterion(`${id}_${key}`)) }] })) };
  base.factors[3].industryFactorCase = { customerDecisionRole: 'x', industrySignals: [{}] };
  base.factorCandidatePool = [candidate('p1', 'product_service'), candidate('p2', 'product_service'), candidate('i1', 'industry_specific'), candidate('i2', 'industry_specific'), candidate('s1', 'social'), candidate('s2', 'social')];
  return dropUnscorableCriteria(restoreSocialCriteria(base));
}
// Alternating levels separate the brands; `level` can be fixed per pilot.
const pilot = (value, failing, level = 1) => Object.fromEntries(pilotItems(value).map(item => [item.key, failing.some(id => item.key.endsWith(id)) ? null : level]));
const ids = (value, factorId) => value.factors.find(f => f.id === factorId).dependentVariables.flatMap(g => g.independentVariables.map(c => c.id));

test('fixed social indicators that no stage can score are removed and stay removed on reopening', () => {
  const value = model(), social = ids(value, 'social');
  assert.ok(!social.includes('channel_structure') && !social.includes('candidate_creative_script_visual_quality'));
  assert.ok(social.includes('visual_quality') && social.includes('profile_standards'));
  assert.doesNotThrow(() => validateCpmModel(value));
  assert.deepEqual(dropUnscorableCriteria(restoreSocialCriteria(value)), value);
});

test('unmeasurable indicators are replaced by tested candidates and weights stay valid', () => {
  const value = model(), before = structuredClone(value);
  const failing = ['product_service_a', 'product_service_b', 'candidate:p2', 'candidate:s1'];
  const result = applyPilot(value, [pilot(value, failing, 0), pilot(value, failing, 2), pilot(value, [], 3)]);
  assert.deepEqual(value, before);
  assert.deepEqual(ids(result, 'product_service'), ['product_service_a', 'product_service_c', 'candidate_p1']);
  assert.deepEqual(result.removedCriteria.map(item => item.id), ['product_service_b']);
  const pool = Object.fromEntries(result.factorCandidatePool.map(item => [item.id, item]));
  assert.equal(pool.p1.alreadyIncluded, true); assert.equal(pool.p2.status, 'excluded'); assert.equal(pool.s1.status, 'excluded'); assert.equal(pool.s2.status, 'review');
  assert.equal(ids(result, 'industry_specific').length, 3);
  assert.ok(Math.abs(result.factors[2].dependentVariables.at(-1).weight - 1 / 3) < .001, 'a replacement gets an equal share');
  for (const item of result.factorCandidatePool) if (item.status === 'review') item.status = 'excluded';
  assert.doesNotThrow(() => approveCpmModel(result));
});

test('a factor never becomes empty and visual candidates always fail', () => {
  const value = model();
  value.factorCandidatePool[4].label = 'کیفیت عکس محصول';
  const result = applyPilot(value, [Object.fromEntries(pilotItems(value).map(item => [item.key, item.key.startsWith('candidate:s') ? 1 : null]))]);
  assert.equal(ids(result, 'product_service').length, 1);
  assert.equal(result.factorCandidatePool[4].measurability.visual, true);
  assert.equal(result.factorCandidatePool[4].status, 'excluded');
  assert.doesNotThrow(() => validateCpmModel(result));
});

test('pilot results need every key and real evidence from a permitted channel', () => {
  const items = [{ key: 's', factorId: 'social' }, { key: 'p', factorId: 'product_service' }];
  const sample = { evidence: [{ id: 'e1', channel: 'website' }] };
  assert.throws(() => readPilot({ results: [{ key: 's', measurable: true, level: 2 }] }, items, sample), /ناقص/);
  assert.deepEqual(readPilot({ results: items.map(item => ({ key: item.key, measurable: true, level: 2, evidenceIds: ['e1'] })) }, items, sample), { s: 0, p: 2 });
  assert.equal(readPilot({ results: items.map(item => ({ key: item.key, measurable: true, level: 2, evidenceIds: ['e9'] })) }, items, sample).p, 0);
  assert.equal(readPilot({ results: items.map(item => ({ key: item.key, measurable: false, level: null })) }, items, sample).p, null);
});

test('large Persian data stays inside the prompt budgets and offer pages keep earlier evidence IDs', () => {
  const long = n => `متن ${n} ` + 'خدمات و قیمت مشاوره '.repeat(300);
  const brand = n => ({ name: `برند ${n}`, website: `https://b${n}.test`, instagramHandle: `b${n}`, instagramData: { biography: long('بیو') }, instagramPosts: Array.from({ length: 12 }, (_, i) => ({ url: `https://i.test/${i}`, caption: long(i) })), websiteData: { pages: Array.from({ length: 12 }, (_, i) => ({ url: `https://b${n}.test/${i === 9 ? 'pricing' : i}`, title: `صفحه ${i}`, text: long(i) })) } });
  const brands = Array.from({ length: 12 }, (_, i) => brand(i));
  const evidence = businessEvidence(brands[0]);
  assert.match(evidence.at(-1).url, /pricing/);
  const short = structuredClone(brands[0]); short.websiteData.pages.length = 6;
  assert.deepEqual(evidence.slice(0, -1).map(e => [e.id, e.url]), businessEvidence(short).map(e => [e.id, e.url]));
  const design = selectDesignEvidence(brands);
  assert.equal(new Set(design.map(item => item.business)).size, 12);
  assert.ok(new TextEncoder().encode(JSON.stringify(design)).length <= 24000);
  const samples = pilotSample(brands);
  assert.equal(samples.length, 6); assert.equal(samples[0].index, 0);
  const items = Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, factorId: 'product_service', label: 'معیار', definition: 'تعریف '.repeat(30), levels: ['سطح '.repeat(30)] }));
  assert.doesNotThrow(() => promptBudget(pilotPrompt(items, samples[0])));
});

test('silence of every brand keeps an indicator, while disclosure-only ones are replaced', () => {
  const value = model();
  value.factors[3].dependentVariables[0].independentVariables[1].label = 'اعلام قیمت دلاری';
  const result = applyPilot(value, [0, 1, 3, 2].map(level => ({ ...pilot(value, [], level), 'industry_specific/g/industry_specific_a': 0 })));
  assert.deepEqual(ids(result, 'industry_specific'), ['industry_specific_a', 'industry_specific_c', 'candidate_i1']);
  const kept = result.factors[3].dependentVariables[0].independentVariables[0].measurability;
  assert.equal(kept.passed, true); assert.equal(kept.mentioned, 0);
  assert.match(result.removedCriteria.find(item => item.id === 'industry_specific_b').reason, /مقایسه نمی‌کند/);
});

test('a reviewed brand that never mentions a tested strength scores zero, an uncollected brand stays unscored', () => {
  const factor = { id: 'product_service', dependentVariables: [{ id: 'g', independentVariables: [{ ...criterion('intro', 'داشتن جلسه آشنایی'), measurability: { passed: true } }, criterion('operator'), { ...criterion('photo', 'کیفیت عکس'), measurability: { passed: true } }] }] };
  const scores = { product_service: { dependentScores: { g: { independentScores: { intro: { rawScore: null }, operator: { rawScore: null }, photo: { rawScore: null } } } } } };
  const read = value => value.product_service.dependentScores.g.independentScores;
  const result = read(scoreSilenceAsZero(factor, scores, [{ id: 'e1', channel: 'website', excerpt: 'متن' }]));
  assert.equal(result.intro.rawScore, 0); assert.deepEqual(result.intro.evidenceIds, ['e1']);
  assert.equal(result.operator.rawScore, null); assert.equal(result.photo.rawScore, null);
  assert.equal(read(scoreSilenceAsZero(factor, scores, [{ id: 'e1', channel: 'instagram', excerpt: 'بیو' }])).intro.rawScore, null);
  assert.equal(read(scoreSilenceAsZero(factor, scores, [{ id: 'e1', channel: 'instagram', excerpt: 'بیو' }], { siteStatus: 'inactive' })).intro.rawScore, 0);
  assert.equal(read(scores).intro.rawScore, null);
});

test('collaborations are counted without the brand own pages', () => {
  const { publicSignals } = businessEvidence({ instagramHandle: 'azitamovahed', instagramData: { biography: 'بیو', followersCount: 10 }, instagramPosts: [
    { caption: 'با @guest.name.', coauthorProducers: [{ username: 'azitamovahed_' }], videoPlayCount: 50 }, { caption: 'متن', taggedUsers: [{ username: 'studio' }], paidPartnership: true }, { caption: '@azitamovahed' }] })[0].metrics;
  assert.deepEqual(publicSignals, { postsReviewed: 3, postsWithOtherAccounts: 2, otherAccounts: ['guest.name', 'studio'], paidPartnershipPosts: 1, medianVideoViews: 50 });
});

test('removing an indicator does not double the weight of its neighbour', () => {
  const value = model(), factor = value.factors.find(item => item.id === 'product_service');
  const [a, b, c] = factor.dependentVariables[0].independentVariables;
  const extra = { ...structuredClone(c), id: 'product_service_d' };
  factor.dependentVariables = [{ id: 'g', label: 'g', weight: .5, independentVariables: [a, b].map(item => ({ ...item, weight: .5 })) }, { id: 'h', label: 'h', weight: .5, independentVariables: [c, extra].map(item => ({ ...item, weight: .5 })) }];
  const result = applyPilot(value, [pilot(value, ['product_service_a'])]).factors.find(item => item.id === 'product_service');
  assert.ok(Math.abs(result.dependentVariables[0].weight - 1 / 3) < .001);
});

test('publishing a book is a strength, while publishing a price is only disclosure', () => {
  for (const label of ['انتشار کتاب و آثار تألیفی', 'داشتن مدرک معتبر جهانی', 'تنوع در روش‌های ارائه خدمت']) assert.equal(isDisclosureLabel(label), false);
  for (const label of ['اعلام قیمت به دلار', 'انتشار قیمت خدمات', 'شفافیت شرایط']) assert.equal(isDisclosureLabel(label), true);
});

test('follower counts reach the pilot even when no post was collected', () => {
  const [sample] = pilotSample([{ name: 'برند', instagramHandle: 'brand', instagramData: { biography: 'بیو', followersCount: 1438761 } }]);
  assert.match(pilotPrompt([{ key: 'k', factorId: 'industry_specific', label: 'شناخته‌شده بودن بین مخاطبان' }], sample), /1438761/);
});

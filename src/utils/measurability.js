// Two cases must stay apart. When this app has no means to judge an indicator
// (image quality, real outcomes), the indicator is removed. When it could be
// judged but a brand says nothing about it, the brand scores zero: customers do
// not see that strength either. Proposed indicators are tried on real brands
// before the operator sees them; the ones that fail are replaced or labelled.
import { promptBudget } from './analysisStages.js';
import { businessEvidence } from './researchEvidence.js';
import { fixedDigitalCriterion, needsVisualReview, isUnscorableDigitalCriterion } from './socialCriteria.js';
import { RESEARCH_RULES } from './researchPolicy.js';

export const DESIGNED_FACTORS = ['product_service', 'industry_specific'];
export const PILOT_BRANDS = 6;
const MIN_CRITERIA = 3;
// «Published the price» is evidence, not something a customer ranks brands by.
export const isDisclosureLabel = label => /^(?:اعلام|انتشار (?:قیمت|هزینه|شرایط)|درج|ذکر|شفافیت|وضوح|مشخص بودن|روشن بودن|معرفی)(?:\s|$)/.test(String(label || '').trim());
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;
const round = value => Number(value.toFixed(4));

export function normalizeWeights(items) {
  const total = items.reduce((sum, item) => sum + Number(item.weight || 0), 0);
  items.forEach(item => { item.weight = round(total ? Number(item.weight || 0) / total : 1 / items.length); });
  if (items.length) items.at(-1).weight = round(1 - items.slice(0, -1).reduce((sum, item) => sum + item.weight, 0));
  return items;
}

/** Remove fixed indicators that no stage of this app can score. Never use on a locked model. */
export function dropUnscorableCriteria(model) {
  const next = structuredClone(model);
  for (const factor of next.factors || []) {
    let changed = false;
    for (const group of factor.dependentVariables) {
      const kept = group.independentVariables.filter(criterion => !isUnscorableDigitalCriterion(criterion));
      if (kept.length === group.independentVariables.length) continue;
      group.independentVariables = normalizeWeights(kept);
      changed = true;
    }
    if (!changed) continue;
    factor.dependentVariables = normalizeWeights(factor.dependentVariables.filter(group => group.independentVariables.length));
  }
  return next;
}

/** First source of every brand on each channel, then further pages and posts while there is room. */
export function selectDesignEvidence(brands, maxBytes = 24000) {
  const queues = brands.map((business, index) => {
    const evidence = businessEvidence(business).filter(item => item.excerpt && item.metrics?.auditType !== 'html_checks');
    return ['website', 'instagram'].map(channel => evidence.filter(item => item.channel === channel)
      .map(item => ({ id: `b${index + 1}:${item.id}`, business: business.name, channel, url: item.url, excerpt: item.excerpt.slice(0, 350), ...(item.metrics?.followers != null ? { metrics: { followers: item.metrics.followers, publicSignals: item.metrics.publicSignals } } : {}) })));
  });
  const selected = []; let size = 2;
  for (let round = 0; round < 3; round++) for (const channels of queues) for (const queue of channels) {
    const item = queue[round];
    if (!item) continue;
    const next = bytes(item) + 1;
    if (size + next > maxBytes) continue;
    size += next; selected.push(item);
  }
  return selected;
}

const candidateKey = candidate => `candidate:${candidate.id}`;
/** Designed criteria and candidates. Fixed social and website criteria have their own measured rules. */
export function pilotItems(model) {
  const item = (key, factorId, criterion) => ({ key, factorId, label: criterion.label, definition: criterion.definition,
    levels: (criterion.scoring?.rubricLevels || []).map(level => `${level.score}: ${level.description}`) });
  return [
    ...model.factors.flatMap(factor => factor.dependentVariables.flatMap(group => group.independentVariables
      .filter(criterion => !fixedDigitalCriterion(criterion)).map(criterion => item(`${factor.id}/${group.id}/${criterion.id}`, factor.id, criterion)))),
    ...(model.factorCandidatePool || []).map(candidate => item(candidateKey(candidate), candidate.suggestedFactorId, { ...candidate.proposedCriterion, label: candidate.label })),
  ];
}

export function pilotSample(brands) {
  return brands.map((business, index) => ({ business, index, evidence: businessEvidence(business).filter(item => item.excerpt && item.metrics?.auditType !== 'html_checks') }))
    .filter(item => item.evidence.length)
    // The target always takes part; the rest are the brands with the most data.
    .sort((a, b) => (b.index === 0) - (a.index === 0) || b.evidence.length - a.evidence.length || a.index - b.index)
    .slice(0, PILOT_BRANDS);
}

export function pilotPrompt(items, sample, config = {}) {
  const build = (size, count) => {
    // Alternate channels so a smaller budget never removes one channel entirely.
    const queues = ['website', 'instagram'].map(channel => sample.evidence.filter(item => item.channel === channel));
    const others = sample.evidence.filter(item => !['website', 'instagram'].includes(item.channel));
    const ordered = [...Array.from({ length: Math.max(...queues.map(queue => queue.length)) }, (_, i) => queues.map(queue => queue[i])).flat().filter(Boolean), ...others];
    return `${RESEARCH_RULES}\nTask:\nPilot test of proposed indicators on one business. The indicators compare competing brands the way a customer ranks them. For each indicator choose the level that best describes this business, judging all supplied text and metrics together as evidence of the underlying strength. Cite the items that support the level. measurable is about the kind of indicator, not about this business: false only when public pages, post captions, profile text and the supplied metrics could never answer it for any business, for example image or video quality, real service outcomes or private data. When it is measurable but this business says nothing about it, return measurable true and level 0; this overrides the general rule about missing evidence. Never choose a level from general reputation or from your own knowledge of the brand. Return every key exactly once.\nData:\n${JSON.stringify({ business: sample.business.name, indicators: items, evidence: ordered.slice(0, count).map(item => ({ id: item.id, channel: item.channel, excerpt: item.excerpt.slice(0, size), ...(item.metrics?.followers != null ? { metrics: { followers: item.metrics.followers, verified: item.metrics.verified, category: item.metrics.category, publicSignals: item.metrics.publicSignals } } : {}) })) })}\nOutput: {"results":[{"key":"...","measurable":true,"level":0,"evidenceIds":["e1"]}]}`;
  };
  for (const [size, count] of [[800, 24], [500, 20], [350, 16], [250, 10]]) {
    const prompt = build(size, count);
    try { promptBudget(prompt, config); return prompt; } catch (error) { if (error.code !== 'PROMPT_BUDGET') throw error; }
  }
  return build(200, 6);
}

export function readPilot(value, items, sample) {
  const results = new Map((Array.isArray(value?.results) ? value.results : []).map(item => [item?.key, item]));
  const missing = items.filter(item => !results.has(item.key) || typeof results.get(item.key).measurable !== 'boolean' || (results.get(item.key).measurable && typeof results.get(item.key).level !== 'number'));
  if (missing.length) throw new Error(`نتیجه آزمایش این شاخص‌ها ناقص است: ${missing.map(item => item.key).join('، ')}`);
  const channels = new Map(sample.evidence.map(item => [item.id, item.channel]));
  // Same channel rules as final scoring, so a pass here can really be scored later.
  const usable = (id, factorId) => channels.has(id) && (factorId === 'website' ? channels.get(id) === 'website' : factorId === 'social' ? channels.get(id) !== 'website' : true);
  return Object.fromEntries(items.map(item => {
    const result = results.get(item.key);
    if (!result.measurable) return [item.key, null];
    // A level above zero needs a source; without one the brand showed nothing.
    return [item.key, Array.isArray(result.evidenceIds) && result.evidenceIds.some(id => usable(id, item.factorId)) ? result.level : 0];
  }));
}

/**
 * A tested indicator that a reviewed brand never mentions scores the lowest
 * level, and so does a brand whose site failed every attempt. Other brands with
 * nothing collected stay unscored, because then the gap is ours.
 */
export function scoreSilenceAsZero(factor, factorScores, evidence, { siteStatus } = {}) {
  if (!DESIGNED_FACTORS.includes(factor.id)) return factorScores;
  const read = evidence.filter(item => item.excerpt && item.metrics?.auditType !== 'html_checks');
  const pages = read.filter(item => item.channel === 'website'), posts = read.filter(item => item.channel === 'instagram');
  if (!read.length || (!siteStatus && !pages.length && posts.length < 4)) return factorScores;
  const reviewed = [...pages.slice(0, 2), ...posts.slice(0, 2)].map(item => item.id);
  const next = structuredClone(factorScores);
  for (const group of factor.dependentVariables) for (const criterion of group.independentVariables) {
    const scores = next?.[factor.id]?.dependentScores?.[group.id]?.independentScores;
    if (!scores || !criterion.measurability?.passed || needsVisualReview(criterion) || (scores[criterion.id]?.rawScore ?? null) !== null) continue;
    scores[criterion.id] = { rawScore: Number(criterion.scoring?.min ?? 0), evidenceIds: reviewed, evidence: siteStatus ? `${siteStatus === 'not_found' ? 'سایتی برای برند ثبت نشده' : 'سایت برند در دو بار تلاش باز نشد'} و در صفحه اینستاگرام اشاره‌ای به این مورد دیده نشد؛ نمره صفر.` : 'در صفحه‌ها و پست‌های بررسی‌شده این برند اشاره‌ای به این مورد نشد؛ نمره صفر.' };
  }
  return next;
}

/** Remove what cannot be judged at all, and fill gaps from tested candidates. */
export function applyPilot(model, pilots) {
  const next = structuredClone(model);
  const tested = pilots.length;
  if (!tested) return next;
  const needed = Math.ceil(tested / 2);
  const measure = (key, criterion) => {
    const visual = needsVisualReview(criterion), disclosure = isDisclosureLabel(criterion.label);
    const levels = visual ? [] : pilots.map(pilot => pilot[key]).filter(level => level != null);
    // Zero for many or all brands is a finding about the market, not a reason to drop it.
    return { tested, supported: levels.length, mentioned: levels.filter(level => level > 0).length, passed: !disclosure && levels.length >= needed,
      ...(visual ? { visual: true } : {}), ...(disclosure ? { disclosure: true } : {}) };
  };
  const reason = result => result.visual ? 'این مورد به دیدن عکس یا ویدئو نیاز دارد و از متن قابل سنجش نیست.' : result.disclosure ? 'این مورد فقط می‌گوید برند چیزی را نوشته یا نه؛ مشتری با آن برندها را مقایسه نمی‌کند.' : 'این مورد با متن سایت، پست‌ها و آمار صفحه قابل سنجش نیست.';
  const removed = [];
  const pool = next.factorCandidatePool || [];
  for (const candidate of pool) {
    candidate.measurability = measure(candidateKey(candidate), { id: candidate.id, label: candidate.label });
    if (candidate.measurability.passed) continue;
    Object.assign(candidate, { status: 'excluded', recommendation: 'exclude', classificationReason: `${reason(candidate.measurability)} ${candidate.classificationReason || ''}`.trim() });
  }
  for (const factor of next.factors) {
    if (!DESIGNED_FACTORS.includes(factor.id)) continue;
    const entries = factor.dependentVariables.flatMap(group => group.independentVariables.map(criterion => {
      criterion.measurability = measure(`${factor.id}/${group.id}/${criterion.id}`, criterion);
      return { group, criterion };
    }));
    const failed = entries.filter(({ criterion }) => !criterion.measurability.passed);
    let kept = entries.length - failed.length;
    const promoted = pool.filter(candidate => candidate.measurability.passed && !candidate.alreadyIncluded && candidate.suggestedFactorId === factor.id)
      .sort((a, b) => b.measurability.supported - a.measurability.supported || b.measurability.mentioned - a.measurability.mentioned).slice(0, Math.max(0, MIN_CRITERIA - kept));
    kept += promoted.length;
    // One indicator must not decide a whole factor: keep the best of the weak
    // ones, visibly labelled, but only if some brand could be placed on it.
    const byData = [...failed].sort((a, b) => b.criterion.measurability.supported - a.criterion.measurability.supported);
    for (const item of byData) {
      if (kept >= MIN_CRITERIA || (kept && !item.criterion.measurability.supported)) break;
      failed.splice(failed.indexOf(item), 1); kept++;
    }
    for (const { group, criterion } of failed) {
      // Remove its share from the section too, so a neighbour does not inherit it.
      const total = group.independentVariables.reduce((sum, item) => sum + Number(item.weight || 0), 0);
      if (total) group.weight = Number(group.weight) * (1 - Number(criterion.weight || 0) / total);
      group.independentVariables = group.independentVariables.filter(item => item !== criterion);
      removed.push({ factorId: factor.id, id: criterion.id, label: criterion.label, reason: reason(criterion.measurability) });
    }
    factor.dependentVariables = normalizeWeights(factor.dependentVariables.filter(group => group.independentVariables.length));
    if (promoted.length) {
      const label = 'معیارهای جایگزین قابل سنجش';
      const share = promoted.length / kept;
      factor.dependentVariables.forEach(group => { group.weight = Number(group.weight) * (1 - share); });
      factor.dependentVariables.push({ id: `measured_${factor.id}`, label, weight: share, reason: 'جایگزین شاخص‌هایی که با داده موجود قابل سنجش نبودند.',
        independentVariables: promoted.map(candidate => ({ ...candidate.proposedCriterion, id: `candidate_${String(candidate.id).replace(/^candidate_/, '')}`, label: candidate.label, weight: 1 / promoted.length, measurability: candidate.measurability })) });
      for (const candidate of promoted) Object.assign(candidate, { status: 'included', alreadyIncluded: true, selectedFactorId: factor.id, existingPath: `${factor.label} ← ${label} ← ${candidate.label}` });
    }
    normalizeWeights(factor.dependentVariables);
    factor.dependentVariables.forEach(group => normalizeWeights(group.independentVariables));
  }
  next.removedCriteria = removed;
  next.pilotBrands = tested;
  return next;
}

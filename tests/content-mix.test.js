import test from 'node:test';
import assert from 'node:assert/strict';
import { captionEnds, configureContentMix, contentMixSummary, contentMixText, measuredContentMix, mixPosts, readLabels, readTopics, reviewContentMix } from '../src/utils/contentMix.js';
import { calculateCpmRow } from '../src/utils/cpm.js';

const topics = Array.from({ length: 8 }, (_, i) => `موضوع ${i + 1}`);
const criterion = { id: 'content_pillars', label: 'ستون‌ها', weight: 1, scoring: { type: 'range', min: 0, max: 3, normalization: 'min-max' } };
const review = posts => ({ name: 'A', instagramHandle: 'a', posts: posts.map(([format, goal, topic], i) => ({ url: `https://www.instagram.com/p/${i}/`, format, goals: goal === 'other' ? [] : [goal], topic })) });
const mix = { version: 1, topics };
const repeat = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test('full variety scores three; a page of only reels with one goal and one topic scores low', () => {
  const full = review(repeat(30, i => [['videos', 'carousels', 'photos'][i % 3], ['sales', 'engagement', 'branding'][i % 3], (i % 5) + 1]));
  assert.equal(contentMixSummary(mix, full).rawScore, 3);
  const flat = contentMixSummary(mix, review(repeat(30, () => ['videos', 'engagement', 1])));
  assert.deepEqual(flat.parts, { format: 0, goal: 1 / 3, topic: 0.2 }); assert.equal(flat.rawScore, 0.53);
});
test('a single stray post adds no format and only a small part of a goal or topic', () => {
  const data = contentMixSummary(mix, review([...repeat(29, () => ['videos', 'other', null]), ['photos', 'sales', 2]]));
  assert.equal(data.parts.format, 0); assert.equal(data.formats.photos, 1);
  assert.equal(data.rawScore, 0.21); // a third of the sales mark and half of one topic
});
test('labels must cover every post and stay inside the shared lists', () => {
  const business = { name: 'A', instagramHandle: 'a', instagramPosts: [{ caption: 'x', type: 'Sidecar', url: 'u1' }, { caption: 'y', type: 'Video', url: 'u2' }, { error: 'blocked' }] };
  assert.equal(mixPosts(business).length, 2);
  assert.deepEqual(readLabels({ posts: [{ n: 1, sales: true, engagement: true, branding: false, topic: 2 }, { n: 2, sales: false, engagement: false, branding: false, topic: null }] }, business, topics).posts.map(p => p.format), ['carousels', 'videos']);
  assert.throws(() => readLabels({ posts: [{ n: 1, sales: true, engagement: true, branding: false, topic: 2 }] }, business, topics));
  assert.throws(() => readLabels({ posts: [{ n: 1, sales: true, engagement: true, branding: false, topic: 9 }, { n: 2, sales: false, engagement: false, branding: false, topic: null }] }, business, topics));
  assert.throws(() => readTopics({ topics: ['a', 'a'] }));
});
test('the counted score replaces the model score only when the review exists', () => {
  const model = { factors: [{ id: 'social', label: 'سوشال', weight: 1, dependentVariables: [{ id: 'g', label: 'g', weight: 1, independentVariables: [criterion] }] }] };
  const given = { factorScores: { social: { dependentScores: { g: { independentScores: { content_pillars: { rawScore: 3, evidence: 'x', evidenceIds: [] } } } } } } };
  const read = row => row.factorScores.social.dependentScores.g.independentScores.content_pillars;
  assert.equal(read(calculateCpmRow(model, given, { name: 'A' })).rawScore, 3);
  const scored = read(calculateCpmRow(model, given, { name: 'A', strictEvidence: true, contentMix: { mix, review: review(repeat(30, () => ['videos', 'engagement', 1])) } }));
  assert.equal(scored.rawScore, 0.53); assert.match(scored.evidence, /ریلز ۳۰/); assert.ok(scored.evidencePosts.length);
  assert.equal(measuredContentMix({ ...criterion, scoring: { type: 'binary' } }, { mix, review: review([['videos', 'sales', 1]]) }), undefined);
  assert.equal(contentMixText(null, null), '');
  assert.match(configureContentMix({ dependentVariables: [{ independentVariables: [{ ...criterion }] }] }).dependentVariables[0].independentVariables[0].definition, /کروسل/);
});
test('brands without posts are left out and no posts at all makes no request', async () => {
  assert.equal(await reviewContentMix({ target: {}, businesses: [{ name: 'A' }], run: () => assert.fail(), map: null }), null);
});
test('the closing question of a long caption reaches the model, its hashtags do not', () => {
  const text = captionEnds({ caption: `${'متن '.repeat(400)} تو کدام را انتخاب می‌کنی؟ #کتاب #خودآگاهی` });
  assert.match(text, /انتخاب می‌کنی؟$/); assert.ok(text.length < 600);
  assert.equal(captionEnds({ caption: '#کتاب #رشد' }), '#کتاب #رشد');
});

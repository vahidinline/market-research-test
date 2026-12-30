import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { gridPosts, readLayoutReview, collectLayoutReviews, layoutReviewFor } from '../src/utils/instagramLayout.js';
import { composeGrid, composeSheets, coverHost, instagramGrid } from '../server/instagramGrid.mjs';
import { upstreamBody, validImages } from '../server/providers.mjs';
import { measuredVisualScore, readVisualQuality } from '../src/utils/visualQuality.js';
import { calculateCpmRow } from '../src/utils/cpm.js';
import { restoreSocialCriteria, DIGITAL_CRITERIA_GROUPS } from '../src/utils/socialCriteria.js';
import { workerUsers } from '../server/auth.mjs';
import { installReportTransport } from '../src/utils/reportFetch.js';

const posts = count => Array.from({ length: count }, (_, i) => ({ shortCode: `p${i}`, ownerUsername: 'brand', displayUrl: `https://x.cdninstagram.com/${i}.jpg`, timestamp: new Date(Date.UTC(2026, 11, 28 - i)).toISOString() }));
const business = (name, count) => ({ name, instagramHandle: name, instagramPosts: posts(count) });
const arrangement = { pattern: 'columns', consistentRows: [1, 2, 3], summary: 'ستون‌ها ترتیب ثابت دارند.' };
const answer = { arrangement, harmony: { harmoniousRows: [1, 2, 3, 4], summary: 'رنگ گرم تکرار شده است.' }, observations: [{ rows: [1, 2], text: 'ستون وسط متن دارد.' }] };
const aspect = (score, posts = [1, 2]) => ({ score, posts, note: 'توضیح کوتاه' });
const quality = { aspects: { light: aspect(3), composition: aspect(2), text: aspect(3), finish: aspect(3) } };
const urls = Array.from({ length: 12 }, (_, i) => `https://www.instagram.com/p/p${i}/`);
const tile = color => sharp({ create: { width: 216, height: 288, channels: 3, background: color } }).jpeg().toBuffer();

test('grid follows profile order, removes duplicates and keeps full rows only', () => {
  const list = posts(11); list[5].isPinned = true;
  const grid = gridPosts([...list, list[0], { error: 'restricted' }]);
  assert.equal(grid.length, 9);
  assert.deepEqual(grid.slice(0, 3).map(item => item.shortCode), ['p5', 'p0', 'p1']);
  assert.equal(gridPosts(posts(40)).length, 27);
});
test('verdict follows the share of matching rows and ignores invalid rows', () => {
  assert.equal(readLayoutReview({ ...answer, arrangement: { ...arrangement, consistentRows: [1, 2, 3, 3, 99] } }, 4).verdict, 'yes');
  assert.equal(readLayoutReview(answer, 9).verdict, 'partial');
  const none = readLayoutReview({ ...answer, arrangement: { ...arrangement, consistentRows: [1] }, harmony: { ...answer.harmony, harmoniousRows: [1, 2, 3, 4, 5, 6, 7] } }, 9);
  assert.equal(none.verdict, 'no'); assert.equal(none.pattern, 'none'); assert.equal(none.harmony.verdict, 'yes'); // Harmony does not need an arrangement.
  assert.throws(() => readLayoutReview({ ...answer, arrangement: { ...arrangement, pattern: 'constructor' } }, 4));
  assert.throws(() => readLayoutReview({ ...answer, observations: [] }, 4));
});
test('covers come only from Instagram image hosts over HTTPS', () => {
  assert.ok(coverHost('https://scontent.cdninstagram.com/a.jpg'));
  for (const url of ['http://a.cdninstagram.com/a', 'https://cdninstagram.com.evil.test/a', 'https://evilfbcdn.net/a', 'x']) assert.equal(coverHost(url), false);
});
test('composite places covers in order and marks missing ones grey', async () => {
  const { image, preview } = await composeGrid([await tile('#f00'), await tile('#0f0'), null]);
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 25);
  assert.ok(near(pixel(150, 150), [255, 0, 0])); assert.ok(near(pixel(370, 150), [0, 255, 0])); assert.ok(near(pixel(590, 150), [200, 200, 200]));
  assert.equal((await sharp(preview).metadata()).width, 360);
});
test('grid endpoint requires root, validates input and reports missing covers', async () => {
  const cover = await tile('#00f');
  const db = { collection: () => ({ findOne: async ({ _id }) => ({ _id, role: _id === 'root' ? 'root' : 'member' }) }) };
  const call = (covers, user = 'root') => { const request = new Request('http://localhost/api/instagram-grid', { method: 'POST', body: JSON.stringify({ covers }) }); workerUsers.set(request, user); return instagramGrid(request, db, async url => url === 'bad' ? null : cover); };
  const result = await (await call(['a', 'bad', 'c'])).json();
  assert.equal(result.loaded, 2); assert.deepEqual(result.missing, [1]); assert.ok(validImages([{ mimeType: 'image/jpeg', data: result.image }]));
  assert.equal((await (await call(['bad', 'bad', 'bad'])).json()).image, undefined);
  await assert.rejects(call(['a', 'b']), { status: 400 });
  await assert.rejects(call(['a', 'b', 'c'], 'member'), { status: 403 });
});
test('images are added for each provider and text requests stay unchanged', () => {
  const images = [{ mimeType: 'image/jpeg', data: 'QUJD' }];
  assert.deepEqual(upstreamBody({ type: 'gemini' }, 'x', 10).contents[0].parts, [{ text: 'x' }]);
  assert.equal(upstreamBody({ type: 'anthropic' }, 'x', 10).messages[0].content, 'x');
  assert.equal(upstreamBody({ type: 'openai' }, 'x', 10).messages[1].content, 'x');
  assert.equal(upstreamBody({ type: 'gemini' }, 'x', 10, images).contents[0].parts[0].inline_data.data, 'QUJD');
  assert.equal(upstreamBody({ type: 'anthropic' }, 'x', 10, images).messages[0].content[0].source.data, 'QUJD');
  assert.match(upstreamBody({ type: 'openai' }, 'x', 10, images).messages[1].content[0].image_url.url, /^data:image\/jpeg;base64,QUJD$/);
  assert.equal(validImages([{ mimeType: 'image/svg+xml', data: 'QUJD' }]), false); assert.equal(validImages('x'), false);
});
test('one failed page does not stop others, and an earlier result survives expired links', async t => {
  t.after(() => installReportTransport(undefined));
  let expired = false;
  installReportTransport(async (_path, options) => { const { covers } = JSON.parse(options.body); return Response.json(expired ? { loaded: 0, missing: [] } : { loaded: covers.length, missing: [], image: 'QUJD', preview: 'QUJD', sample: covers.map((_, i) => i).slice(0, 12), sheets: ['QUJD', 'QUJD'] }); });
  let calls = 0;
  const analyze = async (prompt, images) => { if (/execution quality/.test(prompt)) { assert.equal(images.length, 2); return quality; } assert.equal(images.length, 1); return ++calls === 1 ? {} : answer; };
  const first = await collectLayoutReviews({ businesses: [business('brand', 12), business('small', 5), { name: 'none', instagramHandle: '', instagramPosts: [] }], analyze });
  assert.deepEqual(first.reviews.map(item => item.status), ['reviewed', 'unavailable', 'unavailable']);
  assert.equal(calls, 2); // The incomplete answer was asked again once.
  assert.equal(layoutReviewFor(first, { instagramHandle: '@Brand' }).verdict, 'yes');
  assert.equal(first.reviews[0].visualQuality.status, 'scored');
  expired = true;
  const second = await collectLayoutReviews({ businesses: [business('brand', 12)], analyze, previous: first });
  assert.equal(second.reviews[0].status, 'reviewed'); assert.match(second.reviews[0].retryNote, /منقضی/);
});

test('quality sheets number every cover and stay within the image limit', async () => {
  const cover = await tile('#00f');
  const sheets = await composeSheets(Array(12).fill(cover));
  assert.equal(sheets.length, 2);
  assert.ok(validImages(sheets.map(sheet => ({ mimeType: 'image/jpeg', data: sheet.toString('base64') }))));
  assert.equal((await composeSheets(Array(9).fill(cover))).length, 2);
});
test('visual score is a rounded mean of evidenced aspects; captions without text do not lower it', () => {
  const criterion = { id: 'visual_quality', scoring: { type: 'range', min: 0, max: 3 } };
  const score = value => measuredVisualScore(criterion, readVisualQuality(value, urls));
  assert.equal(score(quality).rawScore, 3); assert.deepEqual(score(quality).evidencePosts, urls.slice(0, 2));
  assert.equal(score({ aspects: { ...quality.aspects, light: aspect(0), composition: aspect(1), text: { score: null } } }).rawScore, 1);
  for (const bad of [{ ...quality.aspects, light: { score: null } }, { ...quality.aspects, light: aspect(4) }, { ...quality.aspects, light: aspect(2, [99]) }]) assert.throws(() => readVisualQuality({ aspects: bad }, urls));
  assert.equal(measuredVisualScore({ ...criterion, scoring: { type: 'range', min: 0, max: 10 } }, readVisualQuality(quality, urls)), undefined);
  assert.equal(measuredVisualScore({ ...criterion, id: 'channel_structure' }, readVisualQuality(quality, urls)), undefined);
  assert.equal(measuredVisualScore(criterion, readVisualQuality(quality, urls.slice(0, 5))), undefined);
});
test('CPM uses the cover review only for visual quality and raises coverage by its weight', () => {
  const social = structuredClone(DIGITAL_CRITERIA_GROUPS[0]); social.weight = 1;
  const model = restoreSocialCriteria({ factors: [social] });
  const factorScores = Object.fromEntries(model.factors.map(f => [f.id, { dependentScores: Object.fromEntries(f.dependentVariables.map(g => [g.id, { independentScores: Object.fromEntries(g.independentVariables.map(c => [c.id, { rawScore: 1, evidence: 'متن', evidenceIds: ['e1'] }])) }])) }]));
  const row = visualReview => calculateCpmRow(model, { factorScores }, { name: 'Brand', strictEvidence: true, evidenceIds: ['e1'], visualReview });
  const without = row(), scored = row(readVisualQuality(quality, urls));
  const items = scored.factorScores.social.dependentScores.social_content_quality.independentScores;
  assert.equal(items.visual_quality.rawScore, 3); assert.equal(items.visual_quality.status, 'scored');
  assert.equal(items.candidate_creative_script_visual_quality.rawScore, null);
  assert.equal(scored.factorScores.social.dependentScores.social_page_standards.independentScores.channel_structure.rawScore, null);
  assert.ok(Math.abs(scored.coverage - without.coverage - 0.25 * 0.3333) < 0.001);
  assert.equal(without.factorScores.social.dependentScores.social_content_quality.independentScores.visual_quality.status, 'needs_visual_review');
});

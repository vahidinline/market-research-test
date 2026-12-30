import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { gridPosts, majorityHarmony, readHarmony, collectLayoutReviews, layoutReviewFor } from '../src/utils/instagramLayout.js';
import { collectHighlightTitles, readHighlights } from '../src/utils/instagramHighlights.js';
import { composeGrid, composeSheets, coverHost, instagramGrid } from '../server/instagramGrid.mjs';
import { upstreamBody, validImages } from '../server/providers.mjs';
import { measuredVisualScore, readVisualQuality } from '../src/utils/visualQuality.js';
import { calculateCpmRow } from '../src/utils/cpm.js';
import { restoreSocialCriteria, DIGITAL_CRITERIA_GROUPS } from '../src/utils/socialCriteria.js';
import { workerUsers } from '../server/auth.mjs';
import { installReportTransport } from '../src/utils/reportFetch.js';

const posts = count => Array.from({ length: count }, (_, i) => ({ shortCode: `p${i}`, ownerUsername: 'brand', displayUrl: `https://x.cdninstagram.com/${i}.jpg`, timestamp: new Date(Date.UTC(2026, 11, 28 - i)).toISOString() }));
const business = (name, count) => ({ name, instagramHandle: name, instagramPosts: posts(count) });
const answer = { harmoniousRows: [1, 2, 3], summary: 'رنگ گرم تکرار شده است.' };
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
test('harmony follows the share of matching rows and ignores invalid rows', () => {
  assert.equal(readHarmony({ ...answer, harmoniousRows: [1, 2, 3, 3, 99] }, 4).verdict, 'yes');
  assert.equal(readHarmony(answer, 9).verdict, 'partial');
  assert.equal(readHarmony({ ...answer, harmoniousRows: [1] }, 9).verdict, 'no');
  assert.throws(() => readHarmony({ summary: 'x' }, 4));
});
test('harmony keeps the majority of three answers and needs two that agree', () => {
  const vote = (...rows) => readHarmony({ harmoniousRows: rows, summary: `s${rows.length}` }, 4);
  const yes = vote(1, 2, 3), partial = vote(1, 2), no = vote();
  assert.equal(majorityHarmony([no, yes, yes]).verdict, 'yes'); assert.equal(majorityHarmony([no, yes, no]).verdict, 'no');
  const spread = majorityHarmony([yes, no, partial]);
  assert.equal(spread.verdict, 'partial'); assert.equal(spread.summary, 's2'); assert.deepEqual(spread.votes, ['yes', 'no', 'partial']);
  assert.equal(majorityHarmony([yes, yes]).verdict, 'yes');
  assert.equal(majorityHarmony([yes, no]), null); assert.equal(majorityHarmony([yes]), null);
});
const titles = ['درباره من', 'خدمات', 'نظرات', 'رزرو', 'کرونا'];
const labels = list => ({ summary: 'خلاصه.', titles: list.map(([category, clear], i) => ({ number: i + 1, category, clear })) });
test('highlight verdict uses clear titles, essential topics and their order', () => {
  const good = readHighlights(labels([['about', true], ['services', true], ['trust', true], ['contact', true], ['other', true]]), titles);
  assert.equal(good.verdict, 'yes'); assert.deepEqual(good.missing, []);
  const hidden = readHighlights(labels([['personal', true], ['personal', true], ['event', true], ['other', true], ['about', true], ['services', true], ['trust', true]]), ['سفر', 'خانه', 'خبر', 'کتاب', 'درباره', 'خدمات', 'نظرات']);
  assert.equal(hidden.front, 0); assert.equal(hidden.verdict, 'partial');
  const poor = readHighlights(labels([['unclear', false], ['services', true], ['about', true], ['services', true]]), ['RTX', '✨', '🌿', 'خدمات']);
  assert.equal(poor.verdict, 'no'); assert.deepEqual(poor.items.map(item => item.issues), [['unclear'], ['no_text'], ['no_text'], []]);
  const repeated = readHighlights(labels([['services', true], ['services', true]]), ['خدمات مشاوره فردی من', 'خدمات مشاوره‌فردی من']);
  assert.deepEqual(repeated.items.map(item => item.issues), [['long'], ['duplicate', 'long']]);
  assert.throws(() => readHighlights(labels([['about', true]]), titles));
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
test('failed parts stay separate and earlier good parts survive', async t => {
  t.after(() => installReportTransport(undefined));
  let expired = false, input;
  installReportTransport(async (path, options) => {
    const body = JSON.parse(options.body);
    if (path === '/api/apify') { input = body; return expired ? Response.json({ error: 'x' }, { status: 502 }) : Response.json({ items: [
      ...titles.map((highlightTitle, i) => ({ type: 'highlight_tray', sourceUsername: 'brand', highlightId: `h${i}`, highlightTitle })), { type: 'highlight_tray', sourceUsername: 'brand', highlightId: 'h0', highlightTitle: titles[0] },
      { type: 'status', username: 'small', status: 'no_highlights' }] }); }
    return Response.json(expired ? { loaded: 0, missing: [] } : { loaded: body.covers.length, missing: [], image: 'QUJD', preview: 'QUJD', sample: body.covers.map((_, i) => i).slice(0, 12), sheets: ['QUJD', 'QUJD'] });
  });
  let calls = 0, blocked = false; const prompts = new Set();
  const analyze = async (prompt, images) => {
    if (/highlight titles/.test(prompt)) { assert.equal(images.length, 0); return labels([['about', true], ['services', true], ['trust', true], ['contact', true], ['other', true]]); }
    if (/execution quality/.test(prompt)) { assert.equal(images.length, 2); return quality; }
    prompts.add(prompt);
    if (blocked) { calls++; throw new Error('SAFETY'); }
    return ++calls === 1 ? {} : answer;
  };
  const businesses = [business('brand', 12), business('small', 5), { name: 'none', instagramHandle: '', instagramPosts: [] }];
  const first = await collectLayoutReviews({ businesses, analyze });
  assert.equal(input.input.expandHighlightItems, false); assert.deepEqual(input.input.usernames, ['brand', 'small']);
  assert.deepEqual(first.reviews.map(item => item.status), ['reviewed', 'unavailable', 'unavailable']);
  assert.deepEqual(first.reviews.map(item => item.highlights.status), ['reviewed', 'none', 'unavailable']);
  assert.equal(first.reviews[0].highlights.items.length, 5);
  assert.equal(calls, 4); assert.equal(prompts.size, 4); // Three votes plus one repeated incomplete answer, none identical.
  assert.equal(layoutReviewFor(first, { instagramHandle: '@Brand' }).harmony.verdict, 'yes');
  blocked = true; calls = 0;
  const partial = await collectLayoutReviews({ businesses: [businesses[0]], analyze });
  assert.equal(partial.reviews[0].harmony, null); assert.equal(calls, 2); assert.equal(partial.reviews[0].visualQuality.status, 'scored');
  const single = { ...first.reviews[0], harmony: { verdict: 'no', rows: [], summary: 'x' } };
  const kept = async review => (await collectLayoutReviews({ businesses: [businesses[0]], analyze, previous: { reviews: [review] } })).reviews[0].harmony;
  assert.equal((await kept(first.reviews[0])).verdict, 'yes'); assert.equal(await kept(single), null);
  expired = true;
  const second = await collectLayoutReviews({ businesses: [businesses[0]], analyze, previous: { reviews: [{ ...first.reviews[0], verdict: 'yes', pattern: 'columns' }] } });
  assert.equal(second.reviews[0].status, 'reviewed'); assert.match(second.reviews[0].retryNote, /منقضی/);
  assert.equal(second.reviews[0].highlights.status, 'reviewed'); assert.equal(second.reviews[0].pattern, undefined);
});
test('no highlight request is sent without a handle', async () => { assert.equal((await collectHighlightTitles(['', null])).size, 0); });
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { instagramCollection, isInstagramFailure } from '../src/utils/instagramStatus.js';
import { normalizeInstagramHandle, normalizeProfile, postOwnerHandle, summarizeInstagramPosts } from '../src/utils/apify.js';
import { enforceReportIntegrity } from '../src/utils/reportIntegrity.js';

const restricted = { username: 'brand', followersCount: 1438761, error: 'Restricted profile', isRestrictedProfile: true, restrictionReason: 'You must be 18 years old or over to see this profile' };
const status = (data, posts = [], instagramHandle = 'brand') => instagramCollection({ instagramHandle, instagramData: data, instagramPosts: posts }).status;

test('each cause of missing Instagram data gets its own status', () => {
  assert.equal(status(normalizeProfile(restricted), [restricted]), 'age_restricted');
  assert.equal(status(null, [{ isRestrictedProfile: true, restrictionReason: 'Unavailable in your country' }]), 'restricted');
  assert.equal(status({ private: true, postsCount: 20 }), 'private');
  assert.equal(status(null, [{ error: 'not_found', errorDescription: 'Page does not exist' }]), 'not_found');
  assert.equal(status(null, [{ error: 'no_items', errorDescription: 'Empty or private data for provided input' }]), 'empty_or_private');
  assert.equal(status(null, [{ error: 'request timed out' }]), 'failed');
  assert.equal(status({ postsCount: 0 }), 'no_public_posts');
  assert.equal(status(null, [], ''), 'no_handle');
  assert.equal(status({ postsCount: 0 }, [{ url: 'https://www.instagram.com/p/one/' }]), 'collected');
});

test('an undeclared cause is reported as unknown, not guessed', () => {
  assert.equal(status({ postsCount: 40 }), 'no_response');
  assert.equal(status(normalizeProfile({ username: 'brand' })), 'no_response');
  assert.equal(instagramCollection({ instagramHandle: 'brand' }), null);
});

test('failure rows are not posts and unknown counts are not zero', () => {
  assert.equal(isInstagramFailure(restricted), true);
  const summary = summarizeInstagramPosts([restricted], 1438761);
  assert.deepEqual([summary.postsAnalyzed, summary.engagementRate, summary.averageLikes, summary.bestPost], [0, null, null, null]);
  assert.equal(normalizeProfile(restricted).postsCount, null);
  assert.equal(postOwnerHandle({ url: 'https://www.instagram.com/Brand/', error: 'not_found' }), 'brand');
});

test('old reports gain the exact reason on load and keep it without raw sources', () => {
  const instagramData = { ...normalizeProfile(restricted), postsCount: 0 };
  const business = { name: 'Brand', instagramHandle: 'brand', instagramData, instagramPosts: [{ ...restricted, likesCount: 0 }], instagramSummary: { postsAnalyzed: 1, engagementRate: 0, bestPost: restricted, mediaCounts: { photos: 1 } } };
  const report = { researchMethodology: {}, competitorAnalysis: [{ name: 'Brand', instagramHandle: 'brand' }] };
  const target = { name: 'Target', instagramHandle: '' };
  const first = enforceReportIntegrity(report, { target, competitors: [business] });
  const [row] = first.competitorAnalysis;
  assert.equal(row.instagramAnalytics.collection.status, 'age_restricted');
  assert.equal(row.instagramAnalytics.collection.sourceMessage, restricted.restrictionReason);
  assert.deepEqual([row.followers, row.posts, row.engagementRate, row.instagramAnalytics.postsAnalyzed, row.instagramAnalytics.bestContent], [1438761, null, null, 0, null]);
  const reloaded = enforceReportIntegrity(first, { target, competitors: [{ name: 'Brand', instagramHandle: 'brand' }] });
  assert.deepEqual(reloaded.competitorAnalysis[0].instagramAnalytics.collection, row.instagramAnalytics.collection);
});

test('full Instagram links resolve to the handle instead of silently skipping collection', () => {
  for (const value of ['https://www.instagram.com/Brand/', 'https://instagram.com/Brand?igsh=x', 'www.instagram.com/Brand', 'instagram.com/Brand/', '@Brand', 'Brand']) assert.equal(normalizeInstagramHandle(value), 'Brand');
  assert.equal(normalizeInstagramHandle('https://example.com/Brand'), '');
  assert.equal(postOwnerHandle({ url: 'https://www.instagram.com/p/abc/' }), '');
});

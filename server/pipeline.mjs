import { fetchInstagramProfiles,fetchInstagramPosts,normalizeProfile,estimateEngagementRate,summarizeInstagramPosts,normalizeInstagramHandle,postOwnerHandle,postLikes,postComments } from '../src/utils/apify.js';
import { mapConcurrent } from '../src/utils/analysisStages.js';
import { loadResearchCacheFromKeys,saveResearchCache } from '../src/utils/researchCache.js';
import { inspectWebsite,websiteFromProfile } from '../src/utils/website.js';
import { wellFormed } from '../src/utils/wellFormed.js';
import { collectAllPlatformData } from '../src/utils/platforms.js';
import { collectSeoAudit } from '../src/utils/seoAudit.js';
import { collectLayoutReviews } from '../src/utils/instagramLayout.js';
import { analyzeWithAI,completeResearchWithApprovedCpm,prepareResearchMethodology } from '../src/utils/ai.js';
import { enforceReportIntegrity } from '../src/utils/reportIntegrity.js';
import { instagramCollection,isInstagramFailure } from '../src/utils/instagramStatus.js';
import { version } from './jobs.mjs';

async function collectSources({target,competitors},progress){
  const apifyToken='';
  const allHandles = [
    target.instagramHandle,
    ...competitors.map((c) => c.instagramHandle),
  ].filter(Boolean);

  const normalizedHandles = [...new Set(allHandles.map(normalizeInstagramHandle).filter(Boolean).map((handle) => handle.toLowerCase()))].sort();
  const handleSignature = normalizedHandles.join('|');
  const cacheKey = `instagram-v2:${handleSignature}`;
  const legacyRawKey = allHandles.map((handle) => String(handle).trim().toLowerCase()).sort().join('|');
  const { payload: persisted } = await loadResearchCacheFromKeys([cacheKey, handleSignature, legacyRawKey]);
  let profiles = persisted?.profiles || [];
  let posts = persisted?.posts || [];
  if (persisted) {
    progress('داده خام Instagram از کش بازیابی شد؛ هزینه جدیدی برای Apify ایجاد نشد.');
  }
  if (allHandles.length > 0 && !persisted) {
    progress('مرحله ۱ از ۶: دریافت پروفایل‌های Instagram...');
    const rawProfiles = await fetchInstagramProfiles(
      apifyToken,
      allHandles,
    );
    profiles = rawProfiles.map(normalizeProfile).filter(Boolean);
    progress('مرحله ۲ از ۶: دریافت پست‌ها و Reels عمومی...');
    posts = await fetchInstagramPosts(apifyToken, allHandles, 30);
    progress('ذخیره داده خام در MongoDB...');
    const compactPosts = posts.map((post) => ({
      ...post, raw: post,
      ownerUsername: post.ownerUsername || post.username || post.owner?.username || '',
      profileUrl: post.profileUrl || post.inputUrl || '',
      type: post.type || post.mediaType || '', isVideo: Boolean(post.isVideo),
      timestamp: post.timestamp || post.takenAt || post.taken_at || post.date || null,
      caption: String(post.caption || post.text || ''),
      // Unknown and hidden (-1) counts stay unknown; they are not zero.
      likesCount: postLikes(post),
      commentsCount: postComments(post),
      videoViewCount: post.videoViewCount ?? post.videoPlayCount ?? post.views ?? null,
      url: post.url || post.postUrl || '', shortCode: post.shortCode || '',
    }));
    posts = compactPosts;
    await saveResearchCache(cacheKey, { profiles, posts, handles: normalizedHandles, schemaVersion: 3 });
  }

  // Step 1: Enrich profiles
  progress('مرحله ۳ از ۶: محاسبه تعامل و شاخص‌های محتوایی...');
  const enrichedProfiles = profiles.map((p) => ({
    ...p,
    engagementRate: estimateEngagementRate(p),
  }));

  const profileMap = {};
  enrichedProfiles.forEach((p) => {
    profileMap[postOwnerHandle(p)] = p;
  });

  const enrichBusiness = (business, websiteDataForBusiness, channels) => {
    const handle = normalizeInstagramHandle(business.instagramHandle).toLowerCase();
    const collected = handle ? posts.filter((post) => postOwnerHandle(post) === handle) : [];
    const businessPosts = collected.filter((post) => !isInstagramFailure(post));
    const instagramData = (handle && profileMap[handle]) || null;
    const collection = instagramCollection({ instagramHandle: handle, instagramData, instagramPosts: collected });
    if (collection.message && handle) progress(`${business.name}: ${collection.label}؛ پست‌های Instagram دریافت نشد.`);
    return {
      ...business,
      instagramHandle: handle,
      instagramData,
      instagramPosts: businessPosts,
      instagramCollection: collection,
      instagramSummary: summarizeInstagramPosts(businessPosts, instagramData?.followersCount || 0),
      websiteData: websiteDataForBusiness,
      platformData: channels,
    };
  };

  // Handles are often published with the brand's own site in the profile link.
  const [resolvedTarget, ...resolvedCompetitors] = [target, ...competitors].map((business) => {
    const website = String(business.website || '').trim();
    if (website) return { ...business, website };
    const handle = normalizeInstagramHandle(business.instagramHandle).toLowerCase();
    const found = websiteFromProfile(handle && profileMap[handle], handle);
    if (found) progress(`${business.name}: وب‌سایت از لینک پروفایل Instagram پیدا شد.`);
    return found ? { ...business, website: found, websiteSource: 'instagram_profile' } : { ...business, website: '' };
  });
  progress('مرحله ۴ از ۶: بررسی Websiteهای ثبت‌شده...');
  const websiteData = await mapConcurrent([resolvedTarget, ...resolvedCompetitors], 3, business => inspectWebsite(business.website));
  const platformData = await collectAllPlatformData(apifyToken, [resolvedTarget, ...resolvedCompetitors], resolvedTarget);
  return {
    target: enrichBusiness(resolvedTarget, websiteData[0], platformData[0]),
    competitors: resolvedCompetitors.map((c, index) => ({
      ...enrichBusiness(c, websiteData[index + 1], platformData[index + 1]),
    })),
  };

}
export async function pipeline(snapshot,save,progress){
  const d=snapshot._draft;
  const {aiConfig,competitors,industryIntelligence}=d.form;
  const target={...d.form.target,industryIntelligence:industryIntelligence??d.form.target.industryIntelligence};
  d.chunks ||= {};
  const checkpoint=phase=>({
    chunks:d.chunks[phase] ||= {}, save:()=>save(snapshot),
    async saveIndicators(model,status){version(d,model,status);await save(snapshot)}
  });
  if(!d.profilesData){
    d.profilesData=await collectSources(d.form,progress);
    d.stage='methodology';
    await save(snapshot);
  }
  if(!d.profilesData.layoutReviews && !d.preliminary){
    // Run right after collection: Instagram cover links expire within days.
    const {target:t,competitors:c}=d.profilesData;
    d.profilesData.layoutReviews=await collectLayoutReviews({businesses:[t,...c],analyze:(prompt,images)=>analyzeWithAI('panel',aiConfig,prompt,images),onProgress:progress});
    await save(snapshot);
  }
  if(!d.profilesData.seoAudit && !d.preliminary){
    // Collection may have found a website that the form did not have.
    const {target:t,competitors:c}=d.profilesData;
    d.profilesData.seoAudit=await collectSeoAudit({target:{...target,website:t.website},competitors:c,analyze:prompt=>analyzeWithAI('panel',aiConfig,prompt),onProgress:progress});
    await save(snapshot);
  }
  const args=['panel',aiConfig,target,competitors,d.profilesData];
  if(!d.preliminary){
    d.preliminary=await prepareResearchMethodology(...args,progress,checkpoint('methodology'));
    d.stage='cpm_approval';
  }
  if(!d.approvedModel) return save(snapshot,'approval');
  const analysis=await completeResearchWithApprovedCpm(...args,d.preliminary,d.approvedModel,progress,checkpoint('completion'));
  progress('ذخیره گزارش نهایی…',3);
  analysis.analysisMetrics=['methodology','completion'].flatMap(k=>d.chunks[k]?.['analysis-metrics-v1']||[]);
  const report=enforceReportIntegrity({...analysis,...(d.profilesData.layoutReviews?{layoutReviews:d.profilesData.layoutReviews}:{})},d.profilesData);
  const {seoAudit:_seo,layoutReviews:_layout,...rawSources}=d.profilesData; // already part of the report
  return save(wellFormed({...report,id:snapshot.id,_project:{...snapshot._project,target,savedAt:new Date().toISOString()},
    _rawSources:rawSources,indicatorVersions:d.indicatorVersions||[],approvedModel:d.approvedModel}),'done');
}

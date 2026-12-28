import { mapConcurrent } from './utils/analysisStages.js';
import { readReportRoute, reportUrl } from './utils/reportRoute.js';
import { restoreSocialCriteria, needsDigitalCriteriaReview } from './utils/socialCriteria.js';
import { researchScope } from './utils/researchPolicy.js';
import { shouldResumeDraft, normalizeDraft } from './utils/draftResume.js';
import { useEffect, useRef, useState } from 'react';
import ConfigForm from './components/ConfigForm';
import LoadingScreen from './components/LoadingScreen';
import ResearchDashboard from './components/ResearchDashboard';
import CpmApproval from './components/CpmApproval';
import {
  fetchInstagramProfiles,
  importLegacyInstagram,
  fetchInstagramPosts,
  normalizeProfile,
  estimateEngagementRate,
  summarizeInstagramPosts,
  normalizeInstagramHandle,
  postOwnerHandle,
} from './utils/apify';
import { completeResearchWithApprovedCpm, generateAudienceTopics, generateTopicSearchQueries, prepareResearchMethodology } from './utils/ai';
import { MOCK_ANALYSIS } from './utils/mockData';
import AuthGate from './components/AuthGate';
import AiLogs from './components/AiLogs';
import { loadProject, loadOwnerProjectRecord, saveProject } from './utils/projects';
import { inspectWebsite } from './utils/website';
import { collectAllPlatformData, collectTopicDiscoveryData } from './utils/platforms';
import { loadResearchCacheFromKeys, saveResearchCache } from './utils/researchCache';
import { enforceReportIntegrity } from './utils/reportIntegrity';
import { useLanguage } from './i18n.jsx';
import { loadAiSettings } from './utils/aiSettings';

const STATE = { FORM: 'form', LOADING: 'loading', CPM_APPROVAL: 'cpm_approval', REPORT: 'report' };

export default function App() {
  const { language, dir } = useLanguage();
  const [route, setRoute] = useState(() => readReportRoute(window.location.href));
  const [authReady, setAuthReady] = useState(false);
  const [routeLoad, setRouteLoad] = useState({ loading: false, error: '' });
  const [routeRetry, setRouteRetry] = useState(0);
  const routeLoader = useRef(null);
  const navigateReport = (projectId, tab = 'industry', replace = false) => {
    const url = reportUrl(window.location.href, projectId, tab);
    if (url !== window.location.pathname + window.location.search + window.location.hash) {
      window.history[replace ? 'replaceState' : 'pushState']({}, '', url);
    }
    setRoute(readReportRoute(window.location.href));
  };
  useEffect(() => {
    const restore = () => setRoute(readReportRoute(window.location.href));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const [appState, setAppState] = useState(STATE.FORM);
  const [loadingStep, setLoadingStep] = useState(0);
  const [pauseSaved, setPauseSaved] = useState(false);
  const [loadingError, setLoadingError] = useState(null);
  const [loadingMessage, setLoadingMessage] = useState('آماده‌سازی درخواست...');
  const [reportData, setReportData] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [isMock, setIsMock] = useState(false);
  const [pendingResearch, setPendingResearch] = useState(null);
  const [reportAiRuntime, setReportAiRuntime] = useState(null);
  const [currentProjectId, setCurrentProjectId] = useState(null);
  const [ownerPanel, setOwnerPanel] = useState({ loading: false, error: '', project: null });
  // Keep scraped data for this app session so an AI parse/retry never costs another Apify run.
  const profilesCache = useRef(new Map());
  const activeDraft = useRef(null);
  const [draftNotice, setDraftNotice] = useState('');
  const [loadedDraft, setLoadedDraft] = useState(null);
  useEffect(() => {
    const onRetry = (event) => setLoadingMessage(event.detail.reason === 'quota'
      ? 'کمی مکث برای آزاد شدن ظرفیت مدل. حدود ' + Math.ceil(event.detail.delayMs / 1000).toLocaleString('fa-IR') + ' ثانیه دیگر خودکار تلاش می‌کنیم. صفحه را باز نگه دارید.'
      : 'در حال برقراری دوباره ارتباط با سرویس تحلیل؛ ادامه به‌صورت خودکار انجام می‌شود.');
    const onRetryStart = () => setLoadingMessage('در حال ادامه تحلیل…');
    window.addEventListener('ai-retry', onRetry);
    window.addEventListener('ai-retry-start', onRetryStart);
    return () => { window.removeEventListener('ai-retry', onRetry); window.removeEventListener('ai-retry-start', onRetryStart); };
  }, []);
  const persistDraft = async () => {
    const draft = activeDraft.current;
    if (!draft) return;
    setDraftNotice('در حال ذخیره پیش‌نویس...');
    let saved;
    try { saved = await saveProject({ id: draft.id, _project: draft.projectMeta, _draft: draft.data }, draft.data.form.target); }
    catch (error) { setDraftNotice('ذخیره آخرین تغییرات تأیید نشد؛ این صفحه را باز نگه دارید.'); throw error; }
    draft.projectMeta = saved.snapshot._project;
    if (saved.persistence !== 'remote') {
      setDraftNotice('ذخیره در دیتابیس ناموفق بود؛ نسخه مرورگر حفظ شد.');
      return saved;
    }
    setDraftNotice('پیش‌نویس در دیتابیس ذخیره شد.');
    return saved;
  };
  const beginDraft = (form, snapshot = null) => {
    activeDraft.current = {
      id: snapshot?.id || crypto.randomUUID(), projectMeta: snapshot?._project,
      data: snapshot?._draft ? normalizeDraft(snapshot._draft) : { form: { provider: form.provider, target: form.target, competitors: form.competitors, industryIntelligence: form.industryIntelligence, aiConfig: { providerId: form.aiConfig?.providerId, model: form.aiConfig?.model, fallbackModels: form.aiConfig?.fallbackModels || [] } }, stage: 'form', chunks: { methodology: {}, completion: {} } },
    };
    if (snapshot?._draft?.stage === 'form') activeDraft.current.data.form = { provider: form.provider, target: form.target, competitors: form.competitors, industryIntelligence: form.industryIntelligence, aiConfig: { providerId: form.aiConfig?.providerId, model: form.aiConfig?.model, fallbackModels: form.aiConfig?.fallbackModels || [] } };
    return activeDraft.current.data;
  };
  const checkpoint = (phase) => ({
    chunks: activeDraft.current.data.chunks[phase], save: persistDraft,
    saveIndicators: async (model, status) => {
      const draft = activeDraft.current.data;
      const versions = draft.indicatorVersions || [];
      if (!versions.some(version => version.status === status && JSON.stringify(version.model) === JSON.stringify(model))) {
        draft.indicatorVersions = [...versions, { id: crypto.randomUUID(), createdAt: new Date().toISOString(), status, model: structuredClone(model) }];
      }
      const saved = await persistDraft();
      if (saved?.persistence !== 'remote') throw new Error('شاخص‌ها در مرورگر حفظ شدند؛ ثبت دیتابیس ناموفق بود. ادامه را پس از برقراری ارتباط انجام دهید.');
    },
  });
  const handleSaveDraft = async (form) => {
    const sameFormDraft = activeDraft.current?.data.stage === 'form' ? { id: activeDraft.current.id, _project: activeDraft.current.projectMeta, _draft: activeDraft.current.data } : loadedDraft;
    beginDraft(form, sameFormDraft);
    const saved = await persistDraft();
    setLoadedDraft({ ...saved.snapshot, id: saved.id });
    return activeDraft.current.id;
  };
  const recordDraftError = async (error) => {
    const reason = error.message || 'تحلیل کامل نشد.';
    let saved = false;
    if (activeDraft.current) {
      activeDraft.current.data.error = reason;
      setLoadingMessage('در حال ذخیره پیشرفت تحلیل…');
      try { saved = (await persistDraft())?.persistence === 'remote'; } catch { /* Show the unconfirmed save state. */ }
    }
    setPauseSaved(saved);
    setLoadingError(reason);
  };

  const runWithMockData = (target) => {
    setIsMock(true);
    setReportTarget(target || { name: 'کسب‌وکار هدف', industry: 'عمومی' });
    setReportData(MOCK_ANALYSIS);
    setAppState(STATE.REPORT);
  };

  const handleSubmit = async (formData) => {
    const { provider, apifyToken, aiConfig, target, competitors, industryIntelligence, useMockData } =
      formData;

    target.outputLanguage = language;
    if (useMockData) {
      runWithMockData(target);
      return;
    }

    setAppState(STATE.LOADING);
    setReportAiRuntime({ provider, config: aiConfig });
    setReportTarget({ ...target, industryIntelligence });
    setLoadingError(null);
    setLoadingStep(0);

    try {
      const draft = beginDraft(formData, formData._resumeSnapshot || loadedDraft);
      draft.error = null;
      if (draft.stage === 'form') draft.stage = 'collecting';
      await persistDraft();
      // Keep the durable draft address in the URL so a reload can recover it.
      if (activeDraft.current) navigateReport(activeDraft.current.id, 'industry', true);
      if (draft.preliminary) {
        const savedModel = draft.approvedModel || draft.preliminary.cpmModel;
        const needsReview = needsDigitalCriteriaReview(savedModel);
        const preliminary = needsReview ? { ...draft.preliminary, cpmModel: { ...restoreSocialCriteria(savedModel), status: 'proposed' } } : draft.preliminary;
        const context = { provider, aiConfig, target: draft.form.target, competitors, profilesData: draft.profilesData, preliminary };
        setPendingResearch(context);
        if (draft.approvedModel && !needsReview) { await handleApproveCpm(draft.approvedModel, context); return; }
        if (needsReview) setDraftNotice('چارچوب سوشال و وب‌سایت مطابق نمونه مرجع اصلاح شد؛ مدل را بررسی و تأیید کنید تا امتیازها دوباره محاسبه شوند.');
        setAppState(STATE.CPM_APPROVAL);
        return;
      }
      let profilesData = draft.profilesData;
      if (!profilesData) {
      // Step 0: reuse persistent raw data, otherwise call Apify once and save immediately.
      setLoadingStep(0);
      setLoadingMessage('بررسی داده‌های ذخیره‌شده برای جلوگیری از اجرای مجدد Apify...');
      const allHandles = [
        target.instagramHandle,
        ...competitors.map((c) => c.instagramHandle),
      ].filter(Boolean);

      const normalizedHandles = [...new Set(allHandles.map(normalizeInstagramHandle).filter(Boolean).map((handle) => handle.toLowerCase()))].sort();
      const handleSignature = normalizedHandles.join('|');
      const cacheKey = `instagram-v2:${handleSignature}`;
      const legacyRawKey = allHandles.map((handle) => String(handle).trim().toLowerCase()).sort().join('|');
      const { payload: persisted, matchedKey } = await loadResearchCacheFromKeys([cacheKey, handleSignature, legacyRawKey]);
      let profiles = persisted?.profiles || profilesCache.current.get(cacheKey) || [];
      let posts = persisted?.posts || profilesCache.current.get(`${cacheKey}:posts`) || [];
      if (persisted) {
        await importLegacyInstagram(profiles, posts, normalizedHandles);
        profilesCache.current.set(cacheKey, profiles);
        profilesCache.current.set(`${cacheKey}:posts`, posts);
        setLoadingMessage('داده خام Instagram از کش بازیابی شد؛ هزینه جدیدی برای Apify ایجاد نشد.');
        if (matchedKey !== cacheKey) saveResearchCache(cacheKey, persisted).catch((error) => console.error('Cache key migration failed', error));
      }
      if (allHandles.length > 0 && !persisted) {
        setLoadingMessage('مرحله ۱ از ۶: دریافت پروفایل‌های Instagram...');
        const rawProfiles = await fetchInstagramProfiles(
          apifyToken,
          allHandles,
        );
        profiles = rawProfiles.map(normalizeProfile).filter(Boolean);
        profilesCache.current.set(cacheKey, profiles);
        setLoadingMessage('مرحله ۲ از ۶: دریافت پست‌ها و Reels عمومی...');
        posts = await fetchInstagramPosts(apifyToken, allHandles, 30);
        profilesCache.current.set(`${cacheKey}:posts`, posts);
        setLoadingMessage('ذخیره داده خام در MongoDB...');
        const compactPosts = posts.map((post) => ({
          ...post, raw: post,
          ownerUsername: post.ownerUsername || post.username || post.owner?.username || '',
          profileUrl: post.profileUrl || post.inputUrl || '',
          type: post.type || post.mediaType || '', isVideo: Boolean(post.isVideo),
          timestamp: post.timestamp || post.takenAt || post.taken_at || post.date || null,
          caption: String(post.caption || post.text || ''),
          likesCount: post.likesCount ?? post.likes ?? 0,
          commentsCount: post.commentsCount ?? post.comments ?? 0,
          videoViewCount: post.videoViewCount ?? post.videoPlayCount ?? post.views ?? 0,
          url: post.url || post.postUrl || '', shortCode: post.shortCode || '',
        }));
        posts = compactPosts;
        profilesCache.current.set(`${cacheKey}:posts`, posts);
        await saveResearchCache(cacheKey, { profiles, posts, handles: normalizedHandles, schemaVersion: 3 });
      }

      // Step 1: Enrich profiles
      setLoadingStep(1);
      setLoadingMessage('مرحله ۳ از ۶: محاسبه تعامل و شاخص‌های محتوایی...');
      const enrichedProfiles = profiles.map((p) => ({
        ...p,
        engagementRate: estimateEngagementRate(p),
      }));

      const profileMap = {};
      enrichedProfiles.forEach((p) => {
        profileMap[normalizeInstagramHandle(p.username).toLowerCase()] = p;
      });

      const enrichBusiness = (business, websiteDataForBusiness, channels) => {
        const handle = normalizeInstagramHandle(business.instagramHandle).toLowerCase();
        const businessPosts = posts.filter((post) => postOwnerHandle(post) === handle);
        const instagramData = profileMap[handle] || null;
        return {
          ...business,
          instagramHandle: handle,
          instagramData,
          instagramPosts: businessPosts,
          instagramSummary: summarizeInstagramPosts(businessPosts, instagramData?.followersCount || 0),
          websiteData: websiteDataForBusiness,
          platformData: channels,
        };
      };

      setLoadingMessage('مرحله ۴ از ۶: بررسی Websiteهای ثبت‌شده...');
      const websiteData = await mapConcurrent([target, ...competitors], 3, business => inspectWebsite(business.website));
      const platformData = await collectAllPlatformData(apifyToken, [target, ...competitors], target);
      profilesData = {
        target: enrichBusiness(target, websiteData[0], platformData[0]),
        competitors: competitors.map((c, index) => ({
          ...enrichBusiness(c, websiteData[index + 1], platformData[index + 1]),
        })),
      };

      draft.profilesData = profilesData;
      draft.stage = 'methodology';
      await persistDraft();
      }
      // Step 2: AI analysis
      setLoadingStep(2);
      setLoadingMessage('مرحله ۵ از ۶: تولید تحلیل عمیق بازار و رقبا...');
      const enrichedTarget = { ...target, industryIntelligence };
      const preliminary = await prepareResearchMethodology(
        provider, aiConfig, enrichedTarget, competitors, profilesData,
        (message) => setLoadingMessage(`مرحله ۵ از ۶: ${message}`), checkpoint('methodology'),
      );
      draft.preliminary = preliminary;
      draft.stage = 'cpm_approval';
      await persistDraft();
      setPendingResearch({ provider, aiConfig, target: enrichedTarget, competitors, profilesData, preliminary });
      setAppState(STATE.CPM_APPROVAL);
    } catch (err) {
      console.error(err);
      await recordDraftError(err);
    }
  };

  const handleApproveCpm = async (approvedModel, context = pendingResearch) => {
    if (!context) return;
    const { provider, aiConfig, target, competitors, profilesData, preliminary } = context;
    setAppState(STATE.LOADING);
    setLoadingError(null);
    setLoadingStep(2);
    try {
      const draft = activeDraft.current.data;
      if (draft.approvedModel && JSON.stringify(draft.approvedModel.factors) !== JSON.stringify(approvedModel.factors)) draft.chunks.completion = {};
      await checkpoint('methodology').saveIndicators(approvedModel, 'approved');
      draft.approvedModel = approvedModel;
      draft.stage = 'scoring';
      draft.error = null;
      await persistDraft();
      setLoadingMessage('مرحله ۵ از ۶: مدل CPM تأیید شد؛ امتیازدهی همه برندها با نسخه قفل‌شده...');
      let analysis = await completeResearchWithApprovedCpm(
        provider, aiConfig, target, competitors, profilesData, preliminary, approvedModel,
        (message) => setLoadingMessage(`مرحله ۵ از ۶: ${message}`), checkpoint('completion'),
      );
      setLoadingStep(3);
      setLoadingMessage('مرحله ۶ از ۶: ذخیره گزارش نهایی و آماده‌سازی داشبورد...');
      analysis.analysisMetrics = ['methodology', 'completion'].flatMap(phase => draft.chunks[phase]?.['analysis-metrics-v1'] || []);
      analysis = enforceReportIntegrity(analysis, profilesData);
      setReportTarget(target);
      setReportData(analysis);
      const savedProject = await saveProject({ ...analysis, _rawSources: profilesData, indicatorVersions: draft.indicatorVersions || [], approvedModel: draft.approvedModel, id: activeDraft.current.id, _project: activeDraft.current.projectMeta }, target);
      if (savedProject.persistence !== 'remote') setDraftNotice('گزارش نهایی در این مرورگر ذخیره شد؛ سرور در دسترس نبود.');
      activeDraft.current = null;
      setLoadedDraft(null);
      if (savedProject.persistence === 'remote') setDraftNotice('');
      setCurrentProjectId(savedProject.id);
      navigateReport(savedProject.id);
      setPendingResearch(null);
      setIsMock(false);
      setAppState(STATE.REPORT);
    } catch (err) {
      console.error(err);
      await recordDraftError(err);
    }
  };

  const handleUseMockFallback = () => {
    setLoadingError(null);
    runWithMockData(reportTarget);
  };

  const handleReset = () => {
    navigateReport(null);
    setRouteLoad({ loading: false, error: '' });
    activeDraft.current = null;
    setAppState(STATE.FORM);
    setLoadedDraft(null);
    setLoadingStep(0);
    setLoadingError(null);
    setReportData(null);
    setReportTarget(null);
    setIsMock(false);
    setPendingResearch(null);
    setReportAiRuntime(null);
    setCurrentProjectId(null);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('panel') !== 'owner') return;
    const projectId = params.get('project');
    const token = params.get('token');
    if (!projectId || !token) {
      setOwnerPanel({ loading: false, error: 'لینک پنل ناقص است.', project: null });
      return;
    }
    let active = true;
    setOwnerPanel({ loading: true, error: '', project: null });
    loadOwnerProjectRecord(projectId, token)
      .then((record) => {
        if (!active) return;
        const savedToken = String(record?.snapshot?._project?.ownerAccessToken || '');
        if (!record || savedToken !== token) {
          setOwnerPanel({ loading: false, error: 'دسترسی این پنل معتبر نیست.', project: null });
          return;
        }
        setOwnerPanel({ loading: false, error: '', project: record });
      })
      .catch((error) => {
        if (active) setOwnerPanel({ loading: false, error: error.message || 'بارگذاری پنل ناموفق بود.', project: null });
      });
    return () => { active = false; };
  }, []);

  const handleRefreshTopics = async (onProgress = () => {}, runtimeOverride = null) => {
    if (!reportData || !reportTarget) throw new Error('گزارش فعالی برای به‌روزرسانی وجود ندارد.');
    const globalAi = loadAiSettings();
    const runtime = runtimeOverride || reportAiRuntime || { provider: 'panel', config: { providerId: globalAi.providerId, model: globalAi.model, fallbackModels: globalAi.fallbackModels } };
    onProgress('ساخت عبارت‌های جست‌وجو از صنعت، مخاطب و خدمات گزارش...');
    const topicDraft = reportData.audienceTopicDraft || { chunks: {} };
    const saveTopicDraft = async () => {
      const snapshot = { ...reportData, id: currentProjectId || reportData.id, audienceTopicDraft: topicDraft };
      const saved = await saveProject(snapshot, reportTarget);
      setReportData(snapshot);
      if (saved.persistence !== 'remote') throw new Error('خروجی مرحله حفظ شد، اما ذخیره در سرور انجام نشد. دوباره ادامه دهید.');
      return saved;
    };
    const hasOptionalChannels = researchScope(reportTarget).some(channel => !['website', 'instagram'].includes(channel));
    const searchQueries = topicDraft.searchQueries || (hasOptionalChannels ? await generateTopicSearchQueries(runtime.provider, runtime.config, reportTarget, reportData, onProgress) : []);
    topicDraft.searchQueries = searchQueries;
    await saveTopicDraft();
    onProgress('بررسی شواهد وب و اینستاگرام و کانال‌های اختیاری انتخاب‌شده...');
    const platformData = topicDraft.platformData || (hasOptionalChannels ? await collectTopicDiscoveryData('', searchQueries, reportTarget) : {});
    topicDraft.platformData = platformData;
    await saveTopicDraft();
    onProgress('تحلیل سیگنال‌ها و ساخت ۵۰ موضوع پرتکرار...');
    const audienceTopics = await generateAudienceTopics(runtime.provider, runtime.config, reportTarget, reportData, platformData, onProgress, { chunks: topicDraft.chunks, save: saveTopicDraft });
    const updated = { ...reportData, id: currentProjectId || reportData.id, audienceTopics, audienceTopicsMeta: { updatedAt: new Date().toISOString(), searchMode: 'market_wide_keyword_discovery', searchQueries, scope: researchScope(reportTarget), sourceStatus: Object.fromEntries(Object.entries(platformData).map(([key, value]) => [key, value.status])) } };
    delete updated.audienceTopicDraft;
    await saveProject(updated, reportTarget);
    setReportData(updated);
    return audienceTopics;
  };

  const handleSaveAnalysis = async (key, value) => {
    const updated = { ...reportData, id: currentProjectId || reportData.id, analysisChunks: { ...(reportData.analysisChunks || {}), [key]: value } };
    await saveProject(updated, reportTarget);
    setReportData(updated);
  };

  const handleLoadProject = async (id, isActive = () => true) => {
    const snapshot = await loadProject(id);
    if (!isActive()) return;
    if (!snapshot) throw new Error('پیش‌نویس بارگذاری نشد؛ اتصال را بررسی کنید و دوباره ادامه دهید.');
    if (snapshot) {
      if (snapshot._draft) {
        if (!shouldResumeDraft(snapshot._draft)) { setLoadedDraft({ ...snapshot, id }); setAppState(STATE.FORM); setDraftNotice('پیش‌نویس فرم بازیابی شد؛ برای شروع تحلیل، دکمه شروع را بزنید.'); return; }
        // Loading the route ends once the draft is restored. Analysis has its
        // own loading and error UI and can take several minutes.
        void handleSubmit({ ...snapshot._draft.form, apifyToken: '', _resumeSnapshot: { ...snapshot, id } });
        return;
      }
      const savedTarget = snapshot._project?.target || { name: 'پروژه ذخیره‌شده' };
      const savedCompetitors = (snapshot.competitorAnalysis || []).map((competitor) => ({
        name: competitor.name,
        instagramHandle: competitor.instagramHandle,
        website: snapshot._integrity?.businessSources?.find((source) => source.name === competitor.name)?.website ?? competitor.website,
      }));
      const handles = [savedTarget.instagramHandle, ...savedCompetitors.map((item) => item.instagramHandle)]
        .map(normalizeInstagramHandle).filter(Boolean);
      const signature = [...new Set(handles.map((handle) => handle.toLowerCase()))].sort().join('|');
      const cacheKey = `instagram-v2:${signature}`;
      const { payload: cached } = snapshot._rawSources ? { payload: null } : handles.length ? await loadResearchCacheFromKeys([cacheKey, signature]) : { payload: null };
      if (!isActive()) return;
      let repaired = enforceReportIntegrity(snapshot, snapshot._rawSources || { target: savedTarget, competitors: savedCompetitors });
      if (cached?.profiles && cached?.posts) {
        const profileMap = Object.fromEntries(cached.profiles.map((profile) => [normalizeInstagramHandle(profile.username).toLowerCase(), profile]));
        const enrich = (business) => {
          const handle = normalizeInstagramHandle(business.instagramHandle).toLowerCase();
          const instagramData = profileMap[handle] || null;
          const instagramPosts = cached.posts.filter((post) => postOwnerHandle(post) === handle);
          return { ...business, instagramData, instagramPosts, instagramSummary: summarizeInstagramPosts(instagramPosts, instagramData?.followersCount || 0) };
        };
        repaired = enforceReportIntegrity(snapshot, { target: enrich(savedTarget), competitors: savedCompetitors.map(enrich) });
      }
      setReportData(repaired); setReportTarget(savedTarget); setIsMock(false); setAppState(STATE.REPORT);
      setCurrentProjectId(id);
      const globalAi = loadAiSettings();
      setReportAiRuntime({ provider: 'panel', config: { providerId: globalAi.providerId, model: globalAi.model, fallbackModels: globalAi.fallbackModels } });
    }
  };

  routeLoader.current = { load: handleLoadProject, currentProjectId, appState, reset: handleReset };
  useEffect(() => {
    if (!authReady || route.owner) return;
    let active = true;
    const current = routeLoader.current;
    if (!route.projectId) {
      setRouteLoad({ loading: false, error: '' });
      if (current.currentProjectId) current.reset();
      return;
    }
    // A submit has already started this draft in this tab. Changing the URL
    // must not start a second analysis of the same draft.
    if (activeDraft.current?.id === route.projectId) return;
    if (current.currentProjectId === route.projectId && current.appState === STATE.REPORT) return;
    setRouteLoad({ loading: true, error: '' });
    current.load(route.projectId, () => active)
      .then(() => { if (active) setRouteLoad({ loading: false, error: '' }); })
      .catch(error => { if (active) setRouteLoad({ loading: false, error: error.message || 'بارگذاری گزارش ناموفق بود.' }); });
    return () => { active = false; };
  }, [authReady, route.projectId, route.owner, routeRetry]);

  const globalAiRuntime = reportAiRuntime || (() => {
    const settings = loadAiSettings();
    return { provider: 'panel', config: { providerId: settings.providerId, model: settings.model, fallbackModels: settings.fallbackModels } };
  })();
  const dashboardTarget = reportTarget && {
    ...reportTarget,
    aiPolicy: {
      providerId: globalAiRuntime.config.providerId,
      primaryModel: globalAiRuntime.config.model,
      fallbackModels: globalAiRuntime.config.fallbackModels,
      strategy: 'ordered-failover',
    },
  };
  const app = appState === STATE.LOADING ? (
    <LoadingScreen saved={pauseSaved} currentStep={loadingStep} message={loadingMessage} error={loadingError} onUseMockData={handleUseMockFallback} onResume={activeDraft.current ? () => handleSubmit({ ...activeDraft.current.data.form, _resumeSnapshot: { id: activeDraft.current.id, _project: activeDraft.current.projectMeta, _draft: activeDraft.current.data } }) : null} onBack={handleReset} language={language} />
  ) : appState === STATE.CPM_APPROVAL && pendingResearch ? (
    <CpmApproval versions={activeDraft.current?.data.indicatorVersions || []} model={activeDraft.current?.data.approvedModel || pendingResearch.preliminary.cpmModel} target={pendingResearch.target} onApprove={handleApproveCpm} onSaveDraft={async (model) => {
      await checkpoint('methodology').saveIndicators(model, 'edited');
      activeDraft.current.data.preliminary.cpmModel = model;
      await persistDraft();
    }} onCancel={handleReset} />
  ) : appState === STATE.REPORT && reportData ? (
    <ResearchDashboard activeTab={currentProjectId ? route.tab : undefined} onTabChange={(tab) => currentProjectId && navigateReport(currentProjectId, tab)} onSaveAnalysis={handleSaveAnalysis} data={reportData} target={dashboardTarget} isMock={isMock} onReset={handleReset} presentationAi={globalAiRuntime} onRefreshTopics={handleRefreshTopics} />
  ) : (
    <ConfigForm key={loadedDraft?.id || "new"} initialDraft={loadedDraft?._draft.form} onSaveDraft={handleSaveDraft} onSubmit={handleSubmit} loading={appState === STATE.LOADING} onLoadProject={async (id) => { if (route.projectId === id) setRouteRetry(value => value + 1); else navigateReport(id); }} language={language} />
  );
  if (ownerPanel.loading) return <div dir={dir} className="min-h-screen grid place-items-center text-slate-200">در حال بارگذاری پنل کارفرما…</div>;
  if (ownerPanel.error) return <div dir={dir} className="min-h-screen grid place-items-center text-red-300">{ownerPanel.error}</div>;
  if (ownerPanel.project) {
    const snapshot = ownerPanel.project.snapshot || {};
    const target = snapshot._project?.target || snapshot.target || { name: ownerPanel.project.name || 'گزارش' };
    const checked = enforceReportIntegrity(snapshot, { target, competitors: (snapshot.competitorAnalysis || []).map((item) => ({ name: item.name, instagramHandle: item.instagramHandle, website: snapshot._integrity?.businessSources?.find((source) => source.name === item.name)?.website ?? item.website })) });
    return <div dir={dir}><ResearchDashboard activeTab={route.tab} onTabChange={(tab) => navigateReport(ownerPanel.project.id, tab)} data={checked} target={target} isMock={false} onReset={() => window.location.assign(window.location.pathname)} presentationAi={null} onRefreshTopics={null} readOnly /></div>;
  }
  return <div dir={dir}><AuthGate onAuthenticated={setAuthReady}>{draftNotice && !loadingError && <div role="status" style={{ background: "#172033", color: "white", padding: 12 }}>{draftNotice}</div>}{routeLoad.loading || (route.projectId && !route.owner && appState === STATE.FORM && !loadedDraft && !routeLoad.error) ? <div role="status" className="auth-page">در حال بارگذاری گزارش…</div> : routeLoad.error ? <div className="auth-page"><div className="auth-card"><p role="alert">{routeLoad.error}</p><button onClick={() => setRouteRetry(value => value + 1)}>تلاش دوباره</button><button onClick={handleReset}>بازگشت به پروژه‌ها</button></div></div> : app}<AiLogs /></AuthGate></div>;
}

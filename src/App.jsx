import JobStatus, { jobRequest } from './components/JobStatus';
import { readReportRoute, reportUrl } from './utils/reportRoute.js';
import { researchScope } from './utils/researchPolicy.js';
import { shouldResumeDraft, normalizeDraft } from './utils/draftResume.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import ConfigForm from './components/ConfigForm';
import LoadingScreen from './components/LoadingScreen';
import ResearchDashboard from './components/ResearchDashboard';
import CpmApproval from './components/CpmApproval';
import {
  estimateEngagementRate,
  summarizeInstagramPosts,
  normalizeInstagramHandle,
  postOwnerHandle,
} from './utils/apify';
import { analyzeWithAI, generateAudienceTopics, generateTopicSearchQueries } from './utils/ai';
import { collectSeoAudit } from './utils/seoAudit.js';
import { collectLayoutReviews } from './utils/instagramLayout.js';
import { MOCK_ANALYSIS } from './utils/mockData';
import AuthGate from './components/AuthGate';
import AiLogs from './components/AiLogs';
import { loadProjectRecord, loadOwnerProjectRecord, saveProject } from './utils/projects';

import { collectTopicDiscoveryData } from './utils/platforms';
import { loadResearchCacheFromKeys } from './utils/researchCache';
import { enforceReportIntegrity, previewVisualReviews } from './utils/reportIntegrity';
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
  const [job,setJob]=useState(null);
  const refreshRoute=useCallback(()=>setRouteRetry(n=>n+1),[]);
  const activeDraft = useRef(null);
  const [draftNotice, setDraftNotice] = useState('');
  const [loadedDraft, setLoadedDraft] = useState(null);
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
  const handleSaveDraft = async (form) => {
    const sameFormDraft = activeDraft.current?.data.stage === 'form' ? { id: activeDraft.current.id, _project: activeDraft.current.projectMeta, _draft: activeDraft.current.data } : loadedDraft;
    beginDraft(form, sameFormDraft);
    const saved = await persistDraft();
    setLoadedDraft({ ...saved.snapshot, id: saved.id });
    return activeDraft.current.id;
  };
  const runWithMockData = (target) => {
    setIsMock(true);
    setReportTarget(target || { name: 'کسب‌وکار هدف', industry: 'عمومی' });
    setReportData(MOCK_ANALYSIS);
    setAppState(STATE.REPORT);
  };

  const handleSubmit = async (formData) => {
    if(formData.useMockData)return runWithMockData(formData.target);
    const draft=beginDraft(formData,activeDraft.current ? {id:activeDraft.current.id,_project:activeDraft.current.projectMeta} : loadedDraft);
    setLoadingError(null);
    setAppState(STATE.LOADING);
    setLoadingMessage('در حال ثبت درخواست روی سرور… تا تأیید ثبت، این صفحه را باز نگه دارید.');
    const {id,projectMeta}=activeDraft.current;
    try{
      await saveProject({id,_project:projectMeta,_draft:draft},draft.form.target,true);
    }catch(e){
      try{if(!await jobRequest(id))throw e}
      catch{setLoadingError(e.message);return}
    }
    setDraftNotice('');
    setLoadedDraft(null);
    activeDraft.current=null;
    if(route.projectId===id)refreshRoute();else navigateReport(id);
  };

  const decide=async(action,model)=>{
    const next=await jobRequest(route.projectId,{action,model,revision:job.revision});
    setJob(next);
    if(action==='approve'){setAppState(STATE.LOADING);setPendingResearch(null)}
  };

  const handleReset = () => {
    setJob(null);setDraftNotice('');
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
    const audienceTopics = await generateAudienceTopics(runtime.provider, runtime.config, reportTarget, reportData, platformData, onProgress, { chunks: topicDraft.chunks, save: saveTopicDraft }, reportData._rawSources ? [reportData._rawSources.target, ...(reportData._rawSources.competitors || [])] : []);
    const updated = { ...reportData, id: currentProjectId || reportData.id, audienceTopics, audienceTopicsMeta: { updatedAt: new Date().toISOString(), searchMode: 'market_wide_keyword_discovery', searchQueries, scope: researchScope(reportTarget), sourceStatus: Object.fromEntries(Object.entries(platformData).map(([key, value]) => [key, value.status])) } };
    delete updated.audienceTopicDraft;
    await saveProject(updated, reportTarget);
    setReportData(updated);
    return audienceTopics;
  };

  const handleRefreshSeo = async (onProgress = () => {}) => {
    if (!reportData || !reportTarget) throw new Error('گزارش فعالی برای به‌روزرسانی وجود ندارد.');
    const globalAi = loadAiSettings();
    const runtime = reportAiRuntime || { provider: 'panel', config: { providerId: globalAi.providerId, model: globalAi.model, fallbackModels: globalAi.fallbackModels } };
    const profile = reportData.targetAnalysis || {};
    const seoAudit = await collectSeoAudit({
      target: { ...reportTarget, website: reportTarget.website || profile.website || '' },
      competitors: (reportData.competitorAnalysis || []).filter((item) => !item.isTarget).map(({ name, website, instagramHandle }) => ({ name, website, instagramHandle })),
      analyze: (prompt) => analyzeWithAI(runtime.provider, runtime.config, prompt), onProgress, refresh: Boolean(reportData.seoAudit),
    });
    const updated = { ...reportData, id: currentProjectId || reportData.id, seoAudit };
    const saved = await saveProject(updated, reportTarget);
    setReportData(updated);
    if (saved.persistence !== 'remote') throw new Error('بررسی انجام شد، اما ذخیره در سرور انجام نشد.');
  };

  const handleRefreshLayout = async (onProgress = () => {}) => {
    const sources = reportData?._rawSources;
    if (!sources?.target || !reportTarget) throw new Error('پست‌های خام اینستاگرام در این گزارش ذخیره نشده است.');
    const globalAi = loadAiSettings();
    const runtime = reportAiRuntime || { provider: 'panel', config: { providerId: globalAi.providerId, model: globalAi.model } };
    const layoutReviews = await collectLayoutReviews({ businesses: [sources.target, ...(sources.competitors || [])], previous: reportData.layoutReviews,
      analyze: (prompt, images) => analyzeWithAI(runtime.provider, runtime.config, prompt, images), onProgress });
    // Totals change, so the operator sees them before anything is saved.
    return { layoutReviews, changes: previewVisualReviews(reportData, layoutReviews).changes };
  };
  const handleSaveLayout = async (layoutReviews) => {
    const { updated } = previewVisualReviews(reportData, layoutReviews);
    const next = { ...updated, id: currentProjectId || reportData.id };
    const saved = await saveProject(next, reportTarget);
    if (saved.persistence !== 'remote') throw new Error('ذخیره در سرور انجام نشد.');
    setReportData(next);
  };

  const handleSaveAnalysis = async (key, value) => {
    const updated = { ...reportData, id: currentProjectId || reportData.id, analysisChunks: { ...(reportData.analysisChunks || {}), [key]: value } };
    await saveProject(updated, reportTarget);
    setReportData(updated);
  };

  const handleLoadProject = async (id, isActive = () => true) => {
    const record=await loadProjectRecord(id,true);
    if(!isActive())return;
    const snapshot=record.snapshot;
    setCurrentProjectId(null);
    setJob(record.job);
    setDraftNotice('');
    setLoadingError(null);
    activeDraft.current=null;
    if(record.job && !['approval','done'].includes(record.job.state)){
      setAppState(STATE.LOADING);return;
    }
    if (!isActive()) return;
    if (!snapshot) throw new Error('پیش‌نویس بارگذاری نشد؛ اتصال را بررسی کنید و دوباره ادامه دهید.');
    if (snapshot) {
      if (snapshot._draft) {
        if (!shouldResumeDraft(snapshot._draft)) { setLoadedDraft({ ...snapshot, id }); setAppState(STATE.FORM); setDraftNotice('پیش‌نویس فرم بازیابی شد؛ برای شروع تحلیل، دکمه شروع را بزنید.'); return; }
        if(record.job?.state==='approval'){
          setPendingResearch(snapshot._draft);
          setAppState(STATE.CPM_APPROVAL);
        }else{
          setJob({state:'paused',updatedAt:record.updated_at,message:'پیش‌نویس قبلی آماده ادامه روی سرور است.'});
          setAppState(STATE.LOADING);
        }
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
      if (current.currentProjectId || current.appState !== STATE.FORM) current.reset();
      return;
    }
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
    job ? <JobStatus key={route.projectId} id={route.projectId} initial={job} onBack={handleReset} onChange={refreshRoute}/> :
    <LoadingScreen saved={pauseSaved} currentStep={loadingStep} message={loadingMessage} error={loadingError} onResume={()=>handleSubmit(activeDraft.current.data.form)} onBack={handleReset} language={language} />
  ) : appState === STATE.CPM_APPROVAL && pendingResearch ? (
    <CpmApproval versions={pendingResearch.indicatorVersions||[]} model={pendingResearch.preliminary.cpmModel} target={pendingResearch.form.target}
      onApprove={model=>decide('approve',model)} onSaveDraft={model=>decide('edit',model)} onCancel={handleReset}/>
  ) : appState === STATE.REPORT && reportData ? (
    <ResearchDashboard activeTab={currentProjectId ? route.tab : undefined} onTabChange={(tab) => currentProjectId && navigateReport(currentProjectId, tab)} onSaveAnalysis={handleSaveAnalysis} data={reportData} target={dashboardTarget} isMock={isMock} onReset={handleReset} presentationAi={globalAiRuntime} onRefreshTopics={handleRefreshTopics} onRefreshSeo={handleRefreshSeo} onRefreshLayout={handleRefreshLayout} onSaveLayout={handleSaveLayout} />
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

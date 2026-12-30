import { withDeadline } from './deadline.js';
const randomId = () => (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);


const FULL_REPORT_TIMEOUT = 90000; // A full report is several megabytes even when compressed.
async function projectRequest(url, init = {}, timeout = init.method === 'POST' ? 60000 : 15000) {
  return withDeadline(async (signal) => {
    const response = await fetch(url, { ...init, signal });
    const data = await response.json().catch((error) => {
      if (error instanceof SyntaxError) return {};
      throw error;
    });
    return { response, data };
  }, timeout, 'مهلت ارتباط با ذخیره‌سازی سرور تمام شد.');
}

export async function encodeProjectRequest(item) {
  const serialized = JSON.stringify(item);
  const headers = { 'content-type': 'application/json' };
  if (serialized.length > 64000 && globalThis.CompressionStream) {
    const body = await new Response(new Blob([serialized]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    return { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-project-encoding': 'gzip' }, body };
  }
  return { method: 'POST', headers, body: serialized };
}
async function sendProject(item) {
  const init = await encodeProjectRequest(item);
  // Upserts with a stable project id can safely retry a lost acknowledgement.
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await projectRequest('/api/projects', init);
      if (attempt === 0 && [408, 429, 502, 503, 504].includes(result.response.status)) continue;
      return result;
    } catch (error) { if (attempt > 0) throw error; }
  }
}

export async function listProjects() {
  const { response, data } = await projectRequest('/api/projects', { cache: 'no-store' });
  if (!response.ok) throw new Error(data.error || 'بارگذاری پروژه‌ها ناموفق بود.');
  return data.projects || [];
}
const saveQueues = new Map();
export function saveProject(snapshot, target, enqueue = false) {
  // Freeze the checkpoint now; later stages must not mutate an in-flight save.
  const frozen = structuredClone(snapshot);
  frozen.id ||= randomId();
  const frozenTarget = structuredClone(target);
  const previous = saveQueues.get(frozen.id) || Promise.resolve();
  const pending = previous.catch(() => {}).then(() => saveProjectNow(frozen, frozenTarget, enqueue));
  saveQueues.set(frozen.id, pending);
  const cleanup = () => { if (saveQueues.get(frozen.id) === pending) saveQueues.delete(frozen.id); };
  pending.then(cleanup, cleanup);
  return pending;
}
async function saveProjectNow(snapshot, target, enqueue) {
  const existingProject = snapshot?._project || {};
  const projectTarget = { ...(existingProject.target || {}), ...(target || {}) };
  const ownerEmail = String(projectTarget.ownerEmail || existingProject.ownerEmail || '').trim().toLowerCase();
  const ownerAccessToken = existingProject.ownerAccessToken || randomId();
  const storedSnapshot = {
    ...snapshot,
    _project: {
      ...existingProject,
      target: projectTarget,
      savedAt: new Date().toISOString(),
      schemaVersion: 4,
      ownerEmail,
      ownerAccessToken,
      accessMode: ownerEmail ? 'owner-panel' : 'admin',
    },
  };
  const item = { enqueue, id: snapshot.id || randomId(), name: target?.name || 'پروژه بدون نام', industry: target?.industry || '', snapshot: storedSnapshot, updated_at: new Date().toISOString() };
  const { response, data } = await sendProject(item);
  if (!response.ok || data.id !== item.id) throw new Error(data.error || 'ذخیره پروژه در MongoDB تأیید نشد.');
  return { ...item, persistence: 'remote' };
}

export function createProjectTransfer(project) {
  if (!project?.snapshot || !project?.name) throw new Error('این پروژه برای انتقال معتبر نیست.');
  return {
    format: 'market-research-project',
    version: 1,
    exportedAt: new Date().toISOString(),
    project: {
      id: project.id,
      name: project.name,
      industry: project.industry || '',
      snapshot: project.snapshot,
      updated_at: project.updated_at || new Date().toISOString(),
    },
  };
}

export function downloadProjectTransfer(project) {
  const transfer = createProjectTransfer(project);
  const blob = new Blob([JSON.stringify(transfer, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = String(project.name || 'project').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'project';
  link.href = url;
  link.download = `market-research-${slug}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// The analysis shown in the report, without raw search results and caches.
const marketIntelligence = (value) => value ? {
  overview: value.intro || '', definition: value.industryDefinition || '', subindustries: value.subindustries || [],
  targetPlacement: value.targetPlacement || null, targetSubindustryBrief: value.targetSubindustryBrief || null,
} : null;

export function createInteroperableReportExport(report, target) {
  return {
    format: 'market-research-interoperable-report',
    version: 1,
    exportedAt: new Date().toISOString(),
    report: {
      target: {
        name: target?.name || '', ownerEmail: target?.ownerEmail || '', industry: target?.industry || '', category: target?.category || '',
        location: target?.location || '', marketScope: target?.marketScope || '', audienceLanguage: target?.audienceLanguage || 'fa',
        website: target?.website || '', instagramHandle: target?.instagramHandle || '',
      },
      market: { overview: report?.industryOverview || '', categories: report?.marketCategories || [], context: report?.marketContext || null, industryIntelligence: marketIntelligence(target?.industryIntelligence) },
      methodology: report?.researchMethodology || null,
      targetAnalysis: report?.targetAnalysis || null,
      competitors: report?.competitorAnalysis || report?.competitorList || [],
      seo: report?.seoAudit || null,
      swot: report?.swot || {},
      competitivePositioning: { cpmModel: report?.cpmModel || null, cpmMatrix: report?.cpmMatrix || null, factorOverviews: report?.factorOverviews || {} },
      recommendations: report?.recommendations || [],
      evergreenTopics: {
        generatedAt: report?.audienceTopicsMeta?.updatedAt || null,
        discoveryMode: report?.audienceTopicsMeta?.searchMode || null,
        searchQueries: report?.audienceTopicsMeta?.searchQueries || [],
        sourceStatus: report?.audienceTopicsMeta?.sourceStatus || {},
        items: report?.audienceTopics || [],
      },
      // Every score cites these IDs; without them the export cannot be checked.
      sources: report?.sources?.length ? report.sources : report?.researchEvidence || [],
    },
  };
}

export function downloadInteroperableReport(report, target) {
  const payload = createInteroperableReportExport(report, target);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = String(target?.name || 'report').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'report';
  link.href = url;
  link.download = `market-research-interoperable-${slug}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function importProjectTransfer(file) {
  if (!file) throw new Error('فایل انتقال انتخاب نشده است.');
  if (file.size > 256 * 1024 * 1024) throw new Error('حجم فایل انتقال نباید بیشتر از ۲۵۶ مگابایت باشد.');
  let payload;
  try { payload = JSON.parse(await file.text()); } catch { throw new Error('فایل JSON قابل خواندن نیست.'); }
  const project = payload?.format === 'market-research-project' ? payload.project : null;
  if (!project?.snapshot || typeof project.snapshot !== 'object' || !project.name) {
    throw new Error('این فایل، خروجی معتبر گزارش تحقیق بازار نیست.');
  }
  const imported = {
    id: project.id || crypto.randomUUID(),
    name: String(project.name).slice(0, 240),
    industry: String(project.industry || '').slice(0, 240),
    snapshot: project.snapshot,
    updated_at: new Date().toISOString(),
  };
  const { response, data } = await sendProject(imported);
  if (!response.ok || data.id !== imported.id) throw new Error(data.error || 'ورود گزارش به MongoDB ناموفق بود.');
  return imported;
}
export async function loadProject(id) {
  return (await loadProjectRecord(id))?.snapshot || null;
}
export async function loadProjectRecord(id, lightweight = false) {
  const { response, data } = await projectRequest(`/api/projects?id=${encodeURIComponent(id)}&lightweight=${lightweight}`, { cache: 'no-store' }, FULL_REPORT_TIMEOUT);
  if (!response.ok) throw new Error(data.error || 'بارگذاری پروژه ناموفق بود.');
  return data;
}
export async function loadOwnerProjectRecord(id, token) {
  const query = new URLSearchParams({ id, token });
  const { response, data } = await projectRequest(`/api/projects?${query}`, {
    headers: { accept: 'application/json' }, cache: 'no-store',
  }, FULL_REPORT_TIMEOUT);
  if (!response.ok) throw new Error(data.error || 'بارگذاری پنل ناموفق بود.');
  return data;
}
export function getOwnerPanelUrl(projectId, token) {
  const url = new URL(window.location.href);
  url.searchParams.set('panel', 'owner');
  url.searchParams.set('project', projectId);
  if (token) url.searchParams.set('token', token);
  return url.toString();
}
export async function deleteProject(id) {
  const { response, data } = await projectRequest(`/api/projects?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!response.ok) throw new Error(data.error || 'حذف پروژه ناموفق بود.');
}

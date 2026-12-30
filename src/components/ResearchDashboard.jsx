import { marketContext } from '../utils/marketReferences.js';
import { reportPositioningMaps, layoutPositioningMarkers } from '../utils/positioningMaps.js';
import { formatScore100 } from '../utils/scoreDisplay.js';
import { completeCpmEstimates } from '../utils/cpmEstimates.js';
import { comparableModel } from '../utils/cpm.js';
import { measuredVisualScore } from '../utils/visualQuality.js';
import { FIXED_SOCIAL_CRITERIA, FIXED_WEBSITE_CRITERIA, isBaseDigitalCriterion, VISUAL_REVIEW_NOTICE } from '../utils/socialCriteria.js';
import { displayTerms, simplifyLabels } from '../utils/plainLanguage.js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Printer,
  Info,
  Presentation,
  X,
  LoaderCircle,
  Download,
} from 'lucide-react';
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { generatePresentationPlan } from '../utils/ai.js';
import { downloadInteroperableReport } from '../utils/projects.js';
import SeoSection from './SeoSection.jsx';
import LayoutReview from './LayoutReview.jsx';
import { contentMixFor, contentMixText } from '../utils/contentMix.js';
import { highlightSummary } from '../utils/instagramHighlights.js';
import { layoutReviewFor, layoutSummary } from '../utils/instagramLayout.js';
import './cpm.css';
import './presentation.css';
import { useLanguage } from '../i18n.jsx';

const TABS = [
  ['industry', 'صنعت و بازار'],
  ['directory', 'رقبا در یک نگاه'],
  ['competitors', 'پرونده رقبا'],
  ['seo', 'SEO'],
  ['comparison', 'تحلیل تطبیقی'],
  ['swot', 'SWOT'],
  ['cpm', 'CPM'],
  ['maps', 'نقشه جایگاه'],
  ['strategy', 'پیشنهادات'],
  ['topics', 'موضوعات پرتکرار'],
  ['sources', 'منابع'],
];
const FACTORS = {
  instagramBreakdown: [
    'Instagram',
    'visualQuality',
    'creativity',
    'scriptTopic',
    'captions',
    'storytelling',
    'bio',
    'highlights',
    'layout',
    'engagementRate',
  ],
  websiteBreakdown: [
    'Website',
    'ux',
    'deviceCompatibility',
    'seo',
    'serviceCategorization',
    'onlineBooking',
    'liveSupport',
  ],
  credibilityBreakdown: [
    'اعتماد و اعتبار',
    'physicalStore',
    'digitalPresence',
    'influencerCollabs',
    'yearsExperience',
  ],
  servicesBreakdown: [
    'محصول و خدمات',
    'productDiversity',
    'customization',
    'accessories',
    'additionalServices',
  ],
};
const LABELS = {
  visualQuality: 'کیفیت عکس و ویدئو',
  creativity: 'خلاقیت بصری',
  scriptTopic: 'موضوع، هدف و فرمت محتوا',
  captions: 'وضوح متن پست‌ها',
  storytelling: 'روایت ویدئو',
  bio: 'وضوح معرفی صفحه',
  highlights: 'نظم و کاربرد هایلایت‌ها',
  layout: 'هماهنگی ظاهر صفحه',
  engagementRate: 'نرخ تعامل',
  ux: 'تجربه کاربری',
  deviceCompatibility: 'سازگاری موبایل',
  seo: 'SEO',
  serviceCategorization: 'دسته‌بندی خدمات',
  onlineBooking: 'رزرو آنلاین',
  liveSupport: 'پشتیبانی زنده',
  physicalStore: 'مکان فیزیکی',
  digitalPresence: 'حضور دیجیتال',
  influencerCollabs: 'همکاری تبلیغاتی',
  yearsExperience: 'سابقه',
  productDiversity: 'تنوع محصول',
  customization: 'شخصی‌سازی',
  accessories: 'محصول مکمل',
  additionalServices: 'خدمات تکمیلی',
};
const n = (value) =>
  value == null
    ? '—'
    : Number(value) >= 1000
      ? `${(Number(value) / 1000).toFixed(1)}K`
      : value;
const score100 = (value) => {
  if (value == null || value === '') return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return numeric <= 10 ? numeric * 10 : Math.min(100, numeric);
};
const arr = (value) => (Array.isArray(value) ? value : []);
// Newer reports have no separate overall score; the weighted CPM total is that score.
const withCpmScore = (data, comp) => {
  const total = arr(data.cpmMatrix?.rows).find((row) => row.name === comp.name)?.total;
  return comp.overallScore != null || total == null ? comp : { ...comp, overallScore: Number((total * 10).toFixed(1)) };
};
const date = (value) => {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(parsed);
};
const state = (value, yes, no) => (value == null ? 'نامشخص' : value ? yes : no);

function Panel({ title, kicker, children, className = '', info }) {
  return (
    <section className={`rd-panel ${className}`}>
      <header>
        <span>{kicker}</span>
        <h2>
          {title}
          {info && (
            <button className="rd-info" title={info} aria-label={info}>
              <Info size={14} />
            </button>
          )}
        </h2>
      </header>
      {children}
    </section>
  );
}
function Empty({ children = 'داده‌ای برای این بخش دریافت نشده است.' }) {
  return <p className="rd-empty">{children}</p>;
}
function Link({ href, children }) {
  if (!href) return null;
  const url = href.startsWith('http') ? href : `https://${href}`;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      {children}
      <ExternalLink size={12} />
    </a>
  );
}
function ScoreBar({ label, value }) {
  const score = Math.max(0, Math.min(10, Number(value) || 0));
  return (
    <div className="rd-score">
      <span>{label}</span>
      <i>
        <b style={{ width: `${score * 10}%` }} />
      </i>
      <strong>{score}</strong>
    </div>
  );
}
function UnitScore({ label, value }) {
  const score =
    value == null ? null : Math.max(0, Math.min(1, Number(value) || 0));
  return (
    <div className="rd-score rd-score-unit">
      <span>{label}</span>
      <i>
        <b style={{ width: `${(score || 0) * 100}%` }} />
      </i>
      <strong>{score == null ? '—' : score.toFixed(2)}</strong>
    </div>
  );
}
function PercentBar({ label, value }) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="rd-score">
      <span>
        {LABELS[label] ||
          { photos: 'عکس', videos: 'ویدئو', carousels: 'کاروسل' }[label] ||
          label}
      </span>
      <i>
        <b style={{ width: `${percent}%` }} />
      </i>
      <strong>{percent}%</strong>
    </div>
  );
}

function MarketFacts({ data, target }) {
  const stored = data.marketContext;
  // Reports saved before this panel existed use the same checked references.
  const context = arr(stored?.facts).length ? stored : marketContext(target || data._project?.target || {});
  if (!context.facts.length && !stored) return null;
  return (
    <Panel className="rd-span-2" kicker="MARKET SIZE · PUBLISHED DATA" title="اندازه مخاطب و معیارهای بازار">
      {context.facts.length > 0 && (
        <dl className="rd-dl">
          {context.facts.map((fact) => (
            <div key={fact.id}>
              <dt>
                {fact.label}
                <small className="rd-fact-source">
                  <Link href={fact.sourceUrl}>{fact.sourceName}، {fact.year.toLocaleString('fa-IR', { useGrouping: false })}</Link>
                </small>
              </dt>
              <dd>
                {fact.value.toLocaleString('fa-IR')} {fact.unit}
                {fact.margin ? <small> (±{fact.margin.toLocaleString('fa-IR')})</small> : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="rd-empty">{context.note} {context.reason}</p>
    </Panel>
  );
}
function websiteNote(collection) {
  if (collection?.status === 'web_archive') return `وب‌سایت هنگام بررسی در دسترس نبود؛ متن از نسخه آرشیوی ${date(collection.archivedAt)} خوانده شد و بررسی فنی انجام نشد.`;
  if (collection?.status === 'site_error') return `وب‌سایت هنگام بررسی باز نشد${collection.httpStatus ? ` (کد خطا: ${collection.httpStatus})` : ''}؛ به همین دلیل محتوای آن بررسی نشده است.`;
  return '';
}

function Industry({ data, target }) {
  const intel = target?.industryIntelligence;
  return (
    <div className="rd-grid">
      <Panel
        className="rd-span-2"
        kicker="MARKET DEFINITION"
        title={`نمای کلی ${target?.industry || 'صنعت'}`}>
        <p className="rd-lead">
          {intel?.intro || data.industryOverview || 'تحلیل صنعت در دسترس نیست.'}
        </p>
        {intel?.industryDefinition && (
          <p className="rd-narrative">{intel.industryDefinition}</p>
        )}
      </Panel>
      <MarketFacts data={data} target={target} />
      <Panel kicker="MARKET SEGMENTS" title="بخش‌های اصلی بازار">
        <div className="rd-segments">
          {arr(intel?.subindustries).map((x, i) => (
            <div key={x.name}>
              <span>
                {i + 1}. {x.name}
              </span>
              <small>{x.description}</small>
            </div>
          ))}
        </div>
      </Panel>
      <Panel kicker="TARGET POSITION" title="جایگاه بیزینس هدف">
        <p className="rd-lead">
          {intel?.targetPlacement?.subindustry || 'نامشخص'}
        </p>
        <p>
          {intel?.targetPlacement?.reason ||
            'شواهد کافی برای جایگاه‌یابی ثبت نشده است.'}
        </p>
      </Panel>
      {intel?.targetSubindustryBrief && (
        <Panel
          className="rd-span-2"
          kicker="TARGET SECTION DEEP DIVE"
          title={intel.targetSubindustryBrief.name}>
          <p className="rd-lead">{intel.targetSubindustryBrief.overview}</p>
          <div className="rd-factor-overviews">
            {arr(intel.targetSubindustryBrief.businessModels).map((model) => (
              <article key={model.name}>
                <span>{model.name}</span>
                <p>{model.description}</p>
                <small>
                  {model.exampleCount || 0}/{model.minimumExamples || 10} نمونه
                  · {model.evidenceStatus || 'partial'}
                </small>
              </article>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

function Directory({ data }) {
  const list = data.competitorAnalysis?.length
    ? data.competitorAnalysis
    : data.competitorList;
  return (
    <Panel kicker="COMPETITIVE LANDSCAPE" title="رقبا در یک نگاه">
      <div className="rd-table">
        <table>
          <thead>
            <tr>
              <th>برند</th>
              <th>موقعیت</th>
              <th>Instagram</th>
              <th>Website</th>
              <th>مخاطب</th>
              <th>امتیاز</th>
            </tr>
          </thead>
          <tbody>
            {arr(list).map((item) => withCpmScore(data, item)).map((c, i) => (
              <tr key={`${c.name || 'competitor'}-${i}`}>
                <td>
                  <b>{c.name}</b>
                </td>
                <td>{c.location || '—'}</td>
                <td>
                  <Link
                    href={`https://instagram.com/${String(c.instagramHandle || '').replace('@', '')}`}>
                    {c.instagramHandle || '—'}
                  </Link>
                  {c.instagramAnalytics?.collection?.message && c.instagramHandle && (
                    <small className="rd-ig-label">{c.instagramAnalytics.collection.label}</small>
                  )}
                </td>
                <td>
                  <Link href={c.website}>{c.website || '—'}</Link>
                </td>
                <td>{n(c.followers ?? c.instagramAnalytics?.followers)}</td>
                <td>
                  {score100(c.overallScore) == null
                    ? '—'
                    : Math.round(score100(c.overallScore))}
                  /100
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
// No site, or one that failed every attempt: website and SEO are a plain zero.
const hasNoWorkingSite = (comp) => !comp?.website || ['not_found', 'inactive', 'absent'].includes(comp.websiteAnalytics?.status);
function SeoReport({ comp }) {
  const seo = hasNoWorkingSite(comp) ? { overall: 0, onPage: 0, technical: 0 } : comp?.websiteAnalytics?.seo;
  // Why a site has no audit is explained in the website panel and the SEO tab.
  if (seo?.overall == null) return null;
  const checks = seo.checks || {};
  return (
    <Panel
      kicker="SEO AUDIT · HTML EVIDENCE"
      title={`ممیزی SEO ${comp.name}`}
      info="امتیاز کلی از ۵۵٪ On-page و ۴۵٪ Technical محاسبه شده است.">
      <div className="seo-summary">
        <div>
          <span>کلی</span>
          <strong>{formatScore100(seo.overall)}</strong>
        </div>
        <div>
          <span>On-page</span>
          <strong>{formatScore100(seo.onPage)}</strong>
        </div>
        <div>
          <span>Technical</span>
          <strong>{formatScore100(seo.technical)}</strong>
        </div>
      </div>
      {hasNoWorkingSite(comp) && <p>{comp.website ? 'سایت این برند باز نشد' : 'این برند وب‌سایت ندارد'}؛ نمره SEO صفر.</p>}
      <div className="seo-checks">
        {[
          ['title', 'Title'],
          ['description', 'Meta description'],
          ['h1', 'H1'],
          ['canonical', 'Canonical'],
          ['schema', 'Schema'],
          ['https', 'HTTPS'],
          ['robots', 'robots.txt'],
          ['sitemap', 'sitemap.xml'],
        ].filter(([key]) => checks[key] != null).map(([key, label]) => (
          <span key={key}>
            {label}:{' '}
            {checks[key] === true || (key === 'h1' && checks[key] === 1) || (['title', 'description'].includes(key) && Boolean(checks[key]))
                ? '✓' : 'رعایت نشده'}
          </span>
        ))}
      </div>
    </Panel>
  );
}
function Competitor({ comp, index, estimatesEnabled = false, estimateNarratives = {}, layoutReview = null, contentMix = null, onRefreshLayout, onSaveLayout }) {
  const visual = measuredVisualScore(FIXED_SOCIAL_CRITERIA.find(item => item.id === 'visual_quality'), layoutReview?.visualQuality);
  const visualAdvice = key => {
    const criterion = key === 'layout' || key === 'highlights' ? 'channel_structure' : key === 'visualQuality' ? 'visual_quality' : 'candidate_creative_script_visual_quality';
    const entry = Object.entries(estimateNarratives).find(([id]) => id.startsWith(`${comp.name}|social|`) && id.endsWith(`|${criterion}`));
    return `≈ ۰٫۵۰ از ۱ · برآورد اولیه${entry ? ` — پیشنهاد: ${entry[1]}` : ''}`;
  };
  const ig = comp.instagramAnalytics || {};
  const web = comp.websiteAnalytics || {};
  // Only what was actually reviewed gets a card; the reason posts are missing is shown once above.
  const reviewedText = {
    visualQuality: visual ? `${visual.rawScore} از ۳ — ${visual.evidence}` : '',
    highlights: highlightSummary(layoutReview?.highlights),
    layout: layoutSummary(layoutReview),
  };
  const contentCards = ['visualQuality', 'creativity', 'scriptTopic', 'captions', 'storytelling', 'bio', 'highlights', 'layout'].map((key) => {
    const visualOnly = ['visualQuality', 'creativity', 'storytelling', 'highlights', 'layout'].includes(key);
    // Without posts there is nothing to say about their topics or captions.
    if (ig.collection?.message && ['scriptTopic', 'captions'].includes(key)) return [key, ''];
    if (key === 'scriptTopic' && contentMix) return [key, contentMix];
    return [key, visualOnly ? reviewedText[key] || (estimatesEnabled ? visualAdvice(key) : '') : ig.contentAnalysis?.[key]];
  }).filter(([, value]) => value);
  const websiteFacts = hasNoWorkingSite(comp) ? [['امتیاز وب‌سایت', '0/100'], ['SEO', '0/100']] : [
    ['UX', web.uxScore == null ? null : `${web.uxScore}/10`],
    ['Mobile', web.mobileFriendly == null ? null : state(web.mobileFriendly, 'مناسب', 'نیازمند بهبود')],
    ['SEO', web.seoScore == null && web.seoStatus === 'ممیزی نشده' ? null : web.seoStatus],
    ['رزرو آنلاین', web.onlineBooking == null ? null : state(web.onlineBooking, 'فعال', 'غیرفعال')],
    ['پشتیبانی', web.liveSupport == null ? null : state(web.liveSupport, 'فعال', 'غیرفعال')],
  ].filter(([, value]) => value);
  const verifiedFirst = ig.firstPostStatus === 'verified' ? ig.firstPost : null;
  return (
    <article className="rd-competitor">
      <div className="rd-competitor-head">
        <span>{comp.isTarget ? 'T' : String(index).padStart(2, '0')}</span>
        <div>
          <small>
            {comp.isTarget ? 'TARGET BUSINESS PROFILE' : 'COMPETITOR PROFILE'}
          </small>
          <h2>{comp.name}</h2>
          <p>
            {comp.bio ||
              comp.description ||
              comp.location ||
              'اطلاعات معرفی در دسترس نیست.'}
          </p>
        </div>
        {comp.overallScore != null && <strong>
          {comp.overallScore}
          <small>/10</small>
        </strong>}
      </div>
      <div className="rd-grid">
        <Panel kicker="BUSINESS MODEL" title="مدل کسب‌وکار و خدمات">
          <div className="rd-tags">
            {arr(comp.services).map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
          <h3>اقدامات بازاریابی و برندینگ</h3>
          <ul>
            {arr(comp.marketingActions).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Panel>
        <Panel kicker="INSTAGRAM SNAPSHOT · APIFY" title="شاخص‌های قطعی نمونه">
          {ig.collection?.message && (
            <div className="rd-ig-reason" role="note">
              <b>چرا داده پست‌های اینستاگرام موجود نیست؟ {ig.collection.label}</b>
              <p>{ig.collection.message}</p>
              {ig.collection.sourceMessage && (
                <p>پیام دریافت‌شده: <q dir="ltr">{ig.collection.sourceMessage}</q></p>
              )}
            </div>
          )}
          <dl className="rd-dl">
            {[
              ['اولین پست کل پیج', verifiedFirst && date(verifiedFirst)],
              ['قدیمی‌ترین پست نمونه', ig.oldestSampledPost && date(ig.oldestSampledPost)],
              ['جدیدترین پست نمونه', ig.lastPost && date(ig.lastPost)],
              ['پست بررسی‌شده', ig.postsAnalyzed],
              ['کل پست‌های پیج', ig.totalPosts ?? comp.posts],
              ['فالوور', (ig.followers ?? comp.followers) == null ? null : n(ig.followers ?? comp.followers)],
              ['نرخ تعامل نمونه', ig.engagementRate == null ? null : `${ig.engagementRate}%`],
            ].filter(([, value]) => value != null && value !== '').map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            {ig.medianLikes != null && (
              <div>
                <dt>میانه لایک و نظر هر پست</dt>
                <dd>{n(ig.medianLikes)} / {n(ig.medianComments)}</dd>
              </div>
            )}
            {ig.hiddenLikePosts > 0 && (
              <div>
                <dt>پست با لایک پنهان</dt>
                <dd>{ig.hiddenLikePosts}</dd>
              </div>
            )}
          </dl>
          {!ig.collection?.message && (
            <p className="rd-empty">
              تاریخ قدیمی‌ترین پست نمونه، تاریخ ایجاد یا اولین پست پیج نیست.
            </p>
          )}
        </Panel>
        <Panel
          className="rd-span-2"
          kicker="CONTENT AUDIT · SAMPLE"
          title="تحلیل محتوای Instagram">
          <div className="rd-analysis">
            {contentCards.map(([key, value]) => (
              <div key={key}>
                <b>{key === 'scriptTopic' && !contentMix ? 'موضوع‌های اصلی محتوا' : LABELS[key] || key}</b>
                <p>{value}</p>
              </div>
            ))}
          </div>
          {!contentCards.length && <Empty />}
          <div className="rd-format">
            {Object.entries(ig.mediaDistribution || {}).map(([key, value]) => (
              <PercentBar key={key} label={key} value={value} />
            ))}
          </div>
          {ig.bestContent?.link && (
            <div className="rd-best">
              <span>محتوای برتر در نمونه بررسی‌شده</span>
              <b>{ig.bestContent.title}</b>
              <Link href={ig.bestContent.link}>مشاهده پست</Link>
            </div>
          )}
        </Panel>
        <Panel className="rd-span-2" kicker="INSTAGRAM PAGE" title="هایلایت‌ها و ظاهر صفحه اینستاگرام">
          <LayoutReview review={layoutReview} onRefresh={onRefreshLayout} onSave={onSaveLayout} />
        </Panel>
        <Panel
          className="rd-span-2"
          kicker="WEBSITE AUDIT"
          title="تحلیل Website">
          {websiteNote(web.collection) && <p className="rd-ig-reason">{websiteNote(web.collection)}</p>}
          {websiteFacts.length > 0 && <div className="rd-web">
            {websiteFacts.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>}
          {!websiteFacts.length && !web.narrative && <Empty />}
          {web.narrative && (
            <p
              className="rd-narrative"
              style={{
                marginTop: '16px',
                fontSize: '0.9rem',
                lineHeight: '1.6',
                color: '#b2c3c7',
              }}>
              {web.narrative}
            </p>
          )}
        </Panel>
      </div>
    </article>
  );
}

function Comparison({ data }) {
  const items = [
    ...(data.targetAnalysis ? [data.targetAnalysis] : []),
    ...arr(data.competitorAnalysis),
  ];
  const estimatesEnabled = data.cpmEstimation?.enabled === true;
  const rows = arr((estimatesEnabled ? completeCpmEstimates(data.cpmModel, data.cpmMatrix, data.cpmEstimation?.narratives) : data.cpmMatrix)?.rows);
  const factors = data.cpmModel ? comparableModel(data.cpmModel, rows).factors : [];
  return (
    <div className="rd-grid">
      {estimatesEnabled && <p className="rd-span-2 rd-cpm-note">مقایسه امتیازها شامل برآورد اولیه برای معیارهای بررسی‌نشده است؛ روش و جزئیات در بخش CPM آمده است.</p>}
      <Panel kicker="BENCHMARK" title="مقایسه نقاط قوت">
        <div className="rd-compare">
          {items.map((c) => (
            <div key={c.name}>
              <h3>
                {c.name}
                {c.isTarget ? ' · هدف' : ''}
              </h3>
              {arr(c.strengths).map((x) => (
                <p key={x}>+ {x}</p>
              ))}
            </div>
          ))}
        </div>
      </Panel>
      <Panel kicker="MARKET GAPS" title="شکاف‌ها و نقاط ضعف">
        <div className="rd-compare">
          {items.map((c) => (
            <div key={c.name}>
              <h3>
                {c.name}
                {c.isTarget ? ' · هدف' : ''}
              </h3>
              {arr(c.weaknesses).map((x) => (
                <p key={x}>− {x}</p>
              ))}
            </div>
          ))}
        </div>
      </Panel>
      {factors.length > 0 && (
        <Panel
          className="rd-span-2"
          kicker="FACTOR GAP ANALYSIS"
          title="شکاف عملکردی در همه فاکتورها">
          <p className="rd-cpm-note">
            این جدول شکاف بیزینس هدف را در برابر بهترین رقیب هر فاکتور نشان
            می‌دهد؛ مقایسه فقط بر شواهد منتشرشده در کانال‌های منتخب استوار است.
          </p>
          <div className="rd-table">
            <table>
              <thead>
                <tr>
                  <th>فاکتور</th>
                  <th>هدف</th>
                  <th>بهترین رقیب</th>
                  <th>شکاف</th>
                  <th>برداشت</th>
                </tr>
              </thead>
              <tbody>
                {factors.map((factor) => {
                  const targetRow = rows.find((row) => row.isTarget);
                  const targetScore =
                    targetRow?.factorScores?.[factor.id]?.score;
                  const competitorScores = rows
                    .filter((row) => !row.isTarget)
                    .map((row) => row.factorScores?.[factor.id]?.score)
                    .filter((score) => score != null);
                  const best = competitorScores.length
                    ? Math.max(...competitorScores)
                    : null;
                  const gap =
                    targetScore == null || best == null
                      ? null
                      : targetScore - best;
                  return (
                    <tr key={factor.id}>
                      <td>
                        <b>{factor.label}</b>
                      </td>
                      <td>
                        {targetScore == null ? '—' : targetScore.toFixed(2)}
                      </td>
                      <td>{best == null ? '—' : best.toFixed(2)}</td>
                      <td
                        className={
                          gap != null && gap < 0 ? 'gap-negative' : ''
                        }>
                        {gap == null
                          ? '—'
                          : `${gap > 0 ? '+' : ''}${gap.toFixed(2)}`}
                      </td>
                      <td>
                        {gap == null
                          ? 'ارزیابی نشده'
                          : gap < -0.1
                            ? (estimatesEnabled ? 'برآورد پایین‌تر از رقبا' : 'نیازمند اقدام')
                            : gap > 0.1
                              ? (estimatesEnabled ? 'برآورد بالاتر از رقبا' : 'مزیت رقابتی')
                              : 'نزدیک به رقبا'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
function Swot({ data }) {
  return (
    <div className="rd-swot">
      {[
        ['strengths', 'نقاط قوت'],
        ['weaknesses', 'نقاط ضعف'],
        ['opportunities', 'فرصت‌ها'],
        ['threats', 'تهدیدها'],
      ].map(([key, title], i) => (
        <Panel key={key} kicker={['S', 'W', 'O', 'T'][i]} title={title}>
          {arr(data.swot?.[key]).map((x) => (
            <p key={x}>{x}</p>
          ))}
        </Panel>
      ))}
    </div>
  );
}
function LegacyCpm({ data }) {
  return (
    <>
      <Panel kicker="WEIGHTED RESULT" title="جدول امتیازات نهایی">
        <div className="rd-table">
          <table>
            <thead>
              <tr>
                <th>برند</th>
                <th>Instagram</th>
                <th>Website</th>
                <th>اعتبار</th>
                <th>محصول</th>
                <th>مجموع</th>
              </tr>
            </thead>
            <tbody>
              {arr(data.cpmMatrix?.rows).map((r) => (
                <tr key={r.name} className={r.isTarget ? 'is-target' : ''}>
                  <td>
                    <b>{r.name}</b>
                  </td>
                  <td>{r.instagram}</td>
                  <td>{r.website}</td>
                  <td>{r.credibility}</td>
                  <td>{r.services}</td>
                  <td>
                    <b>{r.total}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="rd-cpm-cards">
        {arr(data.cpmMatrix?.rows).map((row) => (
          <Panel
            key={row.name}
            kicker={row.isTarget ? 'TARGET BRAND' : 'COMPETITOR'}
            title={row.name}>
            {Object.entries(FACTORS).map(([group, items]) => (
              <div className="rd-factor" key={group}>
                <h3>{items[0]}</h3>
                {items.slice(1).map((key) => (
                  <ScoreBar
                    key={key}
                    label={LABELS[key]}
                    value={row[group]?.[key]}
                  />
                ))}
              </div>
            ))}
          </Panel>
        ))}
      </div>
    </>
  );
}
function DynamicCpm({ data }) {
  const estimatesEnabled = data.cpmEstimation?.enabled === true;
  const rows = arr((estimatesEnabled ? completeCpmEstimates(data.cpmModel, data.cpmMatrix, data.cpmEstimation?.narratives) : data.cpmMatrix)?.rows);
  const model = comparableModel(data.cpmModel, rows);
  return (
    <>
      <Panel kicker="APPROVED METHODOLOGY" title="مدل کارشناسی تأییدشده">
        <p className="rd-cpm-note">{model.rationale}</p>
        <div className="rd-cpm-model-grid">
          {model.factors.map((factor) => (
            <article key={factor.id}>
              <div>
                <b>{factor.label}</b>
                <strong>{Math.round(Number(factor.weight) * 100)}٪</strong>
              </div>
              <p>{factor.weightRationale || factor.reason}</p>
              <small>
                اطمینان:{' '}
                {factor.confidence === 'high'
                  ? 'بالا'
                  : factor.confidence === 'low'
                    ? 'پایین'
                    : 'متوسط'}
              </small>
            </article>
          ))}
        </div>
        <p className="rd-cpm-lock">
          نسخه {model.version} · قفل‌شده برای تمام رقبا ·{' '}
          {model.operatorEdited
            ? 'اصلاح‌شده و تأییدشده توسط اپراتور'
            : 'تأییدشده توسط اپراتور'}
        </p>
      </Panel>
      <Panel
        kicker="PROJECT-SPECIFIC CPM · LOCKED"
        title={estimatesEnabled ? "جدول امتیازها با تکمیل موارد خالی از طریق برآورد" : "جدول امتیازها با درنظرگرفتن اهمیت هر معیار"}>
        {estimatesEnabled && <p className="rd-cpm-note">≈ یعنی امتیاز برآوردی؛ مبنا میانه امتیاز برندهای دارای داده در همان معیار است. در نبود نمونه مرجع، مقدار میانی ۰٫۵۰ به کار رفته است. امتیاز کل شامل این برآوردهاست.</p>}
        {!estimatesEnabled && <p className="rd-cpm-note">
          امتیازها بین صفر و یک‌اند. اگر داده یک برند برای معیاری دریافت نشود، نمره آن معیار صفر است و دلیلش کنار نمره آمده است.
          معیاری که برای هیچ برندی قابل سنجش نبوده، نمایش داده نمی‌شود و وزن آن میان معیارهای دیگر تقسیم شده است.
        </p>}
        <div className="rd-table">
          <table>
            <thead>
              <tr>
                <th>برند</th>
                {model.factors.map((f) => (
                  <th key={f.id}>
                    {f.label}
                    <small className="rd-cpm-weight">
                      وزن {Math.round(Number(f.weight) * 100)}٪
                    </small>
                  </th>
                ))}
                <th>CPM وزنی</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name} className={row.isTarget ? 'is-target' : ''}>
                  <td>
                    <b>{row.name}</b>
                  </td>
                  {model.factors.map((f) => (
                    <td key={f.id}>
                      {row.factorScores?.[f.id]?.estimated && '≈ '}{row.factorScores?.[f.id]?.score == null
                        ? '—'
                        : row.factorScores[f.id].score.toFixed(2)}
                      {f.id === 'website' && row.factorScores[f.id]?.coverage != null && (
                        <small className="rd-cpm-weight">پوشش ارزیابی {Math.round(row.factorScores[f.id].coverage * 100)}٪</small>
                      )}
                    </td>
                  ))}
                  <td>
                    <b>{row.estimated && '≈ '}{row.total == null ? '—' : row.total.toFixed(2)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="rd-cpm-cards">
        {rows.map((row) => (
          <Panel
            key={row.name}
            kicker={row.isTarget ? 'TARGET BRAND' : 'COMPETITOR'}
            title={row.name}>
            {model.factors.map((factor) => (
              <div className="rd-factor" key={factor.id}>
                <h3>
                  {factor.label}{' '}
                  <small>
                    وزن {Math.round(Number(factor.weight) * 100)}٪ ·{' '}
                    {row.factorScores?.[factor.id]?.estimated && '≈ '}{row.factorScores?.[factor.id]?.score == null
                      ? '—'
                      : row.factorScores[factor.id].score.toFixed(2)}
                  </small>
                </h3>
                {factor.dependentVariables.map((dependent) => {
                  const dependentResult =
                    row.factorScores?.[factor.id]?.dependentScores?.[
                      dependent.id
                    ];
                  return (
                    <div className="rd-cpm-dependent" key={dependent.id}>
                      <div>
                        <b>
                          {dependent.label}{' '}
                          <small>
                            ({Math.round(Number(dependent.weight) * 100)}٪)
                          </small>
                        </b>
                        <strong>
                          {dependentResult?.estimated && '≈ '}{dependentResult?.score == null
                            ? '—'
                            : dependentResult.score.toFixed(2)}
                        </strong>
                      </div>
                      {dependent.independentVariables.map((criterion) => {
                        const result =
                          dependentResult?.independentScores?.[criterion.id];
                        return (
                          <div className="rd-cpm-criterion" key={criterion.id}>
                            <UnitScore
                              label={`${result?.estimated ? "≈ " : ""}${criterion.label} · ${Math.round(Number(criterion.weight) * 100)}٪`}
                              value={result?.normalizedScore}
                            />
                            <small>
                              {result?.estimated ? `برآورد اولیه: ${Number(result.rawScore.toFixed(2))} از ${criterion.scoring.max}` : result?.rawScore == null
                                ? 'ارزیابی نشده'
                                : `${result.rawScore} از ${criterion.scoring.max}`}
                            </small>
                            {result?.evidence && <p>{result.estimated && <b>پیشنهاد: </b>}{result.evidence}</p>}
                            {arr(result?.evidencePosts).length > 0 && <small>پست‌های نمونه: {result.evidencePosts.map((url, i) => <span key={url}>{i > 0 && '، '}<a href={url} target="_blank" rel="noreferrer">پست {(i + 1).toLocaleString('fa-IR')}</a></span>)}</small>}
                            {arr(result?.evidenceIds).length > 0 && <small>شناسه شواهد در فهرست منابع: {result.evidenceIds.join('، ')} · {row.name}</small>}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </Panel>
        ))}
      </div>
    </>
  );
}
function FactorOverviews({ data }) {
  const labels = {
    social: 'سوشال',
    website: 'وب‌سایت',
    product_service: 'محصول / خدمت',
    industry_specific: 'عوامل ویژه صنعت',
  };
  const items = Object.entries(data.factorOverviews || {});
  if (!items.length) return null;
  return (
    <Panel kicker="QUALITATIVE READOUT" title="مقدمه کیفی فاکتورهای رقابتی">
      <p className="rd-cpm-note">
        این جمع‌بندی بعد از تحلیل امتیازها و شواهد هر فاکتور ساخته شده است؛
        اعداد در جدول پایین قابل مشاهده‌اند.
      </p>
      <div className="rd-factor-overviews">
        {items.map(([key, value]) => (
          <article key={key}>
            <span>{labels[key] || key}</span>
            <p>{value}</p>
          </article>
        ))}
      </div>
    </Panel>
  );
}
function Cpm({ data }) {
  const shownIds = new Set((data.cpmModel ? comparableModel(data.cpmModel, arr(data.cpmMatrix?.rows)).factors : []).flatMap((factor) => factor.dependentVariables.flatMap((group) => group.independentVariables.map((criterion) => criterion.id))));
  const isShown = (item) => data.cpmEstimation?.enabled || data.cpmModel.digitalCriteriaVersion !== 2 || shownIds.has(item.id);
  return data.cpmModel ? (
    <>
      <FactorOverviews data={data} />
      <DynamicCpm data={data} />
      <Panel title="شاخص‌های پایه و تکمیلی سوشال" info="شاخص‌های پایه ثابت‌اند. افزوده‌های گزارش مرجع در مرحله تأیید قابل تغییرند. نبود تصویر یا ویدئو به معنی کیفیت پایین نیست.">
        <div className="rd-analysis">{FIXED_SOCIAL_CRITERIA.filter(isShown).map(item => <div key={item.id}><b>{item.label}</b><small>{isBaseDigitalCriterion(item) ? ' — شاخص پایه' : ' — افزوده گزارش مرجع'}</small><p>{item.definition}</p>{item.requires === 'visual' && <p>{data.cpmEstimation?.enabled ? 'در جدول تکمیل‌شده، برای این معیار برآورد اولیه نمایش داده می‌شود.' : item.id === 'visual_quality' ? 'فقط از روی کاور پست‌ها و با چهار سنجه یکسان برای همه برندها امتیاز می‌گیرد؛ اگر عکس‌های یک برند دریافت نشود، نمره صفر می‌گیرد.' : VISUAL_REVIEW_NOTICE}</p>}</div>)}</div>
        {data.cpmModel.digitalCriteriaVersion !== 2 && <p>این گزارش با مدل قبلی امتیازدهی شده است. شاخص‌های ثابت اینجا نمایش داده می‌شوند؛ امتیازها و وزن‌های تأییدشده گزارش تغییر نکرده‌اند.</p>}
      </Panel>
      <Panel title="شاخص‌های وب‌سایت مطابق نمونه مرجع">
        <div className="rd-analysis">{FIXED_WEBSITE_CRITERIA.filter(isShown).map(item => <div key={item.id}><b>{item.label}</b><small>{isBaseDigitalCriterion(item) ? ' — شاخص پایه' : ' — افزوده گزارش مرجع'}</small><p>{item.definition || item.label}</p></div>)}</div>
      </Panel>
    </>
  ) : (
    <LegacyCpm data={data} />
  );
}
const BRAND_COLORS = ['#f2b35f', '#58c6bd', '#6ca8ff', '#ed7e91', '#b397ed', '#a4ce66', '#e38351', '#70cedf', '#df91d0', '#d3ca70', '#a5b7c7', '#a77c69'];
function BrandSymbol({ index = 0, isTarget: _isTarget, ...props }) {
  const color = BRAND_COLORS[index] || `hsl(${(index * 137.508) % 360} 65% 65%)`;
  return <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" {...props}>
    <circle cx={12} cy={12} r={9} fill={color} stroke="var(--map-marker-bg, #142127)" strokeWidth={2} />
  </svg>;
}
function PositioningMarker({ cx, cy, payload }) {
  const dx = payload?.markerDx || 0, dy = payload?.markerDy || 0;
  return <g role="img" aria-label={payload?.name}>
    <title>{payload?.name}</title>
    <svg x={cx + dx - 10} y={cy + dy - 10} width={20} height={20} viewBox="0 0 24 24">
      <BrandSymbol index={payload?.symbolIndex} isTarget={payload?.isTarget} width={24} height={24} />
    </svg>
  </g>;
}

function Maps({ data }) {
  const [chartWidths, setChartWidths] = useState({});
  const targetName = arr(data.cpmMatrix?.rows).find(
    (row) => row.isTarget,
  )?.name;
  const maps = reportPositioningMaps(data);
  const brandNames = [...new Set([...arr(data.cpmMatrix?.rows).map(row => row.name), ...maps.flatMap(map => arr(map.data).map(point => point.name))])];
  return (
    <div className="rd-maps">
      {maps.map((map, i) => {
        const points = arr(map.data).map((point) => ({
          ...point,
          symbolIndex: brandNames.indexOf(point.name),
          isTarget: Boolean(point.isTarget || point.name === targetName),
        }));
        const displayPoints = layoutPositioningMarkers(points, map.domain || [0, 10], Math.max(100, (chartWidths[i] || 500) - 100), 254);
        const targetPoints = displayPoints.filter((point) => point.isTarget);
        const competitorPoints = displayPoints.filter((point) => !point.isTarget);
        const domain = map.domain || [0, 10];
        const midpoint = map.midpoint ?? 5;
        const isCpmMap = map.source?.startsWith('cpm_factor_');
        const estimatedMap = map.source === 'cpm_factor_estimates';
        return (
          <Panel
            key={map.title || i}
            kicker={isCpmMap ? 'CPM POSITIONING MAP' : 'POSITIONING MAP'}
            title={map.title || `نقشه ${i + 1}`}>
            <p>{points.length} برند · {points.filter(point => !point.isTarget).length} رقیب{estimatedMap ? ' · مطابق جدول CPM، شامل برآوردهای ≈' : ''}</p>
            <p>هر دایره متعلق به یک برند است. برای خوانایی، دایره‌های نزدیک کمی از هم فاصله گرفته‌اند؛ امتیاز دقیق در جدول زیر آمده است. ≈ یعنی برآورد.</p>
            <div className="rd-brand-legend">
              {points.map(point => <span key={point.name}><BrandSymbol index={point.symbolIndex} isTarget={point.isTarget}/>{point.name}{point.isTarget ? ' · هدف' : ''}{point.estimated ? ' ≈' : ''}</span>)}
            </div>
            <ResponsiveContainer width="100%" height={340} onResize={(width) => setChartWidths(previous => previous[i] === width ? previous : { ...previous, [i]: width })}>
              <ScatterChart
                margin={{ top: 28, right: 30, bottom: 28, left: 10 }}>
                <CartesianGrid stroke="#2b3c43" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name={map.xAxis}
                  domain={domain}
                  tick={{ fill: '#84969b' }}
                  tickFormatter={(value) =>
                    Number(value).toFixed(isCpmMap ? 1 : 0)
                  }
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={map.yAxis}
                  domain={domain}
                  tick={{ fill: '#84969b' }}
                  tickFormatter={(value) =>
                    Number(value).toFixed(isCpmMap ? 1 : 0)
                  }
                />
                <ReferenceLine x={midpoint} stroke="#53656b" />
                <ReferenceLine y={midpoint} stroke="#53656b" />
                <Tooltip
                  cursor={{ stroke: '#70838a', strokeDasharray: '3 3' }}
                  content={({ active, payload }) =>
                    active && payload?.[0] ? (
                      <div className="rd-map-tooltip">
                        <b>{payload[0].payload.members?.length > 1 ? `${payload[0].payload.members.length} برند هم‌امتیاز` : payload[0].payload.name}</b>
                        {payload[0].payload.members?.map(member => <div key={member.name}>{member.name}{member.isTarget ? ' · برند هدف' : ''}{member.estimated ? ' ≈' : ''} · {member.x.toFixed(isCpmMap ? 2 : 0)} / {member.y.toFixed(isCpmMap ? 2 : 0)}</div>)}
                        <span>
                          {payload[0].payload.isTarget ? 'برند هدف' : 'رقیب'}
                        </span>
                        <small>
                          {map.xAxis}:{' '}
                          {Number(payload[0].payload.x).toFixed(
                            isCpmMap ? 2 : 0,
                          )}{' '}
                          · {map.yAxis}:{' '}
                          {Number(payload[0].payload.y).toFixed(
                            isCpmMap ? 2 : 0,
                          )}
                        </small>
                      </div>
                    ) : null
                  }
                />
                <Scatter
                  name="رقبا"
                  data={competitorPoints}
                  fill="#58c6bd"
                  isAnimationActive={false}
                  shape={PositioningMarker}
                />
                <Scatter
                  name="برند هدف"
                  data={targetPoints}
                  fill="#f2b35f"
                  isAnimationActive={false}
                  shape={PositioningMarker}
                />
              </ScatterChart>
            </ResponsiveContainer>
            <p>
              {map.xAxis} × {map.yAxis}
              {isCpmMap ? estimatedMap ? ' · مطابق جدول CPM تکمیل‌شده با برآورد' : points.some(point => point.estimated) ? ' · امتیازهای موجود از CPM تأییدشده؛ برای محورهای بدون امتیاز، برآورد ≈ از میانه سایر برندها' : ' · استخراج مستقیم از CPM تأییدشده' : ''}
            </p>
            {points.length > 0 && (
              <div className="rd-map-table rd-table">
                <table>
                  <thead>
                    <tr>
                      <th>برند</th>
                      <th>{map.xAxis} (X)</th>
                      <th>{map.yAxis} (Y)</th>
                      <th>نوع</th>
                    </tr>
                  </thead>
                  <tbody>
                    {points.map((point, index) => (
                      <tr
                        key={`${point.name || 'brand'}-${index}`}
                        className={point.isTarget ? 'is-target' : ''}>
                        <td>
                          <span className="rd-brand-name"><BrandSymbol index={point.symbolIndex} isTarget={point.isTarget}/><b>{point.name || '—'}{point.estimated ? ' ≈' : ''}</b></span>
                        </td>
                        <td>{Number(point.x).toFixed(isCpmMap ? 2 : 0)}</td>
                        <td>{Number(point.y).toFixed(isCpmMap ? 2 : 0)}</td>
                        <td>{point.isTarget ? 'برند هدف' : 'رقیب'}{point.limitedData ? ' · داده محدود' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!points.length && (
              <Empty>برای این دو فاکتور امتیاز مشترک کافی وجود ندارد.</Empty>
            )}
          </Panel>
        );
      })}
    </div>
  );
}
function Strategy({ data }) {
  return (
    <div className="rd-recs">
      {arr(data.recommendations).map((x, i) => (
        <Panel
          key={x.title}
          kicker={`PRIORITY ${x.priority || i + 1}`}
          title={x.title}>
          <p>{x.description}</p>
          {x.actionSteps && (
            <ul>
              {arr(x.actionSteps).map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </Panel>
      ))}
    </div>
  );
}
function AudienceTopics({
  data,
  onRefresh,
  busy,
  error,
  progress,
  provider,
  model,
  onProvider,
  onModel,
  models,
  modelsLoading,
  readOnly,
}) {
  const topics = arr(data.audienceTopics);
  const linkedTopics = topics.filter((item) => arr(item.platformSignals).some((signal) => signal.sourceUrl)).length;
  return (
    <Panel
      kicker={`EVERGREEN DEMAND · ${topics.length} TOPICS`}
      title="موضوعات پرتکرار و دغدغه‌محور مخاطب"
      info="Observed یعنی در داده‌های همین تحقیق شاهد مستقیم وجود دارد؛ Hypothesis باید اعتبارسنجی شود.">
      <div className="rd-topic-ai">
        {!readOnly && (
          <>
            <div>ارائه‌دهنده انتخاب‌شده در پنل</div>
            {provider === 'gemini' && models.length ? (
              <select
                value={model}
                readOnly
                onChange={(event) => onModel(event.target.value)}
                disabled={busy}>
                <option value="">انتخاب مدل</option>
                {models.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                dir="ltr"
                value={model}
                readOnly
                onChange={(event) => onModel(event.target.value)}
                disabled={busy}
                placeholder={
                  modelsLoading ? 'در حال دریافت مدل‌ها…' : 'نام مدل'
                }
              />
            )}
            <small>
              این انتخاب فقط برای تولید موضوعات همین گزارش استفاده می‌شود.
            </small>
          </>
        )}
      </div>
      <div className="rd-topic-toolbar">
        <p className="rd-lead">
          این فهرست درباره موضوع محتواست، نه قالب، هوک یا شیوه اجرا.{' '}
          {linkedTopics.toLocaleString('fa-IR')} مورد از {topics.length.toLocaleString('fa-IR')} موضوع
          به یک محتوای واقعی در همین تحقیق وصل است؛ بقیه فرضیه‌اند و باید
          بررسی شوند.
        </p>
        {!readOnly && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy || !model.trim()}>
            {busy ? (
              <>
                <LoaderCircle className="spin" size={16} /> در حال به‌روزرسانی…
              </>
            ) : topics.length ? (
              'به‌روزرسانی دوباره موضوعات'
            ) : (
              'دریافت موضوعات از Apify'
            )}
          </button>
        )}
      </div>
      {progress && <p className="rd-topic-progress">{progress}</p>}
      {error && <p className="presentation-error">{error}</p>}
      <div className="rd-topic-list">
        {topics.map((item, i) => (
          <article className="rd-topic" key={`${item.rank || i}-${item.topic}`}>
            <header>
              <span>{String(item.rank || i + 1).padStart(2, '0')}</span>
              <div>
                <small>
                  {item.searchIntent || '—'} · {item.journeyStage || '—'}
                </small>
                <h3>{item.topic}</h3>
              </div>
              <b className={`rd-topic-confidence ${item.confidence || 'low'}`}>
                {item.validationStatus || 'hypothesis'} ·{' '}
                {item.confidence || 'low'}
              </b>
            </header>
            <blockquote>{item.audienceQuestion}</blockquote>
            <p>
              <strong>دغدغه:</strong> {item.audienceConcern}
            </p>
            <p>
              <strong>چرا مهم است:</strong> {item.whyItMatters}
            </p>
            <div className="rd-topic-angles">
              {arr(item.contentAngles).map((angle) => (
                <span key={angle}>{angle}</span>
              ))}
            </div>
            <div className="rd-topic-signals">
              {arr(item.platformSignals).map((signal, index) => (
                <span
                  key={`${signal.platform}-${index}`}
                  title={signal.evidence}>
                  {signal.platform} · {signal.signalType}
                  {signal.sourceUrl && (
                    <>
                      {' '}
                      · <Link href={signal.sourceUrl}>شاهد</Link>
                    </>
                  )}
                </span>
              ))}
            </div>
            <details>
              <summary>عبارت‌های اعتبارسنجی و دلیل ماندگاری</summary>
              <p>{item.evergreenReason}</p>
              <ul>
                {arr(item.suggestedQueries).map((query) => (
                  <li key={query}>{query}</li>
                ))}
              </ul>
            </details>
          </article>
        ))}
      </div>
      {!topics.length && !busy && (
        <Empty>
          این گزارش قدیمی هنوز موضوع ندارد. «دریافت موضوعات از Apify» را بزنید؛
          سایر بخش‌ها تغییر نمی‌کنند.
        </Empty>
      )}
    </Panel>
  );
}
function Sources({ data }) {
  const links = new Set();
  [
    ...(data.targetAnalysis ? [data.targetAnalysis] : []),
    ...arr(data.competitorAnalysis),
  ].forEach((c) => {
    if (c.website) links.add(c.website);
    if (c.instagramHandle)
      links.add(
        `https://instagram.com/${String(c.instagramHandle).replace('@', '')}`,
      );
    if (c.instagramAnalytics?.bestContent?.link)
      links.add(c.instagramAnalytics.bestContent.link);
  });
  return (
    <Panel kicker="EVIDENCE REGISTER" title="منابع و شواهد">
      <ol className="rd-sources">
        {[...links].map((x) => (
          <li key={x}>
            <Link href={x}>{x}</Link>
          </li>
        ))}
      </ol>
      {arr(data.researchEvidence).length > 0 && <details><summary>شواهد استفاده‌شده در تحلیل ({data.researchEvidence.length})</summary><ol className="rd-sources">{data.researchEvidence.map(item => <li key={item.id}><b>{item.id} · {item.business} · {item.channel}</b>{item.url && <Link href={item.url}>{item.url}</Link>}<p>{item.excerpt}</p></li>)}</ol></details>}
      {!links.size && !arr(data.researchEvidence).length && <Empty />}
    </Panel>
  );
}

export default function ResearchDashboard({
  data: originalData,
  target,
  isMock,
  onReset,
  presentationAi,
  onRefreshTopics,
  onRefreshSeo,
  onRefreshLayout,
  onSaveLayout,
  onSaveAnalysis,
  readOnly = false,
  activeTab,
  onTabChange,
}) {
  const data = useMemo(() => displayTerms(simplifyLabels(originalData)), [originalData]);
  const { t } = useLanguage();
  const localizedTabs = TABS.map(([id]) => [id, t.dashboard.tabs[id]]);
  const [localTab, setLocalTab] = useState('industry');
  const tab = activeTab || localTab;
  const setTab = (id) => { setLocalTab(id); onTabChange?.(id); };
  const [selected, setSelected] = useState(0);
  const [printingAll, setPrintingAll] = useState(false);
  const [presentationOpen, setPresentationOpen] = useState(false);
  const [presentationBusy, setPresentationBusy] = useState(false);
  const [presentationError, setPresentationError] = useState('');
  const [presentationSuccess, setPresentationSuccess] = useState('');
  const [presentationOptions, setPresentationOptions] = useState({
    audience: 'مدیران و تصمیم‌گیرندگان کسب‌وکار',
    purpose: 'تصمیم‌گیری درباره جایگاه رقابتی و اولویت‌های رشد',
    slideCount: 16,
  });
  const [presentationProvider, setPresentationProvider] = useState('panel');
  const [presentationModel, setPresentationModel] = useState(
    presentationAi?.config?.model || target?.aiPolicy?.primaryModel || '',
  );
  const [presentationModels, setPresentationModels] = useState([]);
  const [presentationModelsLoading, setPresentationModelsLoading] =
    useState(false);
  const [presentationModelsError, setPresentationModelsError] = useState('');
  const [topicsBusy, setTopicsBusy] = useState(false);
  const [topicsError, setTopicsError] = useState('');
  const [topicsProgress, setTopicsProgress] = useState('');
  const [topicsProvider, setTopicsProvider] = useState('panel');
  const [topicsModel, setTopicsModel] = useState(
    presentationAi?.config?.model || target?.aiPolicy?.primaryModel || '',
  );
  const [topicsModels, setTopicsModels] = useState([]);
  const [topicsModelsLoading, setTopicsModelsLoading] = useState(false);
  const analyzedBusinesses = useMemo(
    () => [
      ...(data.targetAnalysis ? [data.targetAnalysis] : []),
      ...arr(data.competitorAnalysis),
    ],
    [data],
  );
  const competitor = analyzedBusinesses[selected];
  const refreshTopics = useCallback(async () => {
    if (!onRefreshTopics || topicsBusy) return;
    setTopicsBusy(true);
    setTopicsError('');
    setTopicsProgress('آماده‌سازی جمع‌آوری مستقل موضوعات…');
    try {
      const runtime = {
        provider: 'panel',
        config: {
          providerId: presentationAi?.config?.providerId || target?.aiPolicy?.providerId,
          model: topicsModel.trim(),
          fallbackModels: target?.aiPolicy?.fallbackModels || [],
        },
      };
      await onRefreshTopics(setTopicsProgress, runtime);
      setTopicsProgress('موضوع‌ها ساخته و در همین پروژه ذخیره شد.');
    } catch (error) {
      setTopicsError(error.message || 'به‌روزرسانی موضوعات ناموفق بود.');
    } finally {
      setTopicsBusy(false);
    }
  }, [onRefreshTopics, topicsBusy, topicsModel, target, presentationAi]);
  const sections = useMemo(
    () => ({
      industry: <Industry data={data} target={target} />,
      directory: <Directory data={data} />,
      competitors: (
        <>
          <div className="rd-subtabs">
            {analyzedBusinesses.map((c, i) => (
              <button
                key={`${c.name || 'business'}-${i}`}
                onClick={() => setSelected(i)}
                className={selected === i ? 'active' : ''}>
                {c.isTarget ? 'هدف · ' : ''}
                {c.name}
              </button>
            ))}
          </div>
          {competitor ? (
            <>
              <Competitor comp={withCpmScore(data, competitor)} index={selected} estimatesEnabled={data.cpmEstimation?.enabled === true} estimateNarratives={data.cpmEstimation?.narratives} layoutReview={layoutReviewFor(data.layoutReviews, competitor)} contentMix={contentMixText(data.contentMix, contentMixFor(data.contentMix, competitor))} onRefreshLayout={readOnly ? null : onRefreshLayout} onSaveLayout={onSaveLayout} />
              <SeoReport comp={competitor} />
            </>
          ) : (
            <Empty />
          )}
        </>
      ),
      seo: <SeoSection seo={data.seoAudit} onRefresh={readOnly ? null : onRefreshSeo} />,
      comparison: <Comparison data={data} />,
      swot: <Swot data={data} />,
      topics: (
        <AudienceTopics
          data={data}
          readOnly={readOnly}
          onRefresh={refreshTopics}
          busy={topicsBusy}
          error={topicsError}
          progress={topicsProgress}
          provider={topicsProvider}
          model={topicsModel}
          onProvider={(provider) => {
            setTopicsProvider(provider);
            setTopicsModel(
              provider === 'gemini'
                ? target?.aiPolicy?.primaryModel || 'gemini-3.8-flash'
                : '',
            );
          }}
          onModel={setTopicsModel}
          models={topicsModels}
          modelsLoading={topicsModelsLoading}
        />
      ),
      cpm: <Cpm data={data} />,
      maps: <Maps data={data} />,
      strategy: <Strategy data={data} />,
      sources: <Sources data={data} />,
    }),
    [
      data,
      target,
      selected,
      competitor,
      analyzedBusinesses,
      topicsBusy,
      topicsError,
      topicsProgress,
      refreshTopics,
      topicsProvider,
      topicsModel,
      topicsModels,
      topicsModelsLoading,
      readOnly,
      onRefreshSeo,
      onRefreshLayout,
      onSaveLayout,
    ],
  );
  useEffect(() => {
    if (!presentationOpen || presentationProvider !== 'gemini') return;
    let active = true;
    setPresentationModelsLoading(true);
    setPresentationModelsError('');
    fetch('/api/ai?action=models', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(body.error || `HTTP ${response.status}`);
        return body.models || [];
      })
      .then((models) => {
        if (!active) return;
        const normalized = models
          .map((item) => (typeof item === 'string' ? { id: item } : item))
          .filter((item) => item.id);
        setPresentationModels(normalized);
        setPresentationModel((current) =>
          normalized.some((item) => item.id === current)
            ? current
            : normalized[0]?.id || current,
        );
      })
      .catch((error) => {
        if (active)
          setPresentationModelsError(
            error.message ||
              'دریافت مدل‌ها ناموفق بود؛ نام مدل را دستی وارد کنید.',
          );
      })
      .finally(() => {
        if (active) setPresentationModelsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [presentationOpen, presentationProvider]);
  useEffect(() => {
    if (topicsProvider !== 'gemini') return;
    let active = true;
    setTopicsModelsLoading(true);
    fetch('/api/ai?action=models', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(body.error || `HTTP ${response.status}`);
        return body.models || [];
      })
      .then((models) => {
        if (!active) return;
        const normalized = models
          .map((item) => (typeof item === 'string' ? { id: item } : item))
          .filter((item) => item.id);
        setTopicsModels(normalized);
        setTopicsModel((current) =>
          normalized.some((item) => item.id === current)
            ? current
            : normalized[0]?.id || current,
        );
      })
      .catch((error) => {
        if (active)
          setTopicsError(`دریافت فهرست مدل‌ها ناموفق بود: ${error.message}`);
      })
      .finally(() => {
        if (active) setTopicsModelsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [topicsProvider]);
  const print = (all) => {
    setPrintingAll(all);
    setTimeout(() => window.print(), all ? 700 : 120);
  };
  const makePresentation = async () => {
    setPresentationBusy(true);
    setPresentationError('');
    setPresentationSuccess('');
    try {
      const runtime = {
        provider: 'panel',
        config: {
          providerId: presentationAi?.config?.providerId || target?.aiPolicy?.providerId,
          model: presentationModel.trim(),
          fallbackModels: target?.aiPolicy?.fallbackModels || [],
        },
      };
      const plan = await generatePresentationPlan(
        runtime.provider,
        runtime.config,
        data,
        target,
        { ...presentationOptions, checkpoint: { chunks: data.analysisChunks || {}, save: onSaveAnalysis } },
      );
      const { exportPresentation } = await import('../utils/presentation.js');
      const output = await exportPresentation(plan, target);
      setPresentationSuccess(
        `${output.slideCount} اسلاید ساخته و فایل ${output.fileName} دانلود شد.`,
      );
    } catch (error) {
      setPresentationError(
        error.message ||
          'ساخت پرزنتیشن ناموفق بود. مدل دیگری انتخاب کنید و دوباره تلاش کنید.',
      );
    } finally {
      setPresentationBusy(false);
    }
  };
  return (
    <div className="rd" dir={document.documentElement.dir}>
      <header className="rd-top">
        <button onClick={onReset}>
          <ArrowRight size={16} /> {readOnly ? 'بازگشت' : 'پروژه‌ها'}
        </button>
        <div>
          <b>{target?.name || 'گزارش تحقیق بازار'}</b>
          <span>
            Market Research · v0.0.4 {isMock ? '· DEMO' : ''}{' '}
            {readOnly ? '· OWNER PANEL' : ''}
          </span>
        </div>
        <div>
          {!readOnly && (
            <>
              <button onClick={() => downloadInteroperableReport(data, target)}>
                <Download size={15} /> خروجی JSON
              </button>
              <button
                className="rd-presentation-trigger"
                onClick={() => {
                  setPresentationOpen(true);
                  setPresentationError('');
                  setPresentationSuccess('');
                }}>
                <Presentation size={15} /> ساخت پرزنتیشن
              </button>
            </>
          )}
          <button onClick={() => print(false)}>
            <Printer size={15} /> صفحه جاری
          </button>
          <button onClick={() => print(true)}>
            <Printer size={15} /> کل گزارش
          </button>
        </div>
      </header>
      <nav className="rd-tabs">
        {localizedTabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setPrintingAll(false);
              setTab(id);
            }}
            className={tab === id ? 'active' : ''}>
            {label}
          </button>
        ))}
      </nav>
      <main className="rd-main">
        {(printingAll || tab === 'industry') && data.researchMethodology && <Panel kicker="RESEARCH SCOPE" title="دامنه و کیفیت شواهد"><p>دامنه: {data.researchMethodology.scope?.join('، ')} · {data.researchMethodology.sampleSize} کسب‌وکار بررسی‌شده</p><p>{data.researchMethodology.sampleLimitations}</p><p>نتایج دربارهٔ حضور و ادعاهای منتشرشده در وب و اینستاگرام است؛ سهم بازار یا کیفیت واقعی ارائه خدمات برآورد نشده است.</p>{arr(data.cpmMatrix?.rows).map(row => <p key={row.name}>{row.name}: پوشش شواهد {Math.round((row.coverage || 0) * 100)}٪ {row.comparable === false ? '— شواهد ناکافی برای رتبه‌بندی قابل اتکا' : ''}</p>)}{data.cpmSensitivity && <details><summary>حساسیت رتبه‌بندی به تغییر وزن‌ها</summary><p>تغییر وزن هر فاکتور به اندازه ۱۰ واحد درصد و تنظیم دوباره مجموع وزن‌ها؛ فقط برندهای دارای شواهد کافی مقایسه می‌شوند.</p>{data.cpmSensitivity.scenarios.map((scenario, index) => <p key={index}>{scenario.factorId} ({scenario.adjustment > 0 ? '+' : ''}{Math.round(scenario.adjustment * 100)}٪): {scenario.ranking.map(item => item.name).join(' ← ') || 'داده کافی نیست'}</p>)}</details>}</Panel>}

        {printingAll
          ? localizedTabs.map(([id, label]) => (
              <section className="rd-print-section" key={id}>
                <h1>{label}</h1>
                {sections[id]}
              </section>
            ))
          : sections[tab]}
      </main>
      {!readOnly && presentationOpen && (
        <div
          className="presentation-modal-backdrop"
          onClick={() => !presentationBusy && setPresentationOpen(false)}>
          <section
            className="presentation-modal"
            onClick={(event) => event.stopPropagation()}>
            <header>
              <div>
                <span>AI DECK STUDIO</span>
                <h2>ساخت پرزنتیشن مدیریتی</h2>
              </div>
              <button
                type="button"
                onClick={() => setPresentationOpen(false)}
                disabled={presentationBusy}>
                <X size={20} />
              </button>
            </header>
            <p>
              هوش مصنوعی روایت ارائه، تیترها و Speaker Notes را از همین گزارش
              می‌سازد؛ خروجی PowerPoint کاملاً قابل‌ویرایش است.
            </p>
            <div className="presentation-model-section">
              <div className="presentation-provider-tabs">ارائه‌دهنده انتخاب‌شده در پنل</div>
              <label>
                مدل تولیدکننده پرزنتیشن
                {presentationProvider === 'gemini' &&
                presentationModels.length ? (
                  <select
                    value={presentationModel}
                    readOnly
                    onChange={(event) =>
                      setPresentationModel(event.target.value)
                    }>
                    <option value="">مدل Gemini را انتخاب کنید</option>
                    {presentationModels.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id}
                        {item.owned_by ? ` · ${item.owned_by}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    dir="ltr"
                    value={presentationModel}
                    readOnly
                    onChange={(event) =>
                      setPresentationModel(event.target.value)
                    }
                    placeholder={
                      presentationModelsLoading
                        ? 'در حال دریافت مدل‌ها…'
                        : 'نام مدل Gemini'
                    }
                  />
                )}
              </label>
              {presentationModelsLoading && (
                <small>در حال دریافت مدل فعال Gemini…</small>
              )}
              {presentationModelsError && (
                <small className="presentation-model-error">
                  {presentationModelsError}
                </small>
              )}
              <small>
                این انتخاب فقط برای ساخت همین پرزنتیشن استفاده می‌شود و مدل
                گزارش را تغییر نمی‌دهد.
              </small>
            </div>
            <label>
              مخاطب ارائه
              <input
                value={presentationOptions.audience}
                onChange={(event) =>
                  setPresentationOptions({
                    ...presentationOptions,
                    audience: event.target.value,
                  })
                }
              />
            </label>
            <label>
              هدف ارائه
              <textarea
                rows="2"
                value={presentationOptions.purpose}
                onChange={(event) =>
                  setPresentationOptions({
                    ...presentationOptions,
                    purpose: event.target.value,
                  })
                }
              />
            </label>
            <label>
              تعداد اسلاید <strong>{presentationOptions.slideCount}</strong>
              <input
                type="range"
                min="10"
                max="22"
                value={presentationOptions.slideCount}
                onChange={(event) =>
                  setPresentationOptions({
                    ...presentationOptions,
                    purpose: event.target.value,
                  })
                }
              />
            </label>
            <div className="presentation-formats">
              <span>
                <b>PPTX</b> قابل‌ویرایش
              </span>
              <span>
                <b>Google Slides</b> آماده Import
              </span>
              <span>
                <b>Speaker Notes</b> همراه منابع
              </span>
            </div>
            {presentationBusy && (
              <div className="presentation-status">
                <LoaderCircle className="spin" size={18} />
                <div>
                  <b>AI در حال طراحی روایت اسلایدهاست…</b>
                  <small>
                    پس از ساخت محتوا، فایل PowerPoint خودکار دانلود می‌شود.
                  </small>
                </div>
              </div>
            )}
            {presentationError && (
              <p className="presentation-error">{presentationError}</p>
            )}
            {presentationSuccess && (
              <p className="presentation-success">✓ {presentationSuccess}</p>
            )}
            <footer>
              <button
                type="button"
                onClick={() => setPresentationOpen(false)}
                disabled={presentationBusy}>
                انصراف
              </button>
              <button
                type="button"
                className="presentation-build"
                onClick={makePresentation}
                disabled={
                  presentationBusy ||
                  !presentationModel.trim() ||
                  !presentationOptions.audience.trim() ||
                  !presentationOptions.purpose.trim()
                }>
                {presentationBusy ? (
                  <>
                    <LoaderCircle className="spin" size={16} /> در حال ساخت…
                  </>
                ) : (
                  <>
                    <Download size={16} /> ساخت و دانلود PPTX
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

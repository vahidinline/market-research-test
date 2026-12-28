export async function discoverSeoFiles(target, fetcher = fetch) {
  const origin = new URL(target).origin;
  const probe = async (url, kind) => {
    try {
      const response = await fetcher(url, { headers: { 'user-agent': 'MarketResearchBot/0.0.2' }, signal: AbortSignal.timeout(8000), redirect: 'follow' });
      const body = (await response.text()).slice(0, 1000000);
      const valid = kind === 'robots'
        ? !/<(?:html|!doctype)/i.test(body) && /^\s*(?:user-agent|sitemap)\s*:/im.test(body)
        : /<(?:[\w-]+:)?(?:urlset|sitemapindex)\b/i.test(body) && !/<html\b/i.test(body);
      return { url, finalUrl: response.url || url, status: response.status,
        present: response.ok && valid ? true : [404, 410].includes(response.status) ? false : null,
        ...(kind === 'robots' && response.ok && valid ? { body } : {}) };
    } catch { return { url, status: null, present: null }; }
  };
  const robots = await probe(`${origin}/robots.txt`, 'robots');
  const declared = [...(robots.body || '').matchAll(/^\s*Sitemap:\s*(\S+)/gim)]
    .map(match => { try { return new URL(match[1], origin); } catch { return null; } })
    .filter(url => url && url.origin === origin).map(url => url.href);
  const candidates = [...new Set([...declared.slice(0, 3), `${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`])];
  const attempts = await Promise.all(candidates.map(url => probe(url, 'sitemap')));
  const found = attempts.find(item => item.present === true);
  // Even 404s on common paths do not prove no sitemap exists elsewhere.
  const sitemap = { present: found ? true : null, url: found?.url || null, attempts };
  delete robots.body;
  return { robots, sitemap };
}

export const seoAudit = (html, target, response, discovery = {}) => {
  const count = (pattern) => (html.match(pattern) || []).length;
  const title =
    html
      .match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ?.replace(/<[^>]+>/g, '')
      .trim() || '';
  const description =
    html
      .match(
        /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i,
      )?.[1]
      ?.trim() || '';
  const canonical = Boolean(
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i),
  );
  const h1 = count(/<h1\b/gi);
  const images = count(/<img\b/gi);
  const imagesWithAlt = count(/<img\b[^>]*\balt=["'][^"']*["']/gi);
  const viewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const lang = /<html[^>]+\blang=["'][^"']+["']/i.test(html);
  const schema =
    /application\/ld\+json|itemtype=["']https?:\/\/schema\.org/i.test(html);
  const robots = discovery.robots?.present ?? null;
  const sitemap = discovery.sitemap?.present ?? null;
  const indexable =
    !/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html);
  const internalLinks = count(/<a\b[^>]+href=["'][^"']+["']/gi);
  const score = (items) =>
    items.some(item => item != null) ? (items.filter(item => item === true).length / items.filter(item => item != null).length) * 100 : null;
  const onPage = score([
    Boolean(title),
    Boolean(description),
    h1 === 1,
    canonical,
    images === 0 || imagesWithAlt / images >= 0.7,
    internalLinks > 2,
    schema,
  ]);
  const technical = score([
    response.ok,
    target.protocol === 'https:',
    viewport,
    lang,
    indexable,
    robots,
    sitemap,
  ]);
  return {
    version: 2,
    auditedAt: new Date().toISOString(),
    discovery,
    onPage,
    technical,
    offPage: null,
    overall: Math.round(onPage * 0.55 + technical * 0.45),
    checks: {
      title,
      description,
      h1,
      canonical,
      images,
      imagesWithAlt,
      schema,
      https: target.protocol === 'https:',
      viewport,
      lang,
      indexable,
      robots,
      sitemap,
      status: response.status,
    },
  };
};


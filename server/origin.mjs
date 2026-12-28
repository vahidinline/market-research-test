// Configuration may contain a trailing slash. Browser Origin headers never do.
export function configuredOrigins(value = process.env.PUBLIC_ORIGIN) {
  if (!value?.trim()) return [];
  return value.split(',').map(part => {
    let url;
    try { url = new URL(part.trim()); } catch { throw new Error('Invalid PUBLIC_ORIGIN configuration.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error('Invalid PUBLIC_ORIGIN configuration.');
    return url.origin;
  });
}

export function allowedOrigin(origin, requestUrl, configured = process.env.PUBLIC_ORIGIN) {
  const allowed = configuredOrigins(configured);
  return (allowed.length ? allowed : [new URL(requestUrl).origin]).includes(origin);
}

// Cutting text by length can split an emoji in half. The lone half makes stored
// or transmitted JSON invalid, so remove it at the boundaries.
const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export function wellFormed(value) {
  if (typeof value === 'string') return value.replace(lone, '');
  if (Array.isArray(value)) return value.map(wellFormed);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, wellFormed(item)]));
  return value;
}

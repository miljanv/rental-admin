/**
 * An amount as people type it: "185.000,00", "185000", "185000.50". Null when the text is not a
 * number. Without decimals it matches the whole dinar.
 */
export const parseSearchAmount = (text: string): { gte: number; lt: number } | null => {
  const compact = text.replace(/\s|rsd|din\.?/giu, '');

  if (!/^\d[\d.,]*$/u.test(compact)) {
    return null;
  }

  // A comma is the decimal mark; dots before it (or dots followed by three digits) group thousands.
  const normalized = compact.includes(',')
    ? compact.replace(/\./gu, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/u.test(compact)
      ? compact.replace(/\./gu, '')
      : compact;
  const value = Number(normalized);

  if (!Number.isFinite(value)) {
    return null;
  }

  return normalized.includes('.')
    ? { gte: value - 0.005, lt: value + 0.005 }
    : { gte: value, lt: value + 1 };
};

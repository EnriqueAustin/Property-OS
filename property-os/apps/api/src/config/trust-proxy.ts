/**
 * How many proxies sit in front of the API, or their addresses. Without it every
 * visitor shares the proxy's address, so they share one rate limit and PayFast's
 * notifications look like they come from somewhere else.
 */
export function trustProxySetting(raw = process.env.TRUST_PROXY): number | string | false {
  const value = raw?.trim();
  if (!value || value === 'false') return false;
  return /^\d+$/.test(value) ? Number(value) : value;
}

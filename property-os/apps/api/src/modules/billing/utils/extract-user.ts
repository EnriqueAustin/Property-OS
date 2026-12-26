/**
 * Resolve the acting user's id from a request inside a global guard.
 *
 * Prefers `req.user` (populated by the global JwtAuthGuard). Because the
 * execution order of multiple APP_GUARD providers across modules is not
 * guaranteed, this falls back to reading the (unverified) JWT payload from the
 * Authorization header when `req.user` is not yet set. This fallback is only
 * used to count usage / resolve the billing account — it is never a security
 * boundary, since JwtAuthGuard still verifies the token and rejects a forged
 * or expired one before the request can complete.
 */
export function extractUserId(req: any): string | undefined {
  const fromUser: string | undefined = req?.user?.userId ?? req?.user?.sub;
  if (fromUser) return fromUser;

  const header: string | undefined = req?.headers?.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const token = header.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length < 2) return undefined;
  try {
    const json = Buffer.from(parts[1], 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return payload?.sub ?? payload?.userId;
  } catch {
    return undefined;
  }
}

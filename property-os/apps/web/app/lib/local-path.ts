/** A page on this site to go to after signing in. Anything else becomes the dashboard. */
export function localPath(target: string | null): string {
  const base = 'http://local.invalid';
  if (!target?.startsWith('/')) return '/dashboard';
  try {
    const url = new URL(target, base);
    const path = url.pathname + url.search + url.hash;
    return url.origin === base && !path.startsWith('//') ? path : '/dashboard';
  } catch {
    return '/dashboard';
  }
}

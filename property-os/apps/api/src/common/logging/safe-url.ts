/** Paths and query values that work as a key on their own must not reach the logs. */
export function safeUrl(url: string | undefined): string | undefined {
  return url
    ?.replace(/(\/quotes\/)[^/?#]+/g, '$1[REDACTED]')
    .replace(/([?&](?:token|code|key|secret)=)[^&#]*/gi, '$1[REDACTED]');
}

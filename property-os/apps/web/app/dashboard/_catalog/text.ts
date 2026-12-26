/** "+10%", "-15%" or "0%". */
export function signedPercent(value: number): string {
  const n = Number(value);
  if (n === 0) return '0%';
  return `${n > 0 ? '+' : '-'}${Math.abs(n)}%`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Empty number inputs stay empty strings; anything else becomes a number. */
export function toNumber(value: string): number | undefined {
  return value.trim() === '' ? undefined : Number(value);
}

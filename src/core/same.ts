/**
 * The new value, but with every part that has not changed taken from the old one. Messages arrive as fresh
 * objects; without this, whatever is worked out from them would be worked out again with each message.
 */
export function keepSame<T>(old: unknown, now: T): T {
  if (old === now || typeof old !== 'object' || typeof now !== 'object' || !old || !now || Array.isArray(old) !== Array.isArray(now)) return now;
  const a = old as Record<string, unknown>, b = now as Record<string, unknown>, keys = Object.keys(b);
  let same = keys.length === Object.keys(a).length;
  for (const k of keys) { b[k] = keepSame(a[k], b[k]); if (b[k] !== a[k] || !(k in a)) same = false; }
  return same ? (old as T) : now;
}

/** The public frontend origin is configurable independently of the API server. */
export function resolvePublicOrigin(configured: string | undefined, fallback: string): string {
  const value = (configured || fallback).trim();
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Set VITE_PUBLIC_APP_URL to a valid public website address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('VITE_PUBLIC_APP_URL must be an HTTP(S) origin without a path, credentials or query.');
  }
  return url.origin;
}

export function isLoopbackOrigin(origin: string): boolean {
  const host = new URL(origin).hostname.toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '[::1]' || /^127\./.test(host);
}

export function publicUrl(origin: string, path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Invalid public route');
  return `${origin}${path}`;
}

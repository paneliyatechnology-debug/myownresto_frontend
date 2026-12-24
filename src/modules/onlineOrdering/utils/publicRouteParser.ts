export type PublicRouteMatch =
  | { kind: 'none' }
  | { kind: 'menu'; outletSlug: string; tableCode?: string }
  | { kind: 'qr'; qrToken: string }
  | { kind: 'track'; orderId: string; token: string };

export function parsePublicRoute(
  pathname: string,
  search: string = '',
): PublicRouteMatch {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const parts = cleanPath.split('/').filter(Boolean);
  const params = new URLSearchParams(search);

  if (parts[0] === 'qr' && parts[1]) {
    return { kind: 'qr', qrToken: decodeURIComponent(parts[1]) };
  }

  if (parts[0] === 'menu' && parts[1]) {
    return {
      kind: 'menu',
      outletSlug: decodeURIComponent(parts[1]),
      tableCode: parts[2] ? decodeURIComponent(parts[2]) : undefined,
    };
  }

  if ((parts[0] === 'order' || parts[0] === 'track') && parts[1]) {
    return {
      kind: 'track',
      orderId: decodeURIComponent(parts[1]),
      token: params.get('token') || '',
    };
  }

  return { kind: 'none' };
}

export function navigatePublicPath(path: string): void {
  if (typeof window === 'undefined') return;
  const fromMenu = /^\/(menu|qr)\//.test(window.location.pathname) && path.startsWith('/track/');
  window.history.pushState(fromMenu ? { menuPath: window.location.pathname } : {}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

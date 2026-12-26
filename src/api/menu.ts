import { apiFetch } from './client';
import type { Category, MenuItem } from '../types/pos';

interface Catalog<T> {
  imageRevision?: string;
  reuseImages?: boolean;
  items: T[];
  categories: Required<Category>[];
}

// Preserve the original array response for clients on an older server.
export async function fetchCatalog<T = MenuItem>(
  view: 'register' | 'admin' | 'report' = 'register', outletId?: string,
  cached?: {imageRevision?: string; items: MenuItem[]},
): Promise<Catalog<T>> {
  const params = new URLSearchParams();
  if (view !== 'admin') params.set('view', view);
  params.set('include', 'categories');
  if (cached?.imageRevision) params.set('images', cached.imageRevision);
  if (outletId) params.set('outletId', outletId);
  const result = await apiFetch<Catalog<T> | T[]>('/api/v1/menu/items?' + params);
  if (!Array.isArray(result)) {
    if (result.reuseImages && cached) {
      const images = new Map(cached.items.map(i => [i.id, i.imageUrl]));
      for (const item of result.items) {
        const row = item as T & Pick<MenuItem, 'id' | 'imageUrl'>;
        if (!images.has(row.id)) return fetchCatalog<T>(view, outletId);
        row.imageUrl = images.get(row.id);
      }
    }
    return result;
  }
  const suffix = outletId ? '?outletId=' + encodeURIComponent(outletId) : '';
  return { items: result, categories: await apiFetch<Required<Category>[]>('/api/v1/menu/categories' + suffix) };
}

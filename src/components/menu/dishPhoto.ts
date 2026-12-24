import { apiFetch } from '../../api/client';

const localPhotos = new Map([
  'panipuri', 'panipoori', 'golgappa', 'golgappe', 'puchka', 'phuchka', 'પાણીપુરી', 'पानीपुरी',
].map(name => [name, '/menu-photos/pani-puri.webp']));

export async function dishPhoto(name: string, regenerateSeed = 0) {
  const itemName = name.trim();
  if (Array.from(itemName).length < 2) throw new Error('Enter the full dish name.');
  const local = localPhotos.get(itemName.toLowerCase().replace(/[\s-]/g, ''));
  if (local && !regenerateSeed) return local;

  const result = await apiFetch<{ imageUrl: string; provider: string }>('/api/v1/menu/ai/generate-image', {
    method: 'POST',
    body: JSON.stringify({ itemName, ...(regenerateSeed ? { regenerateSeed } : {}) }),
  });
  if (!['gemini-image', 'pollinations', 'wikimedia-matched'].includes(result.provider) || !/^data:image\/(jpeg|png|webp);base64,/i.test(result.imageUrl)) {
    throw new Error('No matching photo found. Check the dish name or upload a photo.');
  }
  return result.imageUrl;
}

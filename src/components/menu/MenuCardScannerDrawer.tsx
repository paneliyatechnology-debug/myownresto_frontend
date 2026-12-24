import { dishPhoto } from './dishPhoto';
import {
  Warning as AlertTriangle,
  Check,
  Image as ImageIcon,
  ArrowsClockwise as RefreshCw,
  Sparkle as Sparkles,
  Trash as Trash2,
  UploadSimple as Upload,
  X,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';

export interface AiDraftMenuItem {
  localId: string;
  selected: boolean;
  name: string;
  categoryName: string;
  priceRupees: string;
  priceUnclear: boolean;
  confidence: 'high' | 'medium' | 'low';
  isDuplicate: boolean;
  dietaryType: 'veg' | 'non_veg' | 'egg';
  gstRate: number;
  description: string;
  variants: Array<{ name: string; priceRupees: number }>;
  addons: Array<{ groupName: string; name: string; priceRupees: number }>;
  imageUrl: string;
  imageStatus: 'pending' | 'generating' | 'generated' | 'failed';
}

interface MenuCardScannerDrawerProps {
  open: boolean;
  maxFileSizeMb?: number;
  onClose: () => void;
  onImported: (summary: {
    createdItems: number;
    createdCategories: number;
    skippedDuplicates: number;
  }) => Promise<void> | void;
}

function compressCustomImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const size = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - size) / 2);
        const sy = Math.floor((img.height - size) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, sx, sy, size, size, 0, 0, 480, 480);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function MenuCardScannerDrawer({
  open,
  maxFileSizeMb = 5,
  onClose,
  onImported,
}: MenuCardScannerDrawerProps) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [bulkImages, setBulkImages] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<AiDraftMenuItem[]>([]);
  const [hasLowConfidence, setHasLowConfidence] = useState(false);
  const [hasDuplicates, setHasDuplicates] = useState(false);

  useEffect(() => {
    if (open) {
      setFile(null);
      setPreviewUrl('');
      setJobId(null);
      setBulkImages(true);
      setParsing(false);
      setSaving(false);
      setError(null);
      setDrafts([]);
      setHasLowConfidence(false);
      setHasDuplicates(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSelectFile = (chosen: File) => {
    setError(null);
    const maxBytes = maxFileSizeMb * 1024 * 1024;
    if (chosen.size > maxBytes) {
      setError(`File size exceeds ${maxFileSizeMb} MB limit. Please upload a smaller image or PDF.`);
      return;
    }
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(chosen.type)) {
      setError('Unsupported file format. Please upload JPG, JPEG, PNG, or PDF.');
      return;
    }
    setFile(chosen);
    setDrafts([]);
    setJobId(null);
    if (chosen.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setPreviewUrl(String(reader.result || ''));
      reader.readAsDataURL(chosen);
    } else {
      setPreviewUrl('');
    }
  };

  const generateItemImage = async (localId: string, itemName: string, seedOffset = 0) => {
    setDrafts((prev) =>
      prev.map((d) => (d.localId === localId ? { ...d, imageStatus: 'generating' } : d)),
    );
    try {
      const imageUrl = await dishPhoto(itemName, seedOffset);
      setDrafts(prev => prev.map(d => d.localId !== localId ? d :
        d.name.trim() === itemName.trim() ? { ...d, imageUrl, imageStatus: 'generated' } :
          { ...d, imageStatus: 'pending' }));
    } catch {
      setDrafts((prev) =>
        prev.map((d) => (d.localId === localId ? { ...d, imageStatus: 'failed' } : d)),
      );
    }
  };

  const runBatchImageGeneration = async (itemsToGen: AiDraftMenuItem[]) => {
    const concurrency = 4;
    for (let i = 0; i < itemsToGen.length; i += concurrency) {
      const batch = itemsToGen.slice(i, i + concurrency);
      await Promise.all(batch.map((d) => generateItemImage(d.localId, d.name)));
    }
  };

  const handleScanItems = async () => {
    if (!file) {
      setError('Please upload a menu card image or PDF first.');
      return;
    }
    setParsing(true);
    setError(null);
    setDrafts([]);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{
        jobId: string;
        hasLowConfidence: boolean;
        hasDuplicates: boolean;
        items: Array<{
          name: string;
          categoryName: string;
          priceRupees: number;
          priceUnclear?: boolean;
          confidence?: 'high' | 'medium' | 'low';
          isDuplicate?: boolean;
          dietaryType: 'veg' | 'non_veg' | 'egg';
          gstRate: number;
          description?: string;
          variants?: Array<{ name: string; priceRupees: number }>;
          addons?: Array<{ groupName: string; name: string; priceRupees: number }>;
        }>;
      }>('/api/v1/menu/ai/parse-menu-card', { method: 'POST', body: form });

      setJobId(res.jobId);
      setHasLowConfidence(Boolean(res.hasLowConfidence));
      setHasDuplicates(Boolean(res.hasDuplicates));

      const initialDrafts: AiDraftMenuItem[] = (res.items || []).map((it) => ({
        localId: crypto.randomUUID(),
        selected: !it.isDuplicate,
        name: it.name,
        categoryName: it.categoryName || 'Non-categorized',
        priceRupees: String(it.priceRupees ?? 0),
        priceUnclear: Boolean(it.priceUnclear),
        confidence: it.confidence || 'high',
        isDuplicate: Boolean(it.isDuplicate),
        dietaryType: it.dietaryType || 'veg',
        gstRate: it.gstRate ?? 5,
        description: it.description || '',
        variants: it.variants || [],
        addons: it.addons || [],
        imageUrl: '',
        imageStatus: 'pending',
      }));

      setDrafts(initialDrafts);
      setParsing(false);

      if (bulkImages && initialDrafts.length > 0) {
        await runBatchImageGeneration(initialDrafts);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to scan menu card. Please try again.');
      setParsing(false);
    }
  };

  const handleAddItemsToMenu = async () => {
    const selected = drafts.filter((d) => d.selected && d.name.trim());
    if (selected.length === 0) {
      setError('Select at least one valid item to import.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{
        createdCategories: number;
        createdItems: number;
        skippedDuplicates?: number;
      }>('/api/v1/menu/ai/bulk-save', {
        method: 'POST',
        body: JSON.stringify({
          ...(jobId ? { jobId } : {}),
          items: selected.map((d) => ({
            name: d.name.trim(),
            categoryName: d.categoryName.trim() || 'Non-categorized',
            priceRupees: Math.max(0, Number(d.priceRupees) || 0),
            dietaryType: d.dietaryType,
            gstRate: d.gstRate,
            description: d.description.trim(),
            imageUrl: d.imageUrl || null,
            variants: d.variants,
            addons: d.addons,
          })),
        }),
      });
      await onImported({
        createdItems: res.createdItems,
        createdCategories: res.createdCategories,
        skippedDuplicates: res.skippedDuplicates || 0,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import menu items');
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = drafts.filter((d) => d.selected && d.name.trim()).length;
  const generatedCount = drafts.filter((d) => d.imageStatus === 'generated').length;
  const generatingCount = drafts.filter((d) => d.imageStatus === 'generating').length;

  const groupedByCategory = Array.from(
    drafts.reduce((map, item) => {
      const cat = item.categoryName || 'Non-categorized';
      const arr = map.get(cat) ?? [];
      arr.push(item);
      map.set(cat, arr);
      return map;
    }, new Map<string, AiDraftMenuItem[]>()),
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[#111827]/40 backdrop-blur-[1px]"
        onClick={() => !saving && !parsing && onClose()}
      />

      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 flex h-full w-full flex-col border-l border-[#E5E7EB] bg-white shadow-2xl transition-all ${
          drafts.length > 0 ? 'max-w-3xl' : 'max-w-xl'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#111827]">Upload Menu Card</h2>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              Upload a menu photo or PDF to extract dishes, prices, and food images.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !saving && !parsing && onClose()}
            className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-[#F3F4F6] px-3.5 py-2.5 text-xs font-medium text-[#111827]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#111827]" />
              <span>{error}</span>
            </div>
          )}

          {parsing ? (
            <div className="space-y-4">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt="Uploaded menu card"
                  className="h-36 w-36 rounded-xl border border-[#E5E7EB] object-cover"
                />
              )}
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <RefreshCw className="mb-3 h-8 w-8 animate-spin text-[#1D63ED]" />
                <div className="text-sm font-semibold text-[#111827]">
                  Scanning your menu card with AI Vision...
                </div>
                <div className="mt-1 text-xs text-[#6B7280]">
                  Extracting all categories, item names, and rates.
                </div>
              </div>
            </div>
          ) : drafts.length === 0 ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleSelectFile(dropped);
                }}
                className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FA] py-12 text-center"
              >
                <ImageIcon className="mb-2.5 h-8 w-8 text-[#6B7280]" />
                <div className="text-xs font-semibold text-[#111827]">
                  Upload / drag &amp; drop an image or PDF of your menu card
                </div>
                <div className="mt-1 text-[11px] text-[#6B7280]">
                  JPG, JPEG, PNG or PDF • Max {maxFileSizeMb} MB
                </div>
                <label className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8]">
                  <Upload className="h-3.5 w-3.5" /> Upload File
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                    hidden
                    onChange={(e) => {
                      const chosen = e.target.files?.[0];
                      e.target.value = '';
                      if (chosen) handleSelectFile(chosen);
                    }}
                  />
                </label>
              </div>

              {file && (
                <div className="flex items-start gap-4 rounded-xl border border-[#E5E7EB] bg-white p-3.5">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Menu card preview"
                      className="h-28 w-28 shrink-0 rounded-lg border border-[#E5E7EB] object-cover"
                    />
                  ) : (
                    <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] text-xs font-semibold text-[#6B7280]">
                      PDF
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[#111827]">{file.name}</div>
                    <div className="mt-0.5 text-[11px] text-[#6B7280]">
                      {(file.size / 1024).toFixed(0)} KB • Ready to scan
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6]">
                        <Upload className="h-3 w-3" /> Replace
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                          hidden
                          onChange={(e) => {
                            const chosen = e.target.files?.[0];
                            e.target.value = '';
                            if (chosen) handleSelectFile(chosen);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setFile(null);
                          setPreviewUrl('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
                      >
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Bulk AI Image Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C7D9FD] bg-[#EEF4FF] px-4 py-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#111827]">
                  <input
                    type="checkbox"
                    checked={bulkImages}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setBulkImages(checked);
                      if (checked) {
                        const pending = drafts.filter(
                          (d) => !d.imageUrl && d.imageStatus !== 'generating',
                        );
                        if (pending.length > 0) void runBatchImageGeneration(pending);
                      }
                    }}
                    className="h-4 w-4 rounded border-[#C7D9FD] text-[#1D63ED]"
                  />
                  <span>Auto-generate dish images</span>
                </label>

                <div className="flex items-center gap-3 text-xs text-[#6B7280]">
                  {generatingCount > 0 ? (
                    <span className="font-semibold text-[#1D63ED]">
                      Generating images ({generatedCount}/{drafts.length})...
                    </span>
                  ) : (
                    <span>
                      {generatedCount}/{drafts.length} images ready
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setDrafts((prev) =>
                        prev.map((d) => ({ ...d, selected: !prev.every((x) => x.selected) })),
                      )
                    }
                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
                  >
                    {drafts.every((d) => d.selected) ? 'Deselect All' : 'Select All'}
                  </button>
                </div>
              </div>

              {(hasLowConfidence || hasDuplicates) && (
                <div className="flex items-start gap-2 rounded-xl border border-[#D1D5DB] bg-[#F8F9FA] px-3.5 py-2.5 text-xs text-[#111827]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#111827]" />
                  <div>
                    {hasLowConfidence && (
                      <div>
                        Some items have low OCR confidence or unclear prices—please review highlighted rates.
                      </div>
                    )}
                    {hasDuplicates && (
                      <div>
                        Items already in your menu were deselected automatically to prevent duplicates.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Category-wise Grouped List (Name + Rate + Image) */}
              {groupedByCategory.map(([categoryName, catItems]) => {
                const allCatSelected = catItems.every((i) => i.selected);
                return (
                  <div
                    key={categoryName}
                    className="overflow-hidden rounded-xl border border-[#E5E7EB]"
                  >
                    <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#F8F9FA] px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={allCatSelected}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setDrafts((prev) =>
                              prev.map((x) =>
                                (x.categoryName || 'Non-categorized') === categoryName
                                  ? { ...x, selected: checked }
                                  : x,
                              ),
                            );
                          }}
                          className="h-4 w-4 rounded border-[#D1D5DB] text-[#1D63ED]"
                        />
                        <span className="text-xs font-semibold text-[#111827]">
                          {categoryName}
                        </span>
                        <span className="num text-[11px] font-medium text-[#6B7280]">
                          ({catItems.length})
                        </span>
                      </div>
                    </div>

                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#F3F4F6] bg-white text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        <tr>
                          <th className="w-9 px-3 py-2"></th>
                          <th className="w-24 px-2 py-2">Image</th>
                          <th className="px-2 py-2">Detected Item</th>
                          <th className="w-28 px-3 py-2">Rate (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {catItems.map((d) => (
                          <tr
                            key={d.localId}
                            className={d.selected ? 'bg-white' : 'bg-[#F8F9FA] opacity-60'}
                          >
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                checked={d.selected}
                                onChange={(e) =>
                                  setDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === d.localId
                                        ? { ...x, selected: e.target.checked }
                                        : x,
                                    ),
                                  )
                                }
                                className="h-4 w-4 rounded border-[#D1D5DB] text-[#1D63ED]"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <div className="flex items-center gap-1.5">
                                {d.imageStatus === 'generating' ? (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8F9FA]">
                                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#1D63ED]" />
                                  </div>
                                ) : d.imageUrl ? (
                                  <img
                                    src={d.imageUrl}
                                    alt={d.name}
                                    className="h-10 w-10 shrink-0 rounded-lg border border-[#E5E7EB] object-cover"
                                  />
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] text-[#9CA3AF]">
                                    <ImageIcon className="h-3.5 w-3.5" />
                                  </div>
                                )}
                                <button
                                  type="button"
                                  disabled={d.imageStatus === 'generating'}
                                  onClick={() =>
                                    void generateItemImage(
                                      d.localId,
                                      d.name,
                                      Math.floor(Math.random() * 1000) + 1,
                                    )
                                  }
                                  title="Regenerate AI image"
                                  className="rounded border border-[#E5E7EB] bg-white p-1 text-[#6B7280] hover:bg-[#EEF4FF] hover:text-[#1D63ED] disabled:opacity-40"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                </button>
                                <label
                                  title="Upload custom image"
                                  className="cursor-pointer rounded border border-[#E5E7EB] bg-white p-1 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                                >
                                  <Upload className="h-3 w-3" />
                                  <input
                                    type="file"
                                    accept="image/*"
                                    hidden
                                    onChange={async (e) => {
                                      const imgFile = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!imgFile) return;
                                      try {
                                        const url = await compressCustomImage(imgFile);
                                        setDrafts((prev) =>
                                          prev.map((x) =>
                                            x.localId === d.localId
                                              ? { ...x, imageUrl: url, imageStatus: 'generated' }
                                              : x,
                                          ),
                                        );
                                      } catch {
                                        // ignore
                                      }
                                    }}
                                  />
                                </label>
                              </div>
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={d.name}
                                onChange={(e) =>
                                  setDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === d.localId ? { ...x, name: e.target.value } : x,
                                    ),
                                  )
                                }
                                className="w-full rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#111827] focus:border-[#1D63ED] focus:outline-none"
                              />
                              {(d.isDuplicate || d.priceUnclear) && (
                                <div className="mt-1 flex gap-1.5 text-[10px]">
                                  {d.priceUnclear && (
                                    <span className="rounded border border-[#D1D5DB] bg-[#F3F4F6] px-1.5 py-0.5 font-medium text-[#111827]">
                                      Review rate
                                    </span>
                                  )}
                                  {d.isDuplicate && (
                                    <span className="rounded bg-[#EEF4FF] px-1.5 py-0.5 font-semibold text-[#1D63ED]">
                                      Already in menu
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                value={d.priceRupees}
                                onChange={(e) =>
                                  setDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === d.localId
                                        ? {
                                            ...x,
                                            priceRupees: e.target.value,
                                            priceUnclear: false,
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                className={`num w-full rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-[#111827] focus:border-[#1D63ED] focus:outline-none ${
                                  d.priceUnclear ? 'border-[#111827] bg-[#F8F9FA]' : 'border-[#E5E7EB]'
                                }`}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E5E7EB] bg-[#F8F9FA] px-6 py-3.5">
          <div className="text-xs text-[#6B7280]">
            {drafts.length > 0
              ? `${selectedCount} of ${drafts.length} item(s) selected`
              : file
              ? 'Click Scan Items to detect all items & rates'
              : 'Upload a menu card image or PDF'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || parsing}
              onClick={onClose}
              className="app-secondary"
            >
              Cancel
            </button>
            {drafts.length === 0 ? (
              <button
                type="button"
                disabled={!file || parsing}
                onClick={() => void handleScanItems()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {parsing ? 'Scanning...' : 'Scan Items'}
              </button>
            ) : (
              <button
                type="button"
                disabled={parsing || saving || selectedCount === 0}
                onClick={() => void handleAddItemsToMenu()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {saving ? 'Saving All Items...' : `Add ${selectedCount} Items to Menu`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

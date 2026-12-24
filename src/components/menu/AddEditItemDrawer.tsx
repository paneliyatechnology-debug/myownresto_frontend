import { useBusiness } from '../../modules/multiOutlet/services/businessView';
import {
  Warning as AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle as CheckCircle2,
  Clock,
  Crop,
  Image as ImageIcon,
  Pause,
  ArrowsClockwise as RefreshCw,
  SkipForward,
  Sparkle as Sparkles,
  Star,
  Trash as Trash2,
  UploadSimple as Upload,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useRef, useState } from 'react';
import { dishPhoto } from './dishPhoto';

export interface DrawerCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface ItemFormState {
  categoryId: string;
  subcategory: string;
  name: string;
  description: string;
  dietaryType: 'veg' | 'non_veg' | 'egg';
  priceRupees: string;
  discountedPriceRupees: string;
  gstRate: string;
  gstMode: 'inclusive' | 'exclusive';
  hsnCode: string;
  barcode: string;
  imageUrl: string;
  kitchenStation: string;
  prepTimeMins: string;
  isAvailable: boolean;
  isRecommended: boolean;
  dineInAvailable: boolean;
  takeawayAvailable: boolean;
  onlineAvailable: boolean;
}

export interface SequentialImportUiProps {
  active: boolean;
  currentIndex: number;
  totalCount: number;
  completedCount: number;
  skippedCount: number;
  failedCount: number;
  generatedImagesCount: number;
  currentCategoryName: string;
  nextItemName?: string;
  queueItems?: Array<{ name: string; categoryName: string; priceRupees: number; status: string }>;
  priceUnclear?: boolean;
  isDuplicate?: boolean;
  generatingImage: boolean;
  imageFailed?: boolean;
  menuCardPreviewUrl?: string;
  isCompletedScreen: boolean;
  onPrevious: () => void;
  onSkip: () => void;
  onPause: () => void;
  onRegenerateImage: () => void;
  onFinishViewAll: () => void;
}

interface AddEditItemDrawerProps {
  open: boolean;
  mode: 'add' | 'edit';
  categories: DrawerCategory[];
  imageLibrary: Array<{ id: string; name: string; imageUrl: string }>;
  form: ItemFormState;
  setForm: React.Dispatch<React.SetStateAction<ItemFormState>>;
  busy: boolean;
  sequential?: SequentialImportUiProps;
  onScanAsMenuCard?: (file: File) => Promise<void> | void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

function compressImageFile(file: File, squareCrop = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        if (squareCrop) {
          const size = Math.min(img.width, img.height);
          const sx = Math.floor((img.width - size) / 2);
          const sy = Math.floor((img.height - size) / 2);
          canvas.width = 480;
          canvas.height = 480;
          ctx.drawImage(img, sx, sy, size, size, 0, 0, 480, 480);
        } else {
          const maxSide = 560;
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function cropExistingDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('Could not crop this image'));
    img.onload = () => {
      const size = Math.min(img.width, img.height);
      const sx = Math.floor((img.width - size) / 2);
      const sy = Math.floor((img.height - size) / 2);
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, sx, sy, size, size, 0, 0, 480, 480);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    img.src = dataUrl;
  });
}

export function AddEditItemDrawer({
  open,
  mode,
  categories,
  imageLibrary,
  form,
  setForm,
  busy,
  sequential,
  onScanAsMenuCard,
  onClose,
  onSubmit,
}: AddEditItemDrawerProps) {
  const biz = useBusiness();
  const [step, setStep] = useState<'image' | 'details'>(
    biz.retail || mode === 'edit' || sequential?.active ? 'details' : 'image',
  );
  const [uploading, setUploading] = useState(false);
  const [scanningCard, setScanningCard] = useState(false);
  const [uploadedRawFile, setUploadedRawFile] = useState<File | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [photoQuery, setPhotoQuery] = useState<string>();
  const dishName = photoQuery ?? form.name;
  const imageRequest = useRef(0);
  const [showRefCard, setShowRefCard] = useState(false);
  const [showQueue, setShowQueue] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(biz.retail || mode === 'edit' || sequential?.active ? 'details' : 'image');
      setLocalErr(null);
      setUploadedRawFile(null);
      setScanningCard(false);
      setGeneratingAi(false);
      setPhotoQuery(undefined);
    }
    return () => { imageRequest.current++; };
  }, [open, mode, sequential?.active]);

  if (!open) return null;

  const selectedCategoryName =
    categories.find((c) => c.id === form.categoryId)?.name || 'Uncategorized';
  const sellingPriceNum = Number(form.priceRupees) || 0;
  const discountedPriceNum = Number(form.discountedPriceRupees) || 0;
  const hasDiscount =
    form.discountedPriceRupees.trim() !== '' &&
    discountedPriceNum > 0 &&
    discountedPriceNum < sellingPriceNum;

  const handleFileUpload = async (file: File) => {
    setLocalErr(null);
    setUploadedRawFile(file);
    if (file.type === 'application/pdf' && onScanAsMenuCard) {
      setScanningCard(true);
      try {
        await onScanAsMenuCard(file);
      } catch (err) {
        setLocalErr(err instanceof Error ? err.message : 'Failed to scan menu card');
      } finally {
        setScanningCard(false);
      }
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await compressImageFile(file);
      setForm((f) => ({ ...f, imageUrl: dataUrl }));
    } catch (err) {
      setLocalErr(err instanceof Error ? err.message : 'Failed to upload image');
    } finally {
      setUploading(false);
    }
  };

  const handleScanUploadedFileAsMenu = async () => {
    if (!uploadedRawFile || !onScanAsMenuCard) return;
    setLocalErr(null);
    setScanningCard(true);
    try {
      await onScanAsMenuCard(uploadedRawFile);
    } catch (err) {
      setLocalErr(err instanceof Error ? err.message : 'Failed to scan menu card');
    } finally {
      setScanningCard(false);
    }
  };

  const handleGenerateAi = async (regenerate = false) => {
    const targetName = dishName.trim();
    if (!targetName) {
      setLocalErr('Enter a dish name to generate an image with AI.');
      return;
    }
    setLocalErr(null);
    const request = ++imageRequest.current;
    setGeneratingAi(true);
    try {
      const seed = regenerate ? Math.floor(Math.random() * 100000) + 1 : 0;
      const imageUrl = await dishPhoto(targetName, seed);
      if (request !== imageRequest.current) return;
      setForm(f => f.name === form.name && f.imageUrl === form.imageUrl ? { ...f, imageUrl } : f);
    } catch (err) {
      if (request === imageRequest.current) setLocalErr(err instanceof Error ? err.message : 'Failed to generate image');
    } finally {
      if (request === imageRequest.current) setGeneratingAi(false);
    }
  };

  const handleCropImage = async () => {
    if (!form.imageUrl) return;
    setLocalErr(null);
    try {
      const cropped = await cropExistingDataUrl(form.imageUrl);
      setForm((f) => ({ ...f, imageUrl: cropped }));
    } catch (err) {
      setLocalErr(err instanceof Error ? err.message : 'Could not crop image');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Dark overlay keeping background menu dashboard visible */}
      <div
        className="fixed inset-0 bg-[#111827]/40 backdrop-blur-[1px] transition-opacity"
        onClick={() => !busy && onClose()}
      />

      {/* Right-side slide-over drawer */}
      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 flex h-full w-full flex-col border-l border-[#E5E7EB] bg-white shadow-2xl transition-all ${
          step === 'details' ? 'max-w-5xl' : 'max-w-xl'
        }`}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-[#111827]">
                {sequential?.active
                  ? sequential.isCompletedScreen
                    ? 'Menu Import Summary'
                    : (biz.retail ? 'Add product' : 'Add Menu Item')
                  : mode === 'edit'
                  ? (biz.retail ? 'Edit product' : 'Edit Menu Item')
                  : (biz.retail ? 'Add product' : 'Add Menu Item')}
              </h2>
              {sequential?.active && !sequential.isCompletedScreen && (
                <span className="num text-xs font-medium text-[#6B7280]">
                  ({sequential.currentIndex + 1} / {sequential.totalCount})
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              {sequential?.active && !sequential.isCompletedScreen
                ? `Menu Import Progress: ${sequential.completedCount} / ${sequential.totalCount} Items Completed`
                : step === 'image'
                ? 'Upload a photo or select one from your image library.'
                : 'Configure pricing, channels, and check the customer preview.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => !busy && (sequential?.active ? sequential.onPause() : onClose())}
            className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sequential Progress Strip */}
        {sequential?.active && !sequential.isCompletedScreen && (
          <div className="border-b border-[#E5E7EB] bg-[#F8F9FA] px-6 py-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-3 text-[#4B5563]">
                <span>
                  Remaining:{' '}
                  <strong className="num text-[#111827]">
                    {Math.max(
                      0,
                      sequential.totalCount -
                        sequential.completedCount -
                        sequential.skippedCount -
                        sequential.failedCount,
                    )}
                  </strong>
                </span>
                <span>
                  Completed:{' '}
                  <strong className="num text-[#1D63ED]">{sequential.completedCount}</strong>
                </span>
                <span>
                  Skipped: <strong className="num text-[#111827]">{sequential.skippedCount}</strong>
                </span>
                {sequential.failedCount > 0 && (
                  <span>
                    Failed: <strong className="num text-[#111827]">{sequential.failedCount}</strong>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                {sequential.queueItems && sequential.queueItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowQueue((v) => !v)}
                    className="font-semibold text-[#1D63ED] hover:underline"
                  >
                    {showQueue ? 'Hide Scanned Queue' : `View All ${sequential.totalCount} Scanned`}
                  </button>
                )}
                {sequential.menuCardPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => setShowRefCard((v) => !v)}
                    className="font-semibold text-[#1D63ED] hover:underline"
                  >
                    {showRefCard ? 'Hide Menu Card Reference' : 'View Scanned Menu Card'}
                  </button>
                )}
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
              <div
                className="h-full rounded-full bg-[#1D63ED] transition-all"
                style={{
                  width: `${Math.round(
                    ((sequential.completedCount + sequential.skippedCount) /
                      Math.max(1, sequential.totalCount)) *
                      100,
                  )}%`,
                }}
              />
            </div>
            {showQueue && sequential.queueItems && (
              <div className="mt-2.5 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[#E5E7EB] bg-white p-2">
                {sequential.queueItems.map((qi, qIdx) => (
                  <span
                    key={`${qi.name}-${qIdx}`}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium border ${
                      qIdx === sequential.currentIndex
                        ? 'border-[#1D63ED] bg-[#EEF4FF] text-[#1D63ED] font-semibold'
                        : qi.status === 'completed'
                        ? 'border-[#E5E7EB] bg-[#F8F9FA] text-[#6B7280] line-through'
                        : 'border-[#E5E7EB] bg-white text-[#111827]'
                    }`}
                  >
                    {qIdx + 1}. {qi.name} (₹{qi.priceRupees})
                  </span>
                ))}
              </div>
            )}
            {showRefCard && sequential.menuCardPreviewUrl && (
              <div className="mt-2.5 rounded-lg border border-[#E5E7EB] bg-white p-2">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Original Scanned Menu Card Reference
                </div>
                <img
                  src={sequential.menuCardPreviewUrl}
                  alt="Scanned menu card reference"
                  className="max-h-56 w-auto rounded border border-[#E5E7EB] object-contain"
                />
              </div>
            )}
          </div>
        )}

        {/* Drawer Body */}
        {sequential?.active && sequential.isCompletedScreen ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#EEF4FF] text-[#1D63ED]">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-[#111827]">
              Menu Import Completed Successfully!
            </h3>
            <p className="mt-1 text-xs text-[#6B7280]">
              All scanned dishes have been processed and saved directly to your restaurant menu.
            </p>

            <div className="mt-6 grid w-full max-w-lg grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Total Detected
                </div>
                <div className="num mt-1 text-xl font-bold text-[#111827]">
                  {sequential.totalCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#C7D9FD] bg-[#EEF4FF] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#1D63ED]">
                  Saved Items
                </div>
                <div className="num mt-1 text-xl font-bold text-[#1D63ED]">
                  {sequential.completedCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Generated Images
                </div>
                <div className="num mt-1 text-xl font-bold text-[#111827]">
                  {sequential.generatedImagesCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Skipped Items
                </div>
                <div className="num mt-1 text-xl font-bold text-[#111827]">
                  {sequential.skippedCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Failed Items
                </div>
                <div className="num mt-1 text-xl font-bold text-[#111827]">
                  {sequential.failedCount}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={sequential.onFinishViewAll}
              className="mt-7 inline-flex items-center gap-2 rounded-lg bg-[#1D63ED] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#1550C8]"
            >
              View All Menu Items
            </button>
          </div>
        ) : step === 'image' ? (
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {localErr && (
              <div className="rounded-lg border border-[#D1D5DB] bg-[#F3F4F6] px-3.5 py-2.5 text-xs font-medium text-[#111827]">
                {localErr}
              </div>
            )}

            {/* Drag & Drop / Upload Zone */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) void handleFileUpload(file);
              }}
              className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FA] p-5 text-center"
            >
              {uploading || generatingAi || scanningCard ? (
                <div className="flex flex-col items-center justify-center py-8">
                  <RefreshCw className="mb-2 h-6 w-6 animate-spin text-[#1D63ED]" />
                  <div className="text-xs font-semibold text-[#111827]">
                    {scanningCard
                      ? 'Scanning your menu card with AI Vision...'
                      : uploading
                      ? 'Uploading and optimizing image...'
                      : `Generating image for "${dishName}"...`}
                  </div>
                </div>
              ) : form.imageUrl ? (
                <div className="space-y-3">
                  <img
                    src={form.imageUrl}
                    alt="Selected item"
                    className="mx-auto h-48 w-full max-w-sm rounded-xl border border-[#E5E7EB] bg-white object-contain"
                  />
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6]">
                      <Upload className="h-3.5 w-3.5" /> Replace
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleFileUpload(file);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleCropImage()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6]"
                    >
                      <Crop className="h-3.5 w-3.5" /> Crop 1:1
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleGenerateAi(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3 py-1.5 text-xs font-semibold text-[#1D63ED] hover:bg-[#E0ECFF]"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Regenerate AI
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedRawFile(null);
                        setForm((f) => ({ ...f, imageUrl: '' }));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6]"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                  {!biz.retail && uploadedRawFile && onScanAsMenuCard && mode === 'add' && (
                    <div className="mt-3 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] p-3 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-[#111827]">
                          <span className="font-semibold">Uploaded a full Menu Card?</span>{' '}
                          <span className="text-[#4B5563]">
                            Scan all dishes &amp; prices automatically and enter them one-by-one.
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={scanningCard}
                          onClick={() => void handleScanUploadedFileAsMenu()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-50"
                        >
                          <Sparkles className="h-3.5 w-3.5" /> Scan Menu Card (AI)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-5">
                  <ImageIcon className="mx-auto mb-2.5 h-8 w-8 text-[#6B7280]" />
                  <div className="text-xs font-semibold text-[#111827]">
                    Drag &amp; drop an image here, or upload from device
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B7280]">
                    JPG, PNG, or WEBP • Automatically optimized for POS &amp; QR Menu
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8]">
                      <Upload className="h-3.5 w-3.5" /> Upload Image
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleFileUpload(file);
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {!biz.retail && <>
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="mb-2 text-xs font-semibold text-[#111827]">
                Dish name for photo
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={dishName}
                  aria-label="Dish name for photo"
                  disabled={generatingAi}
                  onChange={e => {
                    const name = e.target.value;
                    if (mode === 'edit') setPhotoQuery(name);
                    else setForm(f => ({ ...f, name }));
                  }}
                  placeholder="Enter dish name (e.g. Paneer Tikka, Bajra Rotlo)"
                  className="app-control flex-1"
                />
                <button
                  type="button"
                  disabled={generatingAi}
                  onClick={() => void handleGenerateAi()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3.5 py-2 text-xs font-semibold text-[#1D63ED] hover:bg-[#E0ECFF] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Generate with AI
                </button>
              </div>
            </div></>}

            {/* Image library */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111827]">
                  Restaurant Image Library
                </span>
                <span className="text-[11px] text-[#6B7280]">
                  {imageLibrary.length} existing image(s)
                </span>
              </div>
              {imageLibrary.length === 0 ? (
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] px-4 py-6 text-center text-xs text-[#6B7280]">
                  Images uploaded to your items will appear here for quick reuse.
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5">
                  {imageLibrary.map((lib) => {
                    const selected = form.imageUrl === lib.imageUrl;
                    return (
                      <button
                        key={lib.id}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, imageUrl: lib.imageUrl }))}
                        className={`group relative overflow-hidden rounded-lg border text-left transition ${
                          selected
                            ? 'border-[#1D63ED] ring-2 ring-[#1D63ED]/25'
                            : 'border-[#E5E7EB] hover:border-[#D1D5DB]'
                        }`}
                        title={lib.name}
                      >
                        <img
                          loading="lazy"
                          decoding="async"
                          src={lib.imageUrl}
                          alt={lib.name}
                          className="h-16 w-full object-cover"
                        />
                        {selected && (
                          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#1D63ED] text-white">
                            <Check className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <form
            id="menu-item-details-form"
            onSubmit={onSubmit}
            className="flex-1 overflow-y-auto p-6"
          >
            {localErr && (
              <div className="mb-4 rounded-lg border border-[#D1D5DB] bg-[#F3F4F6] px-3.5 py-2.5 text-xs font-medium text-[#111827]">
                {localErr}
              </div>
            )}

            {sequential?.active && (sequential.priceUnclear || sequential.isDuplicate) && (
              <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-[#F8F9FA] px-3.5 py-2.5 text-xs text-[#111827]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#111827]" />
                <div>
                  {sequential.priceUnclear && (
                    <span className="font-semibold">Price needs review — </span>
                  )}
                  {sequential.priceUnclear &&
                    'The printed price was unclear on the menu card. Please verify Selling Price. '}
                  {sequential.isDuplicate &&
                    'An item with this name already exists; saving will update it without creating a duplicate.'}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Item Details Form */}
              <div className="space-y-4 lg:col-span-7">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      {biz.retail ? 'Product name' : 'Food Item Name'} <span className="text-[#1D63ED]">*</span>
                    </label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder={biz.retail ? 'e.g. Cotton towel' : 'e.g. Paneer Butter Masala'}
                      required
                      className="app-control w-full"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Item Description
                    </label>
                    <textarea
                      rows={2}
                      value={form.description}
                      onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                      placeholder={biz.retail ? 'Size, material and other product details' : 'Rich tomato & cashew gravy with soft paneer cubes...'}
                      className="app-control w-full resize-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Category <span className="text-[#1D63ED]">*</span>
                    </label>
                    <select
                      value={form.categoryId}
                      onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                      required={!sequential?.active}
                      className="app-control w-full"
                    >
                      {!form.categoryId && sequential?.active && (
                        <option value="">
                          Auto-create "{sequential.currentCategoryName}"
                        </option>
                      )}
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Subcategory
                    </label>
                    <input
                      value={form.subcategory}
                      onChange={(e) => setForm((f) => ({ ...f, subcategory: e.target.value }))}
                      placeholder="e.g. Chef Special, Combos"
                      className="app-control w-full"
                    />
                  </div>

                  {!biz.retail && <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Food Type
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'veg', label: 'Veg' },
                          { id: 'non_veg', label: 'Non-Veg' },
                          { id: 'egg', label: 'Egg' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, dietaryType: opt.id }))}
                          className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                            form.dietaryType === opt.id
                              ? 'border-[#1D63ED] bg-[#EEF4FF] text-[#1D63ED]'
                              : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F8F9FA]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>}

                  {!biz.retail && <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Preparation Time (mins)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={form.prepTimeMins}
                      onChange={(e) => setForm((f) => ({ ...f, prepTimeMins: e.target.value }))}
                      className="num app-control w-full"
                    />
                  </div>}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Selling Price (₹) <span className="text-[#1D63ED]">*</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      value={form.priceRupees}
                      onChange={(e) => setForm((f) => ({ ...f, priceRupees: e.target.value }))}
                      className="num app-control w-full"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Discounted Price (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={form.discountedPriceRupees}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, discountedPriceRupees: e.target.value }))
                      }
                      placeholder="Optional offer price"
                      className="num app-control w-full"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      GST / Tax
                    </label>
                    <select
                      value={form.gstRate}
                      onChange={(e) => setForm((f) => ({ ...f, gstRate: e.target.value }))}
                      className="app-control w-full"
                    >
                      <option value="0">GST 0%</option>
                      <option value="5">GST 5%</option>
                      <option value="12">GST 12%</option>
                      <option value="18">GST 18%</option>
                      <option value="28">GST 28%</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      GST Mode
                    </label>
                    <select
                      value={form.gstMode}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          gstMode: e.target.value as 'inclusive' | 'exclusive',
                        }))
                      }
                      className="app-control w-full"
                    >
                      <option value="exclusive">Exclusive (+GST)</option>
                      <option value="inclusive">Inclusive (MRP)</option>
                    </select>
                  </div>

                  {!biz.retail && <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      Kitchen Station
                    </label>
                    <input
                      value={form.kitchenStation}
                      onChange={(e) => setForm((f) => ({ ...f, kitchenStation: e.target.value }))}
                      placeholder="main"
                      className="app-control w-full"
                    />
                  </div>}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#111827]">
                      HSN / Barcode
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        value={form.hsnCode}
                        onChange={(e) => setForm((f) => ({ ...f, hsnCode: e.target.value }))}
                        placeholder="HSN"
                        className="app-control w-full"
                      />
                      <input
                        value={form.barcode}
                        onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                        placeholder="Barcode"
                        className="app-control w-full"
                      />
                    </div>
                  </div>
                </div>

                {/* Item Image quick bar in Details step */}
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {sequential?.generatingImage || generatingAi ? (
                        <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white">
                          <RefreshCw className="h-4 w-4 animate-spin text-[#1D63ED]" />
                        </div>
                      ) : form.imageUrl ? (
                        <img
                          src={form.imageUrl}
                          alt="Item"
                          className="h-12 w-12 rounded-lg border border-[#E5E7EB] bg-white object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280]">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      )}
                      <div>
                        <div className="text-xs font-semibold text-[#111827]">Item Image</div>
                        <div className="text-[11px] text-[#6B7280]">
                          {sequential?.generatingImage || generatingAi
                            ? `Generating food image for ${form.name || 'item'}...`
                            : sequential?.imageFailed
                            ? 'Image generation failed — upload a photo or retry'
                            : form.imageUrl
                            ? 'Ready for POS & QR Menu'
                            : 'No image selected'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setStep('image')}
                        className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
                      >
                        Upload / Library
                      </button>
                      {sequential?.active && (
                        <button
                          type="button"
                          disabled={sequential.generatingImage}
                          onClick={sequential.onRegenerateImage}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-2.5 py-1.5 text-[11px] font-semibold text-[#1D63ED] hover:bg-[#E0ECFF] disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3" /> Regenerate
                        </button>
                      )}
                      {form.imageUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleCropImage()}
                            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
                          >
                            Crop 1:1
                          </button>
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, imageUrl: '' }))}
                            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
                          >
                            Remove
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Availability & Channel Toggles */}
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                  <div className="mb-3 text-xs font-semibold text-[#111827]">
                    Availability &amp; Channels
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {(
                      [
                        { key: 'isAvailable', label: 'Available in Stock' },
                        { key: 'isRecommended', label: 'Recommended / Bestseller' },
                        { key: 'dineInAvailable', label: 'Dine-In Availability' },
                        { key: 'takeawayAvailable', label: biz.retail ? 'Counter availability' : biz.type === 'cloud_kitchen' ? 'Pickup availability' : 'Takeaway Availability' },
                        { key: 'onlineAvailable', label: biz.retail ? 'Online store' : 'Online & QR Menu' },
                      ] as const
                    ).filter(t => biz.tables || t.key !== 'dineInAvailable').map((t) => {
                      const active = form[t.key];
                      return (
                        <button
                          key={t.key}
                          aria-pressed={active}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, [t.key]: !f[t.key] }))}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition ${
                            active
                              ? 'border-[#C7D9FD] bg-[#EEF4FF] text-[#111827]'
                              : 'border-[#E5E7EB] bg-[#F8F9FA] text-[#6B7280]'
                          }`}
                        >
                          <span>{t.label}</span>
                          <span
                            className={`h-4 w-7 rounded-full p-0.5 transition ${
                              active ? 'bg-[#1D63ED]' : 'bg-[#D1D5DB]'
                            }`}
                          >
                            <span
                              className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                                active ? 'translate-x-3' : 'translate-x-0'
                              }`}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right: Live Customer-Facing Menu Card Preview */}
              <div className="lg:col-span-5">
                <div className="sticky top-0 space-y-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                      Live Preview
                    </span>
                  </div>

                  {/* Customer-facing card */}
                  <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xs">
                    <div className="relative h-44 w-full bg-[#F3F4F6]">
                      {form.imageUrl ? (
                        <img
                          src={form.imageUrl}
                          alt={form.name || 'Item preview'}
                          className={`h-full w-full object-cover ${
                            form.isAvailable ? '' : 'opacity-50 grayscale'
                          }`}
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center text-[#9CA3AF]">
                          <ImageIcon className="mb-1 h-7 w-7" />
                          <span className="text-[11px]">No image</span>
                        </div>
                      )}
                      {form.isRecommended && (
                        <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-[#1D63ED] px-2 py-0.5 text-[10px] font-semibold text-white">
                          <Star className="h-2.5 w-2.5 fill-current" /> Bestseller
                        </span>
                      )}
                      {!form.isAvailable && (
                        <span className="absolute right-2.5 top-2.5 rounded-md bg-[#111827] px-2 py-0.5 text-[10px] font-semibold text-white">
                          Unavailable
                        </span>
                      )}
                    </div>

                    <div className="space-y-2 p-4">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B7280]">
                        <span>
                          {selectedCategoryName}
                          {form.subcategory ? ` · ${form.subcategory}` : ''}
                        </span>
                        {!biz.retail && <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {form.prepTimeMins || '15'} min
                        </span>}
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {!biz.retail && <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[#111827]">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                form.dietaryType === 'veg' ? 'bg-[#1D63ED]' : 'bg-[#111827]'
                              }`}
                            />
                          </span>}
                          <h4 className="text-sm font-semibold text-[#111827]">
                            {form.name.trim() || (biz.retail ? 'Product name' : 'Food Item Name')}
                          </h4>
                        </div>
                      </div>

                      <p className="line-clamp-2 text-xs text-[#6B7280]">
                        {form.description.trim() ||
                          'The description will appear here for customers.'}
                      </p>

                      <div className="flex items-center justify-between border-t border-[#F3F4F6] pt-3">
                        <div className="num flex items-baseline gap-2">
                          <span className="text-base font-bold text-[#111827]">
                            ₹{(hasDiscount ? discountedPriceNum : sellingPriceNum).toFixed(2)}
                          </span>
                          {hasDiscount && (
                            <span className="text-xs text-[#6B7280] line-through">
                              ₹{sellingPriceNum.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!form.isAvailable}
                          className="rounded-lg bg-[#1D63ED] px-3.5 py-1.5 text-xs font-semibold text-white disabled:bg-[#E5E7EB] disabled:text-[#6B7280]"
                        >
                          {form.isAvailable ? '+ Add' : 'Sold Out'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </form>
        )}

        {/* Drawer Footer */}
        {!sequential?.isCompletedScreen && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-[#F8F9FA] px-6 py-3.5">
            {sequential?.active ? (
              <>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || sequential.currentIndex <= 0}
                    onClick={sequential.onPrevious}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] disabled:opacity-40"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Previous Item
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={sequential.onSkip}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] disabled:opacity-40"
                  >
                    <SkipForward className="h-3.5 w-3.5" /> Skip Item
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={sequential.onPause}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  >
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </button>
                </div>
                <button
                  type="submit"
                  form="menu-item-details-form"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {busy
                    ? 'Saving...'
                    : sequential.currentIndex + 1 < sequential.totalCount
                    ? `Save & Open Next${sequential.nextItemName ? `: ${sequential.nextItemName}` : ''}`
                    : 'Save & Finish'}
                </button>
              </>
            ) : step === 'image' ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="app-secondary"
                >
                  Cancel
                </button>
                <div className="flex items-center gap-2">
                  {uploadedRawFile && onScanAsMenuCard && mode === 'add' && (
                    <button
                      type="button"
                      disabled={uploading || generatingAi || scanningCard}
                      onClick={() => void handleScanUploadedFileAsMenu()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-4 py-2 text-xs font-semibold text-[#1D63ED] hover:bg-[#E0ECFF] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Scan as Menu Card
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={uploading || generatingAi || scanningCard}
                    key="continue-to-details"
                    onClick={() => setStep('details')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-50"
                  >
                    Continue
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setStep('image')}
                  className="app-secondary"
                >
                  Back to Image
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={onClose} className="app-secondary">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    form="menu-item-details-form"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {busy ? 'Saving...' : mode === 'edit' ? 'Save Changes' : biz.retail ? 'Save product' : 'Save Item'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

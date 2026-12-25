import { RecipeReview } from '../components/menu/RecipeReview';
import { canAccessRoute } from '../routes/appRouter';
import { saveMenuCache } from '../services/offline/localMenuRepository';
import {usePlanFeature} from '../PlanFeatures';
import { PageMark } from '../components/ui/PageMark';
import { dishPhoto } from '../components/menu/dishPhoto';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import {
  CaretDown as ChevronDown,
  Copy,
  PencilSimple as Edit3,
  ArrowSquareOut as ExternalLink,
  Globe,
  DotsSixVertical as GripVertical,
  Image as ImageIcon,
  Translate as Languages,
  Plus,
  MagnifyingGlass as Search,
  Trash as Trash2,
  UploadSimple as Upload,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiAction, apiFetch, formatRupees, activeOutletId, getSessionUser } from '../api/client';
import { AddEditItemDrawer, type ItemFormState } from '../components/menu/AddEditItemDrawer';
import { MenuCardScannerDrawer } from '../components/menu/MenuCardScannerDrawer';
import { Pagination, usePagination } from '../components/Pagination';
import { confirmAction } from '../utils/sweetAlert';

interface Category {
  id: string;
  name: string;
  sortOrder: number;
}

interface MenuItem {
  id: string;
  categoryId: string;
  subcategory?: string | null;
  name: string;
  description?: string | null;
  dietaryType: 'veg' | 'non_veg' | 'egg';
  basePricePaise: number;
  discountedPricePaise?: number | null;
  gstRate: number;
  gstMode: 'inclusive' | 'exclusive';
  hsnCode?: string | null;
  barcode?: string | null;
  imageUrl?: string | null;
  kitchenStation: string;
  prepTimeMins?: number;
  isAvailable: boolean;
  isRecommended?: boolean;
  dineInAvailable?: boolean;
  takeawayAvailable?: boolean;
  onlineAvailable?: boolean;
  sortOrder?: number;
  translations: Record<string, { name: string; description?: string }>;
  variants: Array<{ id: string; name: string; pricePaise: number }>;
  happyHourRules: Array<{ id: string; label: string; promoPricePaise: number }>;
}

interface ScannedSequentialItem {
  name: string;
  categoryName: string;
  subcategory?: string;
  priceRupees: number;
  priceUnclear: boolean;
  confidence: 'high' | 'medium' | 'low';
  isDuplicate: boolean;
  dietaryType: 'veg' | 'non_veg' | 'egg';
  gstRate: number;
  description?: string;
  status: 'pending' | 'ready' | 'saving' | 'completed' | 'failed' | 'skipped';
  savedItemId?: string | null;
  imageUrl?: string | null;
  imageStatus?: 'pending' | 'generating' | 'generated' | 'failed';
  error?: string | null;
}

const DEFAULT_FORM: ItemFormState = {
  categoryId: '',
  subcategory: '',
  name: '',
  description: '',
  dietaryType: 'veg',
  priceRupees: '250',
  discountedPriceRupees: '',
  gstRate: '5',
  gstMode: 'exclusive',
  hsnCode: '996331',
  barcode: '',
  imageUrl: '',
  kitchenStation: 'main',
  prepTimeMins: '15',
  isAvailable: true,
  isRecommended: false,
  dineInAvailable: true,
  takeawayAvailable: true,
  onlineAvailable: true,
};

export function MenuAdminPage() {
  const canPublish=usePlanFeature('online_orders');
  const biz = useBusiness();
  const [categories, setCategories] = useState<Category[]>([]);
  const [review, setReview] = useState<MenuItem>();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters & Selection
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [foodTypeFilter, setFoodTypeFilter] = useState<'all' | 'veg' | 'non_veg' | 'egg'>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'unavailable'>('all');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [bulkTargetCatId, setBulkTargetCatId] = useState<string>('');

  // Category CRUD & Reorder
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [draggedCatId, setDraggedCatId] = useState<string | null>(null);

  // Item Drag & Drop Reorder
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);

  // Add / Edit Item Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'add' | 'edit'>('add');
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState>(DEFAULT_FORM);
  const [busy, setBusy] = useState(false);

  // Split Button Dropdown & Publish
  const [addDropdownOpen, setAddDropdownOpen] = useState(false);
  const addDropdownRef = useRef<HTMLDivElement | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);
  const [targetLang, setTargetLang] = useState('Hindi');

  // AI Menu Card Import Drawer & Sequential State Machine
  const [menuCardModalOpen, setMenuCardModalOpen] = useState(false);
  const [seqJob, setSeqJob] = useState<{
    jobId: string;
    items: ScannedSequentialItem[];
    menuCardPreviewUrl: string;
    currentIndex: number;
    isCompletedScreen: boolean;
  } | null>(null);
  const [seqGeneratingImg, setSeqGeneratingImg] = useState(false);
  const [seqModeActive, setSeqModeActive] = useState(false);

  const loadMenu = async () => {
    setLoading(true);
    try {
      setLoadError(null);
      const [cats, menuItems] = await Promise.all([
        apiFetch<Category[]>('/api/v1/menu/categories'),
        apiFetch<MenuItem[]>('/api/v1/menu/items'),
      ]);
      setCategories(cats);
      setItems(menuItems);
      const outlet = activeOutletId();
      if (outlet) await saveMenuCache(outlet, cats, menuItems).catch(() => undefined);
      if (cats.length > 0) {
        setItemForm((f) => (f.categoryId ? f : { ...f, categoryId: cats[0].id }));
        setBulkTargetCatId((prev) => prev || cats[0].id);
      }

      // Restore only an actively progressed sequential import job
      const activeJob = await apiFetch<{
        id: string;
        importedCount?: number;
        itemsJson: ScannedSequentialItem[];
      } | null>('/api/v1/menu/ai/import-jobs/active').catch(() => null);
      if (
        activeJob &&
        (activeJob.importedCount ?? 0) > 0 &&
        Array.isArray(activeJob.itemsJson) &&
        activeJob.itemsJson.length > 0
      ) {
        setSeqJob((prev) => {
          if (prev && prev.jobId === activeJob.id) return prev;
          const firstPendingIdx = activeJob.itemsJson.findIndex(
            (it) => it.status === 'pending' || it.status === 'ready',
          );
          if (firstPendingIdx === -1) return null;
          return {
            jobId: activeJob.id,
            items: activeJob.itemsJson,
            menuCardPreviewUrl: '',
            currentIndex: firstPendingIdx,
            isCompletedScreen: false,
          };
        });
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load menu');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMenu();
  }, []);

  useEffect(() => {
    if (!addDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (addDropdownRef.current && !addDropdownRef.current.contains(e.target as Node)) {
        setAddDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [addDropdownOpen]);

  const categoryNameById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const countByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      map.set(it.categoryId, (map.get(it.categoryId) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const imageLibrary = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; name: string; imageUrl: string }> = [];
    for (const it of items) {
      if (it.imageUrl && !seen.has(it.imageUrl)) {
        seen.add(it.imageUrl);
        list.push({ id: it.id, name: it.name, imageUrl: it.imageUrl });
      }
    }
    return list;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategoryId !== 'all' && it.categoryId !== selectedCategoryId) return false;
      if (foodTypeFilter !== 'all' && it.dietaryType !== foodTypeFilter) return false;
      if (availabilityFilter === 'available' && !it.isAvailable) return false;
      if (availabilityFilter === 'unavailable' && it.isAvailable) return false;
      if (q) {
        const hay = `${it.name} ${it.description || ''} ${it.subcategory || ''} ${
          categoryNameById.get(it.categoryId) || ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCategoryId, foodTypeFilter, availabilityFilter, search, categoryNameById]);

  const menuPages = usePagination(
    filteredItems,
    JSON.stringify([selectedCategoryId, foodTypeFilter, availabilityFilter, search]),
  );

  const openAddDrawer = () => {
    setAddDropdownOpen(false);
    setSeqModeActive(false);
    setDrawerMode('add');
    setEditingItem(null);
    setItemForm({
      ...DEFAULT_FORM,
      categoryId:
        selectedCategoryId !== 'all' ? selectedCategoryId : categories[0]?.id || '',
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (item: MenuItem) => {
    setSeqModeActive(false);
    setDrawerMode('edit');
    setEditingItem(item);
    setItemForm({
      categoryId: item.categoryId,
      subcategory: item.subcategory || '',
      name: item.name,
      description: item.description || '',
      dietaryType: item.dietaryType,
      priceRupees: String(item.basePricePaise / 100),
      discountedPriceRupees:
        item.discountedPricePaise !== null && item.discountedPricePaise !== undefined
          ? String(item.discountedPricePaise / 100)
          : '',
      gstRate: String(item.gstRate),
      gstMode: item.gstMode,
      hsnCode: item.hsnCode || '',
      barcode: item.barcode || '',
      imageUrl: item.imageUrl || '',
      kitchenStation: item.kitchenStation || 'main',
      prepTimeMins: String(item.prepTimeMins ?? 15),
      isAvailable: item.isAvailable,
      isRecommended: Boolean(item.isRecommended),
      dineInAvailable: item.dineInAvailable !== false,
      takeawayAvailable: item.takeawayAvailable !== false,
      onlineAvailable: item.onlineAvailable !== false,
    });
    setDrawerOpen(true);
  };

  const generateSeqImage = async (
    targetIndex: number,
    dishName: string,
    regenerateSeed = 0,
  ) => {
    const clean = dishName.trim();
    if (!clean) return;
    setSeqGeneratingImg(true);
    setSeqJob((prev) => {
      if (!prev) return prev;
      const next = [...prev.items];
      if (next[targetIndex]) {
        next[targetIndex] = { ...next[targetIndex], imageStatus: 'generating' };
      }
      return { ...prev, items: next };
    });
    try {
      const finalUrl = await dishPhoto(clean, regenerateSeed);
      setSeqJob((prev) => {
        if (!prev) return prev;
        const next = [...prev.items];
        if (next[targetIndex]) {
          next[targetIndex] = {
            ...next[targetIndex],
            imageUrl: finalUrl,
            imageStatus: 'generated',
          };
        }
        return { ...prev, items: next };
      });
      setItemForm(f => f.name.trim() === clean ? { ...f, imageUrl: finalUrl } : f);
    } catch {
      setSeqJob((prev) => {
        if (!prev) return prev;
        const next = [...prev.items];
        if (next[targetIndex]) {
          next[targetIndex] = { ...next[targetIndex], imageStatus: 'failed' };
        }
        return { ...prev, items: next };
      });
    } finally {
      setSeqGeneratingImg(false);
    }
  };

  const openSequentialAt = (
    idx: number,
    jobItems: ScannedSequentialItem[],
    catsList: Category[] = categories,
  ) => {
    const target = jobItems[idx];
    if (!target) return;
    const matchedCat = catsList.find(
      (c) => c.name.trim().toLowerCase() === (target.categoryName || '').trim().toLowerCase(),
    );
    setDrawerMode(target.savedItemId ? 'edit' : 'add');
    setSeqModeActive(true);
    setEditingItem(null);
    setItemForm({
      ...DEFAULT_FORM,
      categoryId: matchedCat?.id || '',
      subcategory: target.subcategory || '',
      name: target.name,
      description: target.description || '',
      dietaryType: target.dietaryType || 'veg',
      priceRupees: String(target.priceRupees ?? 0),
      gstRate: String(target.gstRate ?? 5),
      imageUrl: target.imageUrl || '',
    });
    setDrawerOpen(true);

    if (!target.imageUrl && target.imageStatus !== 'generating') {
      void generateSeqImage(idx, target.name);
    }
  };

  const handleScanMenuCardFromAddDrawer = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch<{
      jobId: string;
      items: ScannedSequentialItem[];
    }>('/api/v1/menu/ai/parse-menu-card', { method: 'POST', body: form });

    const scanned = (res.items || []).map((it) => ({
      ...it,
      status: 'pending' as const,
      savedItemId: null,
      imageUrl: null,
      imageStatus: 'pending' as const,
    }));
    if (scanned.length === 0) {
      throw new Error('No menu items were detected on the uploaded image.');
    }
    let refUrl = '';
    if (file.type.startsWith('image/')) {
      refUrl = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => resolve('');
        r.readAsDataURL(file);
      });
    }
    handleScanComplete({
      jobId: res.jobId,
      items: scanned,
      menuCardPreviewUrl: refUrl,
    });
  };

  const handleScanComplete = (payload: {
    jobId: string;
    items: ScannedSequentialItem[];
    menuCardPreviewUrl: string;
  }) => {
    const newJob = {
      jobId: payload.jobId,
      items: payload.items,
      menuCardPreviewUrl: payload.menuCardPreviewUrl,
      currentIndex: 0,
      isCompletedScreen: false,
    };
    setSeqJob(newJob);
    openSequentialAt(0, payload.items);
  };

  const handleSeqPrevious = () => {
    if (!seqJob || seqJob.currentIndex <= 0) return;
    const prevIdx = seqJob.currentIndex - 1;
    setSeqJob((prev) => (prev ? { ...prev, currentIndex: prevIdx, isCompletedScreen: false } : prev));
    openSequentialAt(prevIdx, seqJob.items);
  };

  const handleSeqSkip = async () => {
    if (!seqJob) return;
    const idx = seqJob.currentIndex;
    try {
      await apiAction(`/api/v1/menu/ai/import-jobs/${seqJob.jobId}/items/${idx}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'skipped' }),
      });
    } catch {
      // continue locally even if network hiccups
    }
    const updated = seqJob.items.map((it, i) =>
      i === idx ? { ...it, status: 'skipped' as const } : it,
    );
    const nextIdx = idx + 1;
    if (nextIdx < updated.length) {
      setSeqJob({ ...seqJob, items: updated, currentIndex: nextIdx });
      openSequentialAt(nextIdx, updated);
    } else {
      setSeqJob({ ...seqJob, items: updated, isCompletedScreen: true });
    }
  };

  const handleDismissSeqJob = async () => {
    const jobId = seqJob?.jobId;
    setSeqJob(null);
    setSeqModeActive(false);
    if (!jobId) return;
    await apiAction(`/api/v1/menu/ai/import-jobs/${jobId}/dismiss`, { method: 'POST' }).catch(
      () => undefined,
    );
  };

  const handleSaveDrawerItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const basePayload = {
        categoryId: itemForm.categoryId || undefined,
        subcategory: itemForm.subcategory.trim() || null,
        name: itemForm.name.trim(),
        description: itemForm.description.trim() || undefined,
        dietaryType: itemForm.dietaryType,
        basePricePaise: Math.round(Number(itemForm.priceRupees) * 100),
        discountedPricePaise:
          itemForm.discountedPriceRupees.trim() !== ''
            ? Math.round(Number(itemForm.discountedPriceRupees) * 100)
            : null,
        gstRate: Number(itemForm.gstRate),
        gstMode: itemForm.gstMode,
        hsnCode: itemForm.hsnCode.trim() || undefined,
        barcode: itemForm.barcode.trim() || undefined,
        imageUrl: itemForm.imageUrl.trim() || undefined,
        kitchenStation: itemForm.kitchenStation.trim() || 'main',
        prepTimeMins: Math.max(1, Number(itemForm.prepTimeMins) || 15),
        isAvailable: itemForm.isAvailable,
        isRecommended: itemForm.isRecommended,
        dineInAvailable: itemForm.dineInAvailable,
        takeawayAvailable: itemForm.takeawayAvailable,
        onlineAvailable: itemForm.onlineAvailable,
      };

      if (seqModeActive && seqJob && !seqJob.isCompletedScreen) {
        const idx = seqJob.currentIndex;
        const current = seqJob.items[idx];
        const res = await apiFetch<{
          item: MenuItem;
          jobStatus: string;
          completedCount: number;
        }>(`/api/v1/menu/ai/import-jobs/${seqJob.jobId}/items/${idx}/save`, {
          method: 'POST',
          body: JSON.stringify({
            ...basePayload,
            categoryName: current?.categoryName || 'Non-categorized',
          }),
        });

        const updatedItems = seqJob.items.map((it, i) =>
          i === idx
            ? {
                ...it,
                name: res.item.name,
                priceRupees: res.item.basePricePaise / 100,
                imageUrl: res.item.imageUrl || itemForm.imageUrl || null,
                status: 'completed' as const,
                savedItemId: res.item.id,
              }
            : it,
        );

        await loadMenu();

        const nextPendingIdx = updatedItems.findIndex(
          (it, i) => i > idx && (it.status === 'pending' || it.status === 'ready'),
        );
        const fallbackNextIdx = nextPendingIdx >= 0 ? nextPendingIdx : idx + 1;

        if (fallbackNextIdx < updatedItems.length) {
          setSeqJob({
            ...seqJob,
            items: updatedItems,
            currentIndex: fallbackNextIdx,
            isCompletedScreen: false,
          });
          openSequentialAt(fallbackNextIdx, updatedItems);
        } else {
          setSeqJob({
            ...seqJob,
            items: updatedItems,
            isCompletedScreen: true,
          });
        }
        return;
      }

      if (drawerMode === 'edit' && editingItem) {
        await apiAction(`/api/v1/menu/items/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(basePayload),
        });
        toast.success(`Updated "${basePayload.name}"`);
      } else {
        const created = await apiFetch<{item: MenuItem}>('/api/v1/menu/items', {
          method: 'POST',
          body: JSON.stringify(basePayload),
        });
        const user = getSessionUser();
        if (user && created.item && canAccessRoute('inventory', user)) setReview(created.item);
        toast.success(`Added "${basePayload.name}" to menu`);
      }
      setDrawerOpen(false);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save menu item');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await apiAction('/api/v1/menu/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim(), sortOrder: categories.length }),
      });
      setNewCatName('');
      setAddingCategory(false);
      toast.success('Category added');
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create category');
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    try {
      await apiAction(`/api/v1/menu/categories/${editingCategory.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editingCategory.name,
          sortOrder: editingCategory.sortOrder,
        }),
      });
      setEditingCategory(null);
      toast.success('Category updated');
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update category');
    }
  };

  const handleDeleteCategory = async (category: Category) => {
    const ok = await confirmAction({
      title: `Delete category "${category.name}"?`,
      text: 'Categories with menu items cannot be deleted until items are moved or removed.',
      confirmText: 'Delete Category',
    });
    if (!ok) return;
    try {
      await apiAction(`/api/v1/menu/categories/${category.id}`, { method: 'DELETE' });
      if (selectedCategoryId === category.id) setSelectedCategoryId('all');
      toast.success('Category deleted');
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete category');
    }
  };

  const handleToggleAvailability = async (item: MenuItem) => {
    try {
      await apiAction(`/api/v1/menu/items/${item.id}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: !item.isAvailable }),
      });
      toast.success(`"${item.name}" marked ${item.isAvailable ? 'Unavailable' : 'Available'}`);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update availability');
    }
  };

  const handleDuplicateItem = async (item: MenuItem) => {
    try {
      await apiAction(`/api/v1/menu/items/${item.id}/duplicate`, { method: 'POST' });
      toast.success(`Duplicated "${item.name}"`);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not duplicate item');
    }
  };

  const handleQuickChangeCategory = async (item: MenuItem, newCategoryId: string) => {
    if (item.categoryId === newCategoryId) return;
    try {
      await apiAction(`/api/v1/menu/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ categoryId: newCategoryId }),
      });
      toast.success(`Moved "${item.name}" to ${categoryNameById.get(newCategoryId) || 'category'}`);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to change category');
    }
  };

  const handleDeleteItem = async (item: MenuItem) => {
    const ok = await confirmAction({
      title: `Delete "${item.name}"?`,
      text: 'This removes the item from POS and online ordering.',
      confirmText: 'Delete Item',
    });
    if (!ok) return;
    try {
      await apiAction(`/api/v1/menu/items/${item.id}`, { method: 'DELETE' });
      setSelectedItemIds((prev) => prev.filter((id) => id !== item.id));
      toast.success(`Deleted "${item.name}"`);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete item');
    }
  };

  const handleBulkAction = async (
    action: 'enable' | 'disable' | 'delete' | 'change_category',
    categoryId?: string,
  ) => {
    if (selectedItemIds.length === 0) return;
    if (action === 'delete') {
      const ok = await confirmAction({
        title: `Delete ${selectedItemIds.length} selected item(s)?`,
        text: 'This action removes selected items from your menu.',
        confirmText: 'Delete Selected',
      });
      if (!ok) return;
    }
    try {
      await apiAction('/api/v1/menu/items/bulk', {
        method: 'POST',
        body: JSON.stringify({ itemIds: selectedItemIds, action, categoryId }),
      });
      toast.success(`Updated ${selectedItemIds.length} item(s)`);
      setSelectedItemIds([]);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk action failed');
    }
  };

  const handleDropItem = async (targetItemId: string) => {
    if (!draggedItemId || draggedItemId === targetItemId) return;
    const fromIdx = items.findIndex((i) => i.id === draggedItemId);
    const toIdx = items.findIndex((i) => i.id === targetItemId);
    if (fromIdx === -1 || toIdx === -1) return;
    const reordered = [...items];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    setItems(reordered);
    setDraggedItemId(null);
    try {
      await apiAction('/api/v1/menu/items/reorder', {
        method: 'POST',
        body: JSON.stringify({ ids: reordered.map((i) => i.id) }),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save item order');
    }
  };

  const handleDropCategory = async (targetCatId: string) => {
    if (!draggedCatId || draggedCatId === targetCatId) return;
    const fromIdx = categories.findIndex((c) => c.id === draggedCatId);
    const toIdx = categories.findIndex((c) => c.id === targetCatId);
    if (fromIdx === -1 || toIdx === -1) return;
    const reordered = [...categories];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    setCategories(reordered);
    setDraggedCatId(null);
    try {
      await apiAction('/api/v1/menu/categories/reorder', {
        method: 'POST',
        body: JSON.stringify({ ids: reordered.map((c) => c.id) }),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save category order');
    }
  };

  const handlePublishMenu = async () => {
    setPublishing(true);
    try {
      const settings = await apiFetch<{ outletSlug: string }>('/api/v1/online-menu/settings?view=publish', {
        method: 'PATCH',
        body: JSON.stringify({ qrOrderingEnabled: true, onlineOrderingEnabled: true }),
      });
      setPublishedSlug(settings.outletSlug);
      toast.success(
        `Menu published (${items.filter((i) => i.isAvailable && i.onlineAvailable !== false).length} live items)`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to publish menu');
    } finally {
      setPublishing(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setAddDropdownOpen(false);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await apiFetch<{ importedCount: number; categoriesCreated: number }>(
        '/api/v1/menu/import',
        { method: 'POST', body: form },
      );
      toast.success(`Imported ${res.importedCount} items (${res.categoriesCreated} new categories)`);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to import CSV/XLSX');
    }
  };

  const handleTranslate = async () => {
    setAddDropdownOpen(false);
    try {
      const res = await apiFetch<{ updatedCount: number }>(
        '/api/v1/menu/translate',
        { method: 'POST', body: JSON.stringify({ targetLanguage: targetLang }) },
      );
      toast.success(`Translated ${res.updatedCount} items to ${targetLang}`);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to translate menu');
    }
  };

  const openMenuCardModal = () => {
    setAddDropdownOpen(false);
    setMenuCardModalOpen(true);
  };

  const allPageSelected =
    menuPages.items.length > 0 &&
    menuPages.items.every((it) => selectedItemIds.includes(it.id));

  return (
    <div className="space-y-4">
      {review && <RecipeReview dish={review} close={() => setReview(undefined)} />}
      {/* Top Header & Actions */}
      <div className="page-heading menu-heading">
        <div><PageMark /><h1 className="text-lg font-semibold text-[#111827]">{biz.label('menu', 'Menu Items')}</h1>
          <p className="text-xs text-[#6B7280]">
            {items.length} {biz.retail ? 'products' : 'dishes'} · {categories.length} categories · {items.filter((item) => item.isAvailable).length} available
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPublish && <button
            type="button"
            disabled={publishing}
            onClick={() => void handlePublishMenu()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F3F4F6] disabled:opacity-50"
          >
            <Globe className="h-3.5 w-3.5 text-[#1D63ED]" />
            {publishing ? 'Publishing...' : biz.retail ? 'Publish catalog' : 'Publish Menu'}
          </button>}

          {canPublish && publishedSlug && (
            <a
              href={`/menu/${publishedSlug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3 py-2 text-xs font-semibold text-[#1D63ED] hover:bg-[#E0ECFF]"
            >
              {biz.retail ? 'View catalog' : 'View QR Menu'} <ExternalLink className="h-3 w-3" />
            </a>
          )}

          {!biz.retail && <button
            type="button"
            onClick={openMenuCardModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F3F4F6]"
          >
            <Upload className="h-3.5 w-3.5 text-[#1D63ED]" /> Upload Menu Card
          </button>}

          {/* Split + Add Item Button */}
          <div ref={addDropdownRef} className="relative inline-flex">
            <button
              type="button"
              onClick={openAddDrawer}
              className="inline-flex items-center gap-1.5 rounded-l-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8]"
            >
              <Plus className="h-3.5 w-3.5" /> {biz.retail ? 'Add product' : 'Add Item'}
            </button>
            <button
              type="button"
              aria-label="More menu actions"
              onClick={() => setAddDropdownOpen((o) => !o)}
              className="inline-flex items-center rounded-r-lg border-l border-white/20 bg-[#1D63ED] px-2 py-2 text-white hover:bg-[#1550C8]"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {addDropdownOpen && (
              <div className="menu-actions-popup absolute right-0 top-full z-30 mt-1.5 w-60 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-lg">
                <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6]">
                  <Upload className="h-3.5 w-3.5 text-[#6B7280]" />
                  Import CSV / XLSX
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={handleImportFile} hidden />
                </label>
                <div className="my-1 border-t border-[#F3F4F6]" />
                <div className="flex items-center gap-1.5 px-2 py-1.5">
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="flex-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-[#111827]"
                  >
                    <option>Hindi</option>
                    <option>Gujarati</option>
                    <option>Tamil</option>
                    <option>Marathi</option>
                    <option>Kannada</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleTranslate()}
                    className="inline-flex items-center gap-1 rounded-md bg-[#111827] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1F2937]"
                  >
                    <Languages className="h-3 w-3" /> Translate
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compact Resume Import Bar (only when an import is actively in progress) */}
      {seqJob &&
        !drawerOpen &&
        !seqJob.isCompletedScreen &&
        seqJob.items.some((i) => i.status === 'completed') && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C7D9FD] bg-[#EEF4FF] px-4 py-2.5 text-xs">
            <div className="text-[#111827]">
              <span className="font-semibold">
                Menu Import in Progress ({seqJob.items.filter((i) => i.status === 'completed').length}/
                {seqJob.items.length})
              </span>
              <span className="ml-2 text-[#4B5563]">
                Next: {seqJob.items[seqJob.currentIndex]?.name || 'Item'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openSequentialAt(seqJob.currentIndex, seqJob.items)}
                className="rounded-lg bg-[#1D63ED] px-3 py-1 font-semibold text-white hover:bg-[#1550C8]"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => void handleDismissSeqJob()}
                className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 font-medium text-[#6B7280] hover:text-[#111827]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

      {/* Initial Load Error */}
      {loadError && (
        <div className="flex items-center justify-between rounded-xl border border-[#D1D5DB] bg-white px-4 py-2.5 text-xs font-medium text-[#111827]">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadMenu()}
            className="rounded-md border border-[#E5E7EB] px-2.5 py-1 font-semibold text-[#1D63ED] hover:bg-[#F3F4F6]"
          >
            Retry
          </button>
        </div>
      )}

      <div className="menu-manager">
        <aside className="menu-categories">
          <div className="mb-3 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
              Categories
            </span>
            <button
              type="button"
              onClick={() => setAddingCategory((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D63ED] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>

          {addingCategory && (
            <form onSubmit={handleCreateCategory} className="mb-3 flex items-center gap-1.5">
              <input
                autoFocus
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name"
                required
                className="min-w-0 flex-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#1D63ED] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#1D63ED] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1550C8]"
              >
                Save
              </button>
              <button
                type="button"
                aria-label="Cancel"
                onClick={() => {
                  setAddingCategory(false);
                  setNewCatName('');
                }}
                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          <div className="category-buttons">
            <button
              type="button"
              aria-pressed={selectedCategoryId === 'all'} onClick={() => setSelectedCategoryId('all')}
              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                selectedCategoryId === 'all'
                  ? 'font-semibold'
                  : 'font-medium text-[#111827] hover:bg-[#F8F9FA]'
              }`}
            >
              <span>All Items</span>
              <span className="num text-[11px]">{items.length}</span>
            </button>

            {categories.map((cat) => {
              const active = selectedCategoryId === cat.id;
              const count = countByCategory.get(cat.id) ?? 0;
              return (
                <div
                  key={cat.id}
                  draggable
                  onDragStart={() => setDraggedCatId(cat.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => void handleDropCategory(cat.id)}
                  className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                    active ? 'font-semibold' : 'text-[#111827] hover:bg-[#F8F9FA]'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={active} onClick={() => setSelectedCategoryId(cat.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span className={`truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                      {cat.name}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <GripVertical className="mr-0.5 h-3 w-3 cursor-grab text-[#9CA3AF] opacity-0 transition-opacity group-hover:opacity-100" />
                    <button
                      type="button"
                      onClick={() => setEditingCategory({ ...cat })}
                      title="Edit category"
                      className="inline-flex rounded p-1 text-[#6B7280] hover:bg-white hover:text-[#1D63ED]"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCategory(cat)}
                      title="Delete category"
                      className="inline-flex rounded p-1 text-[#6B7280] hover:bg-white hover:text-[#111827]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                    <span className="num min-w-[20px] text-right text-[11px] text-[#6B7280]">
                      {count}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Main Content: Search, Filters, Bulk Actions & Table */}
        <section className="app-card min-w-0 space-y-3 p-4">
          {/* Search & Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search items..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!biz.retail && <select
                value={foodTypeFilter}
                onChange={(e) =>
                  setFoodTypeFilter(e.target.value as 'all' | 'veg' | 'non_veg' | 'egg')
                }
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#1D63ED] focus:outline-none"
              >
                <option value="all">All Types</option>
                <option value="veg">Veg</option>
                <option value="non_veg">Non-Veg</option>
                <option value="egg">Egg</option>
              </select>}
              <select
                value={availabilityFilter}
                onChange={(e) =>
                  setAvailabilityFilter(
                    e.target.value as 'all' | 'available' | 'unavailable',
                  )
                }
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#1D63ED] focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="available">Available</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </div>
          </div>

          {/* Bulk Actions Bar */}
          {selectedItemIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3.5 py-2 text-xs">
              <span className="font-semibold text-[#111827]">
                {selectedItemIds.length} item(s) selected
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleBulkAction('enable')}
                  className="rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 font-medium text-[#111827] hover:bg-[#F3F4F6]"
                >
                  Enable
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('disable')}
                  className="rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 font-medium text-[#111827] hover:bg-[#F3F4F6]"
                >
                  Disable
                </button>
                <div className="inline-flex items-center gap-1">
                  <select
                    value={bulkTargetCatId}
                    onChange={(e) => setBulkTargetCatId(e.target.value)}
                    className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-[#111827]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleBulkAction('change_category', bulkTargetCatId)}
                    className="rounded-md bg-[#1D63ED] px-2.5 py-1 font-semibold text-white hover:bg-[#1550C8]"
                  >
                    Move Category
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('delete')}
                  className="rounded-md bg-[#111827] px-2.5 py-1 font-semibold text-white hover:bg-[#1F2937]"
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          {/* Loading Skeleton */}
          {loading ? (
            <div className="space-y-2 py-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-14 animate-pulse rounded-lg border border-[#F3F4F6] bg-[#F8F9FA]"
                />
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FA] py-14 text-center">
              <ImageIcon className="mb-2 h-7 w-7 text-[#6B7280]" />
              <div className="text-sm font-semibold text-[#111827]">No items found</div>
              <div className="mt-1 text-xs text-[#6B7280]">
                Clear your filters or add your first item.
              </div>
              <button
                type="button"
                onClick={openAddDrawer}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8]"
              >
                <Plus className="h-3.5 w-3.5" /> {biz.retail ? 'Add product' : 'Add Item'}
              </button>
            </div>
          ) : (
            <>
              <div className="menu-records overflow-x-auto rounded-xl border border-[#E5E7EB]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                    <tr>
                      <th className="w-10 px-3 py-2.5">
                        <input
                          type="checkbox"
                          aria-label="Select all items on this page" checked={allPageSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedItemIds((prev) =>
                                Array.from(new Set([...prev, ...menuPages.items.map((i) => i.id)])),
                              );
                            } else {
                              const pageSet = new Set(menuPages.items.map((i) => i.id));
                              setSelectedItemIds((prev) => prev.filter((id) => !pageSet.has(id)));
                            }
                          }}
                          className="h-4 w-4 rounded border-[#D1D5DB] text-[#1D63ED]"
                        />
                      </th>
                      <th className="px-3 py-2.5">Item Name</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5">Price</th>
                      {!biz.retail && <th className="px-3 py-2.5">Type</th>}
                      <th className="px-3 py-2.5">Availability</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {menuPages.items.map((item) => {
                      const checked = selectedItemIds.includes(item.id);
                      const hasDiscount =
                        item.discountedPricePaise !== null &&
                        item.discountedPricePaise !== undefined &&
                        item.discountedPricePaise > 0 &&
                        item.discountedPricePaise < item.basePricePaise;
                      return (
                        <tr
                          key={item.id}
                          draggable
                          onDragStart={() => setDraggedItemId(item.id)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => void handleDropItem(item.id)}
                          className="transition hover:bg-[#F8F9FA]"
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              aria-label={`Select ${item.name}`} checked={checked}
                              onChange={(e) =>
                                setSelectedItemIds((prev) =>
                                  e.target.checked
                                    ? [...prev, item.id]
                                    : prev.filter((id) => id !== item.id),
                                )
                              }
                              className="h-4 w-4 rounded border-[#D1D5DB] text-[#1D63ED]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {item.imageUrl ? (
                                <img
                                  loading="lazy"
                                  decoding="async"
                                  src={item.imageUrl}
                                  alt={item.name}
                                  className="h-10 w-10 shrink-0 rounded-lg border border-[#E5E7EB] object-cover"
                                />
                              ) : (
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] text-[#9CA3AF]">
                                  <ImageIcon className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-[#111827]">
                                  {item.name}
                                </div>
                                {item.description && (
                                  <div className="truncate text-[11px] text-[#6B7280]">
                                    {item.description}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              aria-label={`Category for ${item.name}`} value={item.categoryId}
                              onChange={(e) =>
                                void handleQuickChangeCategory(item, e.target.value)
                              }
                              className="rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs text-[#111827] transition hover:border-[#E5E7EB] hover:bg-white focus:border-[#1D63ED] focus:bg-white focus:outline-none"
                            >
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="num px-3 py-2.5">
                            <div className="font-semibold text-[#111827]">
                              {formatRupees(
                                hasDiscount
                                  ? (item.discountedPricePaise as number)
                                  : item.basePricePaise,
                              )}
                            </div>
                            {hasDiscount && (
                              <div className="text-[10px] text-[#6B7280] line-through">
                                {formatRupees(item.basePricePaise)}
                              </div>
                            )}
                          </td>
                          {!biz.retail && <td className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111827]">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  item.dietaryType === 'veg' ? 'bg-[#1D63ED]' : 'bg-[#111827]'
                                }`}
                              />
                              {item.dietaryType === 'non_veg'
                                ? 'Non-Veg'
                                : item.dietaryType === 'egg'
                                ? 'Egg'
                                : 'Veg'}
                            </span>
                          </td>}
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => void handleToggleAvailability(item)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                item.isAvailable
                                  ? 'bg-[#EEF4FF] text-[#1D63ED]'
                                  : 'bg-[#F3F4F6] text-[#6B7280]'
                              }`}
                            >
                              {item.isAvailable ? 'Available' : 'Unavailable'}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => openEditDrawer(item)}
                                title="Edit item"
                                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#1D63ED]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDuplicateItem(item)}
                                title="Duplicate item"
                                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteItem(item)}
                                title="Delete item"
                                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination state={menuPages} label="menu items" />
            </>
          )}
        </section>
      </div>

      {/* Add / Edit Item Slide-Over Drawer (supports Sequential AI Entry) */}
      <AddEditItemDrawer
        open={drawerOpen}
        mode={drawerMode}
        categories={categories}
        imageLibrary={imageLibrary}
        form={itemForm}
        setForm={setItemForm}
        busy={busy}
        onScanAsMenuCard={handleScanMenuCardFromAddDrawer}
        sequential={
          seqModeActive && seqJob && drawerOpen
            ? {
                active: true,
                currentIndex: seqJob.currentIndex,
                totalCount: seqJob.items.length,
                completedCount: seqJob.items.filter((i) => i.status === 'completed').length,
                skippedCount: seqJob.items.filter((i) => i.status === 'skipped').length,
                failedCount: seqJob.items.filter((i) => i.status === 'failed').length,
                generatedImagesCount: seqJob.items.filter(
                  (i) => i.imageStatus === 'generated' || Boolean(i.imageUrl),
                ).length,
                currentCategoryName: seqJob.items[seqJob.currentIndex]?.categoryName || 'Non-categorized',
                nextItemName: seqJob.items[seqJob.currentIndex + 1]?.name,
                queueItems: seqJob.items.map((i) => ({
                  name: i.name,
                  categoryName: i.categoryName,
                  priceRupees: i.priceRupees,
                  status: i.status,
                })),
                priceUnclear: seqJob.items[seqJob.currentIndex]?.priceUnclear,
                isDuplicate: seqJob.items[seqJob.currentIndex]?.isDuplicate,
                generatingImage: seqGeneratingImg,
                imageFailed: seqJob.items[seqJob.currentIndex]?.imageStatus === 'failed',
                menuCardPreviewUrl: seqJob.menuCardPreviewUrl,
                isCompletedScreen: seqJob.isCompletedScreen,
                onPrevious: handleSeqPrevious,
                onSkip: () => void handleSeqSkip(),
                onPause: () => setDrawerOpen(false),
                onRegenerateImage: () =>
                  void generateSeqImage(
                    seqJob.currentIndex,
                    itemForm.name || seqJob.items[seqJob.currentIndex]?.name || '',
                    Math.floor(Math.random() * 1000) + 1,
                  ),
                onFinishViewAll: () => {
                  const savedCount = seqJob.items.filter((i) => i.status === 'completed').length;
                  setDrawerOpen(false);
                  setSeqJob(null);
                  toast.success(`Saved ${savedCount} item(s) to your menu`);
                  void loadMenu();
                },
              }
            : undefined
        }
        onClose={() => {
          if (seqJob) {
            setDrawerOpen(false);
          } else {
            setDrawerOpen(false);
          }
        }}
        onSubmit={handleSaveDrawerItem}
      />

      {/* Edit Category Modal */}
      {editingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleSaveCategory}
            className="w-full max-w-sm rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#111827]">Edit Category</h3>
              <button type="button" onClick={() => setEditingCategory(null)}>
                <X className="h-4 w-4 text-[#6B7280]" />
              </button>
            </div>
            <input
              value={editingCategory.name}
              onChange={(e) =>
                setEditingCategory({ ...editingCategory, name: e.target.value })
              }
              required
              className="app-control w-full"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="app-secondary"
              >
                Cancel
              </button>
              <button type="submit" className="app-primary">
                Save changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Menu Card Right-Side Drawer */}
      <MenuCardScannerDrawer
        open={menuCardModalOpen}
        onClose={() => setMenuCardModalOpen(false)}
        onImported={async ({ createdItems, createdCategories, skippedDuplicates }) => {
          setSeqJob(null);
          toast.success(
            `Added ${createdItems} item(s)${
              createdCategories > 0 ? ` across ${createdCategories} new category(s)` : ''
            }${skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicate skipped)` : ''}`,
          );
          await loadMenu();
        }}
      />
    </div>
  );
}

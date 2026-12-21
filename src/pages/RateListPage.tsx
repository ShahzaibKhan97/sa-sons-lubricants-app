import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Edit3,
  Eye,
  EyeOff,
  FileDown,
  FolderPlus,
  History,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { useAuth } from '../context/AuthContext';
import {
  buildWhatsAppShareUrl,
  exportElementToImageBlob,
  exportElementToPdf,
} from '../lib/exportUtils';
import { formatCurrency, formatDateDisplay, isValidManualBpCode } from '../lib/format';
import {
  buildRateListWhatsAppMessage,
  encodeRateMeta,
  formatDateTimeDisplay,
  getMissingRequiredSections,
  parseRateMeta,
  RATE_UNIT_OPTIONS,
  REQUIRED_RATE_SECTIONS,
} from '../lib/rateListUtils';
import { supabase } from '../lib/supabase';
import type { Tables, TablesUpdate } from '../types/database';

type RateCategory = Tables<'rate_list_categories'>;
type RateItem = Tables<'rate_list_items'>;
type RateHistory = Tables<'rate_list_price_history'>;

interface BpEntry {
  bp_mode: 'auto' | 'manual';
  bp_code: string | null;
}

/**
 * Completely standalone Rate List module.
 * IMPORTANT: Never reads/writes `products`, `stock_movements`, `business_transactions`,
 * FIFO batches, or Profit & Loss calculations.
 */
export const RateListPage: React.FC = () => {
  const { shop, logoUrl, isOwner, user } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [search, setSearch] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [activeSubSize, setActiveSubSize] = useState<string>('all');

  // Private owner-only B.P stays hidden by default so customer exports never expose it
  const [showBp, setShowBp] = useState(false);
  const [bpMap, setBpMap] = useState<Record<string, BpEntry>>({});

  const [categories, setCategories] = useState<RateCategory[]>([]);
  const [items, setItems] = useState<RateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySectionId, setBusySectionId] = useState<string | null>(null);
  const [printingSectionId, setPrintingSectionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Quick inline rate edit
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlineNewRate, setInlineNewRate] = useState('');
  const [savingInline, setSavingInline] = useState(false);

  // Add/Edit item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RateItem | null>(null);
  const [fCategoryId, setFCategoryId] = useState('');
  const [fItemName, setFItemName] = useState('');
  const [fBrand, setFBrand] = useState('');
  const [fSize, setFSize] = useState('');
  const [fUnit, setFUnit] = useState('Per Litre');
  const [fOldRate, setFOldRate] = useState('0');
  const [fNewRate, setFNewRate] = useState('');
  const [fBpMode, setFBpMode] = useState<'auto' | 'manual'>('auto');
  const [fBpManualCode, setFBpManualCode] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Add custom category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatSubSizes, setNewCatSubSizes] = useState('');

  // History modal
  const [historyItem, setHistoryItem] = useState<RateItem | null>(null);
  const [historyRows, setHistoryRows] = useState<RateHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadData = async () => {
    if (!shop) return;
    setLoading(true);

    const [catRes, itemRes] = await Promise.all([
      supabase
        .from('rate_list_categories')
        .select('*')
        .eq('shop_id', shop.id)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true }),
      supabase
        .from('rate_list_items')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('item_name', { ascending: true }),
    ]);

    let loadedCats = catRes.data ?? [];

    // Ensure the 6 required standalone sections exist without touching existing rows
    if (isOwner) {
      const missing = getMissingRequiredSections(loadedCats);
      if (missing.length > 0) {
        const nextOrder = loadedCats.length + 1;
        const { error: seedErr } = await supabase.from('rate_list_categories').insert(
          missing.map((sec, idx) => ({
            shop_id: shop.id,
            code: sec.code,
            name: sec.name,
            sub_sizes: sec.subSizes,
            sort_order: nextOrder + idx,
          }))
        );
        if (!seedErr) {
          const { data: refreshedCats } = await supabase
            .from('rate_list_categories')
            .select('*')
            .eq('shop_id', shop.id)
            .order('sort_order', { ascending: true })
            .order('name', { ascending: true });
          loadedCats = refreshedCats ?? loadedCats;
        }
      }
    }

    // Order the 6 core sections first in the requested order, followed by any custom sections
    const coreRank = new Map(
      REQUIRED_RATE_SECTIONS.map((sec, idx) => [sec.name.toLowerCase(), idx])
    );
    const orderedCats = [...loadedCats].sort((a, b) => {
      const ra = coreRank.get(a.name.trim().toLowerCase()) ?? 100 + a.sort_order;
      const rb = coreRank.get(b.name.trim().toLowerCase()) ?? 100 + b.sort_order;
      return ra !== rb ? ra - rb : a.name.localeCompare(b.name);
    });

    setCategories(orderedCats);
    setItems(itemRes.data ?? []);

    if (isOwner) {
      const { data: bpData } = await supabase.rpc('get_owner_rate_list_bp', { p_shop_id: shop.id });
      const nextMap: Record<string, BpEntry> = {};
      for (const row of bpData ?? []) {
        nextMap[row.rate_list_item_id] = {
          bp_mode: row.bp_mode === 'manual' ? 'manual' : 'auto',
          bp_code: row.bp_code ?? null,
        };
      }
      setBpMap(nextMap);
    } else {
      setBpMap({});
      setShowBp(false);
    }

    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, [shop?.id, isOwner]);

  const activeCategory = useMemo(
    () => categories.find((c) => c.id === activeCategoryId) ?? null,
    [categories, activeCategoryId]
  );

  const filteredCategories = useMemo(() => {
    if (activeCategoryId === 'all') return categories;
    return categories.filter((c) => c.id === activeCategoryId);
  }, [categories, activeCategoryId]);

  const matchesSearchAndSubSize = (item: RateItem) => {
    const meta = parseRateMeta(item.sub_size, item.rate_unit);
    if (activeSubSize !== 'all' && meta.size.toLowerCase() !== activeSubSize.toLowerCase()) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const catName = categories.find((c) => c.id === item.category_id)?.name ?? '';
    return (
      item.item_name.toLowerCase().includes(q) ||
      meta.brand.toLowerCase().includes(q) ||
      meta.size.toLowerCase().includes(q) ||
      meta.unit.toLowerCase().includes(q) ||
      catName.toLowerCase().includes(q)
    );
  };

  /**
   * Ensures every rate change is logged in `rate_list_price_history` with old rate,
   * new rate, date, and timestamp — without duplicating if a DB trigger already logged it.
   */
  const recordRateHistoryIfNeeded = async (params: {
    itemId: string;
    oldRate: number;
    newRate: number;
    rateDate: string;
  }) => {
    if (!shop) return;
    if (Math.abs(params.oldRate - params.newRate) < 0.0001) return;

    const tenSecondsAgo = new Date(Date.now() - 10_000).toISOString();
    const { data: recent } = await supabase
      .from('rate_list_price_history')
      .select('id, new_rate')
      .eq('rate_list_item_id', params.itemId)
      .gte('created_at', tenSecondsAgo)
      .order('created_at', { ascending: false })
      .limit(3);

    const alreadyLogged = (recent ?? []).some(
      (r) => Math.abs(Number(r.new_rate) - params.newRate) < 0.0001
    );
    if (alreadyLogged) return;

    await supabase.from('rate_list_price_history').insert({
      shop_id: shop.id,
      rate_list_item_id: params.itemId,
      old_rate: params.oldRate,
      new_rate: params.newRate,
      rate_date: params.rateDate,
      changed_by: user?.id ?? null,
    });
  };

  const openAddItem = (presetCategoryId?: string, presetSubSize?: string) => {
    setEditingItem(null);
    const catId =
      presetCategoryId || (activeCategoryId !== 'all' ? activeCategoryId : categories[0]?.id ?? '');
    setFCategoryId(catId);
    setFItemName('');
    setFBrand('');
    setFSize(presetSubSize || (activeSubSize !== 'all' ? activeSubSize : ''));
    const selectedCat = categories.find((c) => c.id === catId);
    const catReq = REQUIRED_RATE_SECTIONS.find(
      (s) => s.name.toLowerCase() === (selectedCat?.name ?? '').trim().toLowerCase()
    );
    setFUnit(catReq?.defaultUnit ?? 'Per Piece');
    setFOldRate('0');
    setFNewRate('');
    setFBpMode('auto');
    setFBpManualCode('');
    setFeedback(null);
    setItemModalOpen(true);
  };

  const openEditItem = (item: RateItem) => {
    const meta = parseRateMeta(item.sub_size, item.rate_unit);
    setEditingItem(item);
    setFCategoryId(item.category_id);
    setFItemName(item.item_name);
    setFBrand(meta.brand);
    setFSize(meta.size);
    setFUnit(meta.unit);
    setFOldRate(String(item.old_rate));
    setFNewRate(String(item.new_rate));
    const bp = bpMap[item.id];
    setFBpMode(bp?.bp_mode ?? 'auto');
    setFBpManualCode(bp?.bp_mode === 'manual' ? bp.bp_code ?? '' : '');
    setFeedback(null);
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !fItemName.trim() || !fCategoryId) return;
    setFeedback(null);

    const newRateNum = Number(fNewRate);
    const oldRateNum = Number(fOldRate || 0);
    if (!Number.isFinite(newRateNum) || newRateNum < 0) {
      setFeedback({ type: 'error', text: 'Please enter a valid rate (0 or greater).' });
      return;
    }

    const upperBp = fBpManualCode.trim().toUpperCase();
    if (isOwner && fBpMode === 'manual' && !isValidManualBpCode(upperBp)) {
      setFeedback({
        type: 'error',
        text: 'Manual B.P code must use only letters L, U, B, R, I, C, A, N, T, S (and optional decimal point).',
      });
      return;
    }

    const encoded = encodeRateMeta({ brand: fBrand, size: fSize, unit: fUnit });
    setSavingItem(true);

    let savedId = editingItem?.id ?? null;

    if (editingItem) {
      const prevRate = Number(editingItem.new_rate);
      const rateChanged = Math.abs(newRateNum - prevRate) >= 0.0001;

      const updatePayload: TablesUpdate<'rate_list_items'> = {
        category_id: fCategoryId,
        sub_size: encoded.sub_size,
        item_name: fItemName.trim(),
        rate_unit: encoded.rate_unit,
        new_rate: newRateNum,
        effective_date: selectedDate,
        updated_at: new Date().toISOString(),
      };

      if (rateChanged) {
        updatePayload.old_rate = prevRate;
      } else if (oldRateNum !== Number(editingItem.old_rate)) {
        updatePayload.old_rate = oldRateNum;
      }

      const { error } = await supabase
        .from('rate_list_items')
        .update(updatePayload)
        .eq('id', editingItem.id);

      if (error) {
        setFeedback({ type: 'error', text: error.message });
        setSavingItem(false);
        return;
      }

      if (rateChanged) {
        await recordRateHistoryIfNeeded({
          itemId: editingItem.id,
          oldRate: prevRate,
          newRate: newRateNum,
          rateDate: selectedDate,
        });
      }
    } else {
      const { data: inserted, error } = await supabase
        .from('rate_list_items')
        .insert({
          shop_id: shop.id,
          category_id: fCategoryId,
          sub_size: encoded.sub_size,
          item_name: fItemName.trim(),
          rate_unit: encoded.rate_unit,
          old_rate: oldRateNum,
          new_rate: newRateNum,
          effective_date: selectedDate,
          product_id: null, // Strictly independent from Inventory
        })
        .select('id')
        .single();

      if (error || !inserted) {
        setFeedback({ type: 'error', text: error?.message ?? 'Failed to add Rate List item.' });
        setSavingItem(false);
        return;
      }
      savedId = inserted.id;

      // Save initial rate log entry so complete rate history starts from creation
      await supabase.from('rate_list_price_history').insert({
        shop_id: shop.id,
        rate_list_item_id: inserted.id,
        old_rate: oldRateNum,
        new_rate: newRateNum,
        rate_date: selectedDate,
        changed_by: user?.id ?? null,
      });
    }

    if (isOwner && savedId && fBpMode === 'manual') {
      await supabase.from('rate_list_bp_secrets').upsert(
        {
          rate_list_item_id: savedId,
          shop_id: shop.id,
          bp_mode: 'manual',
          bp_manual_code: upperBp || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'rate_list_item_id' }
      );
    }

    setItemModalOpen(false);
    setSavingItem(false);
    setFeedback({
      type: 'success',
      text: editingItem
        ? `"${fItemName.trim()}" updated. Previous rate saved in Rate History. Inventory, bills & P&L are unaffected.`
        : `"${fItemName.trim()}" added to Rate List. Inventory, stock & P&L are unaffected.`,
    });
    await loadData();
  };

  const handleQuickRateSave = async (item: RateItem) => {
    const nextRate = Number(inlineNewRate);
    if (!Number.isFinite(nextRate) || nextRate < 0) return;
    const prevRate = Number(item.new_rate);
    if (Math.abs(nextRate - prevRate) < 0.0001) {
      setInlineEditId(null);
      return;
    }

    setSavingInline(true);
    const { error } = await supabase
      .from('rate_list_items')
      .update({
        old_rate: prevRate,
        new_rate: nextRate,
        effective_date: selectedDate,
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      await recordRateHistoryIfNeeded({
        itemId: item.id,
        oldRate: prevRate,
        newRate: nextRate,
        rateDate: selectedDate,
      });
      setInlineEditId(null);
      setFeedback({
        type: 'success',
        text: `Updated "${item.item_name}": ${formatCurrency(prevRate)} → ${formatCurrency(nextRate)}. History preserved.`,
      });
      await loadData();
    }
    setSavingInline(false);
  };

  const handleDeleteItem = async (item: RateItem) => {
    if (!window.confirm(`Remove "${item.item_name}" from Rate List? Its rate history will remain preserved.`)) {
      return;
    }
    // Soft-delete preserves all previous rate_list_price_history rows and prevents FK conflicts
    const { error } = await supabase
      .from('rate_list_items')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', item.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text: `"${item.item_name}" removed from active Rate List. Inventory and historical records remain safe.`,
      });
      await loadData();
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !newCatName.trim()) return;
    const subSizes = newCatSubSizes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const { error } = await supabase.from('rate_list_categories').insert({
      shop_id: shop.id,
      code: newCatCode.trim().toUpperCase() || null,
      name: newCatName.trim(),
      sub_sizes: subSizes,
      sort_order: categories.length + 1,
    });

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setCatModalOpen(false);
      setNewCatName('');
      setNewCatCode('');
      setNewCatSubSizes('');
      await loadData();
    }
  };

  const openHistory = async (item: RateItem) => {
    setHistoryItem(item);
    setHistoryLoading(true);
    setHistoryRows([]);
    const { data } = await supabase
      .from('rate_list_price_history')
      .select('*')
      .eq('rate_list_item_id', item.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setHistoryRows(data ?? []);
    setHistoryLoading(false);
  };

  // Single-section PDF download
  const handleSectionPdf = async (cat: RateCategory) => {
    const el = sectionRefs.current[cat.id];
    if (!el) return;
    setBusySectionId(cat.id);
    setPrintingSectionId(cat.id);
    try {
      await new Promise((r) => setTimeout(r, 40));
      const slug = cat.name.replace(/[^a-zA-Z0-9]+/g, '-');
      await exportElementToPdf(el, `SA-Sons-Rate-List-${slug}-${selectedDate}`);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Section PDF export failed.',
      });
    } finally {
      setPrintingSectionId(null);
      setBusySectionId(null);
    }
  };

  // Single-section Print
  const handleSectionPrint = (cat: RateCategory) => {
    setPrintingSectionId(cat.id);
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintingSectionId(null), 300);
    }, 80);
  };

  // Single-section WhatsApp Share (image + clean text)
  const handleSectionWhatsApp = async (cat: RateCategory, catItems: RateItem[]) => {
    const el = sectionRefs.current[cat.id];
    const message = buildRateListWhatsAppMessage({
      shopName: shop?.name || 'S A & Sons Lubricants',
      dateStr: selectedDate,
      sections: [
        {
          title: `${cat.code ? `${cat.code}. ` : ''}${cat.name}`,
          items: catItems,
        },
      ],
    });

    if (el) {
      setBusySectionId(cat.id);
      setPrintingSectionId(cat.id);
      try {
        await new Promise((r) => setTimeout(r, 40));
        const blob = await exportElementToImageBlob(el);
        if (blob) {
          const slug = cat.name.replace(/[^a-zA-Z0-9]+/g, '-');
          const fileName = `SA-Sons-${slug}-${selectedDate}.png`;
          const file = new File([blob], fileName, { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: fileName, text: message });
            return;
          }
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
      } catch {
        // Proceed to wa.me text share if share dialog cancelled or blocked
      } finally {
        setPrintingSectionId(null);
        setBusySectionId(null);
      }
    }

    window.open(buildWhatsAppShareUrl('', message), '_blank', 'noopener,noreferrer');
  };

  // Customer-safe complete WhatsApp summary (never includes B.P!)
  const whatsAppRateSummary = useMemo(() => {
    return buildRateListWhatsAppMessage({
      shopName: shop?.name || 'S A & Sons Lubricants',
      dateStr: selectedDate,
      sections: filteredCategories.map((cat) => ({
        title: `${cat.code ? `${cat.code}. ` : ''}${cat.name}`,
        items: items.filter((i) => i.category_id === cat.id && matchesSearchAndSubSize(i)),
      })),
    });
  }, [shop?.name, filteredCategories, items, selectedDate, search, activeSubSize]);

  const totalVisibleItems = useMemo(() => {
    const allowedIds = new Set(filteredCategories.map((c) => c.id));
    return items.filter((i) => allowedIds.has(i.category_id) && matchesSearchAndSubSize(i)).length;
  }, [filteredCategories, items, search, activeSubSize]);

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Tag className="w-6 h-6 text-gold-600" />
            Rate List
          </h1>
          <p className="text-sm text-slate-600">
            Standalone price list — completely independent of Inventory, Stock, Sales, FIFO &amp; Profit/Loss.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DocumentActionsBar
            targetRef={printRef}
            fileName={`SA-Sons-Rate-List-${selectedDate}`}
            whatsAppMessage={whatsAppRateSummary}
            recipientName="Customer / Party"
          />

          {isOwner && (
            <>
              <button
                type="button"
                onClick={() => setShowBp((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold border cursor-pointer ${
                  showBp
                    ? 'bg-amber-50 border-amber-400 text-amber-900'
                    : 'bg-white border-slate-300 text-navy-900'
                }`}
              >
                {showBp ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {showBp ? 'Hide B.P' : 'Show B.P'}
              </button>
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-navy-900 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <FolderPlus className="w-4 h-4 text-gold-600" />
                Add Section
              </button>
              <button
                type="button"
                onClick={() => openAddItem()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4 text-gold-400" />
                Add Item
              </button>
            </>
          )}
        </div>
      </div>

      {/* Controls: Date, Search & Section Tabs */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-gold-600" />
              Rate List Date
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Search Rate List ({totalVisibleItems} item{totalVisibleItems === 1 ? '' : 's'})
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by item name, brand, size (700ml, 1L, 2.50-18...), unit, or section..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => {
              setActiveCategoryId('all');
              setActiveSubSize('all');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeCategoryId === 'all'
                ? 'bg-navy-900 text-gold-400'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Sections ({items.length})
          </button>
          {categories.map((c) => {
            const count = items.filter((i) => i.category_id === c.id).length;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setActiveCategoryId(c.id);
                  setActiveSubSize('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeCategoryId === c.id
                    ? 'bg-navy-900 text-gold-400'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c.code ? `${c.code}. ` : ''}
                {c.name} ({count})
              </button>
            );
          })}
        </div>

        {/* Size pills when selected section defines them */}
        {activeCategory && activeCategory.sub_sizes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">Sizes:</span>
            <button
              type="button"
              onClick={() => setActiveSubSize('all')}
              className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                activeSubSize === 'all'
                  ? 'bg-gold-500 text-navy-950 font-bold'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              All
            </button>
            {activeCategory.sub_sizes.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setActiveSubSize(sz)}
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  activeSubSize === sz
                    ? 'bg-gold-500 text-navy-950 font-bold'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        )}
      </div>

      {isOwner && showBp && (
        <div className="no-print bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-4 py-2.5 text-xs flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            <strong>Private Owner Mode:</strong> The <code>B.P</code> column is currently visible. Hide <code>B.P</code> before exporting a customer PDF. WhatsApp messages never include <code>B.P</code>.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`no-print rounded-xl px-4 py-3 text-sm border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* COMPLETE PRINTABLE / EXPORTABLE RATE LIST */}
      <div
        ref={printRef}
        className="printable-doc bg-white rounded-xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-6"
      >
        <div className={printingSectionId ? 'no-print' : ''}>
          <BusinessHeader
            shop={shop}
            logoUrl={logoUrl}
            documentTitle="RATE LIST"
            documentMeta={`Date: ${formatDateDisplay(selectedDate)}`}
          />
        </div>

        {loading ? (
          <div className="py-10 text-center text-slate-500 text-sm">Loading Rate List...</div>
        ) : (
          filteredCategories.map((cat) => {
            const catItems = items.filter(
              (i) => i.category_id === cat.id && matchesSearchAndSubSize(i)
            );
            const isHiddenForSoloPrint =
              printingSectionId !== null && printingSectionId !== cat.id;
            const isSoloExporting = printingSectionId === cat.id;

            return (
              <section
                key={cat.id}
                ref={(node) => {
                  sectionRefs.current[cat.id] = node as HTMLDivElement | null;
                }}
                className={`space-y-2.5 bg-white ${
                  isHiddenForSoloPrint ? 'no-print' : ''
                } ${isSoloExporting ? 'p-4' : ''}`}
              >
                {/* Solo-section export header (hidden in normal screen & full-list view) */}
                {isSoloExporting && (
                  <BusinessHeader
                    shop={shop}
                    logoUrl={logoUrl}
                    documentTitle={`RATE LIST — ${cat.name.toUpperCase()}`}
                    documentMeta={`Date: ${formatDateDisplay(selectedDate)}`}
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 bg-navy-900 text-white px-3.5 py-2.5 rounded-lg">
                  <div className="font-bold text-sm flex items-center gap-2 min-w-0">
                    <span className="text-gold-400">
                      {cat.code ? `${cat.code}.` : '•'}
                    </span>
                    <span className="truncate">{cat.name}</span>
                    <span className="text-[11px] font-normal text-slate-300">
                      ({catItems.length})
                    </span>
                  </div>

                  <div className="no-print flex flex-wrap items-center gap-1.5">
                    {catItems.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSectionPrint(cat)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-navy-800 hover:bg-navy-700 text-slate-100 text-[11px] font-semibold cursor-pointer"
                          title={`Print ${cat.name}`}
                        >
                          <Printer className="w-3 h-3 text-gold-400" />
                          Print
                        </button>
                        <button
                          type="button"
                          disabled={busySectionId === cat.id}
                          onClick={() => void handleSectionPdf(cat)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-navy-800 hover:bg-navy-700 text-slate-100 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          title={`Download ${cat.name} PDF`}
                        >
                          <FileDown className="w-3 h-3 text-red-300" />
                          {busySectionId === cat.id ? '...' : 'PDF'}
                        </button>
                        <button
                          type="button"
                          disabled={busySectionId === cat.id}
                          onClick={() => void handleSectionWhatsApp(cat, catItems)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          title={`Share ${cat.name} on WhatsApp`}
                        >
                          <MessageCircle className="w-3 h-3" />
                          WA
                        </button>
                      </>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => openAddItem(cat.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-gold-500 hover:bg-gold-600 text-navy-950 text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Add
                      </button>
                    )}
                  </div>
                </div>

                {catItems.length === 0 ? (
                  <p className="text-xs text-slate-400 px-2 py-3 border border-dashed border-slate-200 rounded-lg text-center">
                    No items in {cat.name} yet.
                    {isOwner ? ' Click "+ Add" above to enter an item.' : ''}
                  </p>
                ) : (
                  <>
                    {/* Desktop & Print/PDF Table */}
                    <div className="rate-table-desktop hidden md:block overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-100 text-navy-900 text-xs uppercase border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 text-left">Item Name</th>
                            <th className="py-2.5 px-3 text-left">Brand / Details</th>
                            <th className="py-2.5 px-3 text-left">Size / Qty</th>
                            <th className="py-2.5 px-3 text-left">Unit</th>
                            <th className="py-2.5 px-3 text-right">Previous Rate</th>
                            <th className="py-2.5 px-3 text-right">Current Rate</th>
                            {isOwner && showBp && (
                              <th className="py-2.5 px-3 text-center bg-amber-50 text-amber-900 font-extrabold">
                                B.P
                              </th>
                            )}
                            {isOwner && (
                              <th className="no-print py-2.5 px-3 text-right">Actions</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {catItems.map((item) => {
                            const meta = parseRateMeta(item.sub_size, item.rate_unit);
                            const bpInfo = bpMap[item.id];
                            const isEditingInline = inlineEditId === item.id;

                            return (
                              <tr key={item.id} className="hover:bg-slate-50">
                                <td className="py-2.5 px-3 font-semibold text-navy-900">
                                  {item.item_name}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600">
                                  {meta.brand || '—'}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600">
                                  {meta.size || '—'}
                                </td>
                                <td className="py-2.5 px-3 text-slate-700">{meta.unit}</td>
                                <td className="py-2.5 px-3 text-right text-slate-500">
                                  {Number(item.old_rate) > 0
                                    ? formatCurrency(item.old_rate)
                                    : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-navy-900">
                                  {isEditingInline && isOwner ? (
                                    <div className="inline-flex items-center gap-1 justify-end">
                                      <input
                                        type="number"
                                        step="any"
                                        min="0"
                                        value={inlineNewRate}
                                        onChange={(e) => setInlineNewRate(e.target.value)}
                                        className="w-24 rounded border border-navy-800 px-2 py-1 text-right text-xs"
                                        autoFocus
                                      />
                                      <button
                                        type="button"
                                        disabled={savingInline}
                                        onClick={() => void handleQuickRateSave(item)}
                                        className="bg-navy-900 text-white px-2 py-1 rounded text-xs cursor-pointer"
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setInlineEditId(null)}
                                        className="text-slate-500 px-1 text-xs cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ) : (
                                    <span
                                      onClick={() => {
                                        if (!isOwner) return;
                                        setInlineEditId(item.id);
                                        setInlineNewRate(String(item.new_rate));
                                      }}
                                      className={
                                        isOwner
                                          ? 'cursor-pointer hover:underline decoration-gold-500'
                                          : ''
                                      }
                                      title={
                                        isOwner
                                          ? 'Click to update Current Rate (auto-saves history)'
                                          : undefined
                                      }
                                    >
                                      {formatCurrency(item.new_rate)}
                                    </span>
                                  )}
                                </td>
                                {isOwner && showBp && (
                                  <td className="py-2.5 px-3 text-center bg-amber-50/70 font-mono font-bold tracking-widest text-amber-900">
                                    {bpInfo?.bp_code || '—'}
                                  </td>
                                )}
                                {isOwner && (
                                  <td className="no-print py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                                    <button
                                      type="button"
                                      onClick={() => void openHistory(item)}
                                      className="text-slate-500 hover:text-navy-900 cursor-pointer"
                                      title="View complete rate history"
                                    >
                                      <History className="w-4 h-4 inline" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openEditItem(item)}
                                      className="text-navy-800 hover:text-navy-950 cursor-pointer"
                                      title="Edit item / update rate"
                                    >
                                      <Edit3 className="w-4 h-4 inline" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteItem(item)}
                                      className="text-red-600 hover:text-red-800 cursor-pointer"
                                      title="Remove item"
                                    >
                                      <Trash2 className="w-4 h-4 inline" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Card View (screen only; Print/PDF uses table above) */}
                    <div className="no-print md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg">
                      {catItems.map((item) => {
                        const meta = parseRateMeta(item.sub_size, item.rate_unit);
                        const isEditingInline = inlineEditId === item.id;

                        return (
                          <div key={item.id} className="p-3 space-y-2 bg-white">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-navy-900 text-sm">
                                  {item.item_name}
                                </div>
                                <div className="text-xs text-slate-500">
                                  {[meta.brand, meta.size, meta.unit].filter(Boolean).join(' · ')}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-extrabold text-navy-900 text-base">
                                  {formatCurrency(item.new_rate)}
                                </div>
                                {Number(item.old_rate) > 0 && (
                                  <div className="text-[11px] text-slate-400">
                                    Prev: {formatCurrency(item.old_rate)}
                                  </div>
                                )}
                              </div>
                            </div>

                            {isEditingInline && isOwner && (
                              <div className="flex items-center gap-2 pt-1">
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={inlineNewRate}
                                  onChange={(e) => setInlineNewRate(e.target.value)}
                                  className="flex-1 rounded-lg border border-navy-800 px-3 py-1.5 text-sm font-bold"
                                  placeholder="New rate"
                                />
                                <button
                                  type="button"
                                  disabled={savingInline}
                                  onClick={() => void handleQuickRateSave(item)}
                                  className="px-3 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-bold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInlineEditId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}

                            {isOwner && !isEditingInline && (
                              <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInlineEditId(item.id);
                                    setInlineNewRate(String(item.new_rate));
                                  }}
                                  className="px-2.5 py-1 rounded bg-gold-100 text-navy-900 text-xs font-semibold cursor-pointer"
                                >
                                  Update Rate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void openHistory(item)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                                >
                                  <History className="w-3.5 h-3.5" />
                                  History
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditItem(item)}
                                  className="p-1.5 rounded bg-slate-100 text-navy-900 cursor-pointer"
                                  title="Edit"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteItem(item)}
                                  className="p-1.5 rounded bg-red-50 text-red-600 cursor-pointer"
                                  title="Delete"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            );
          })
        )}
      </div>

      {/* ADD / EDIT RATE LIST ITEM MODAL */}
      {itemModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between rounded-t-2xl">
              <h2 className="font-bold text-lg">
                {editingItem ? 'Edit / Update Rate List Item' : 'Add Rate List Item'}
              </h2>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveItem(e)} className="p-6 space-y-4">
              <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-600">
                Standalone Rate List entry — does <strong>not</strong> affect Inventory stock, purchases, sales, FIFO, or Profit &amp; Loss.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Section *
                  </label>
                  <select
                    required
                    value={fCategoryId}
                    onChange={(e) => setFCategoryId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code}. ` : ''}
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Product / Item Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={fItemName}
                    onChange={(e) => setFItemName(e.target.value)}
                    placeholder="e.g., Shell Helix HX5 15W-40 / Service Tyre"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Brand (Optional)
                  </label>
                  <input
                    type="text"
                    value={fBrand}
                    onChange={(e) => setFBrand(e.target.value)}
                    placeholder="e.g., Shell, Havoline, Servis, Panther"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Size / Quantity (Optional)
                  </label>
                  <input
                    type="text"
                    list="rate-size-suggestions"
                    value={fSize}
                    onChange={(e) => setFSize(e.target.value)}
                    placeholder="e.g., 700ml, 1L, 4L, 2.50-18, 500g"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <datalist id="rate-size-suggestions">
                    {(categories.find((c) => c.id === fCategoryId)?.sub_sizes ?? []).map((sz) => (
                      <option key={sz} value={sz} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit *
                  </label>
                  <select
                    value={fUnit}
                    onChange={(e) => setFUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {RATE_UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingItem ? 'New / Current Rate (Rs) *' : 'Current Rate (Rs) *'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={fNewRate}
                    onChange={(e) => setFNewRate(e.target.value)}
                    placeholder="Enter rate"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-navy-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Previous / Old Rate (Rs)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={fOldRate}
                    onChange={(e) => setFOldRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  {editingItem && (
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Updating Current Rate automatically archives {formatCurrency(editingItem.new_rate)} in Rate History.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Effective Date
                  </label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingItem}
                  className="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingItem ? 'Saving...' : editingItem ? 'Update Rate' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD CUSTOM SECTION MODAL */}
      {catModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-bold">Add Rate List Section</h3>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleAddCategory(e)} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Section Code (optional, e.g. G)
                </label>
                <input
                  type="text"
                  value={newCatCode}
                  onChange={(e) => setNewCatCode(e.target.value)}
                  placeholder="G"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Section Name *
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g., Filters & Belts"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sizes (comma-separated, optional)
                </label>
                <input
                  type="text"
                  value={newCatSubSizes}
                  onChange={(e) => setNewCatSubSizes(e.target.value)}
                  placeholder="e.g., Small, Medium, Large"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
                >
                  Create Section
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COMPLETE RATE HISTORY MODAL */}
      {historyItem && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-bold truncate">Rate History — {historyItem.item_name}</h3>
                <p className="text-xs text-gold-400">
                  {(() => {
                    const meta = parseRateMeta(historyItem.sub_size, historyItem.rate_unit);
                    return [meta.brand, meta.size, meta.unit].filter(Boolean).join(' · ');
                  })()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryItem(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Latest / Current Rate Highlight */}
              <div className="bg-gold-100 border border-gold-500/40 rounded-xl p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-navy-800">
                    Current / Latest Rate
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Updated: {formatDateTimeDisplay(historyItem.effective_date, historyItem.updated_at)}
                  </div>
                </div>
                <div className="text-2xl font-extrabold text-navy-900">
                  {formatCurrency(historyItem.new_rate)}
                </div>
              </div>

              {historyLoading ? (
                <p className="text-sm text-slate-500 text-center py-6">Loading history...</p>
              ) : historyRows.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  No rate updates logged yet. Future rate changes will appear here automatically.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">Date &amp; Time</th>
                        <th className="py-2.5 px-3 text-right">Old Rate</th>
                        <th className="py-2.5 px-3 text-right">New Rate</th>
                        <th className="py-2.5 px-3 text-right">Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyRows.map((h) => {
                        const diff = Number(h.new_rate) - Number(h.old_rate);
                        return (
                          <tr key={h.id}>
                            <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap">
                              {formatDateTimeDisplay(h.rate_date, h.created_at)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-500">
                              {formatCurrency(h.old_rate)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-navy-900">
                              {formatCurrency(h.new_rate)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-xs font-semibold whitespace-nowrap">
                              {diff > 0 ? (
                                <span className="inline-flex items-center gap-0.5 text-red-700">
                                  <ArrowUpRight className="w-3.5 h-3.5" />+
                                  {formatCurrency(diff)}
                                </span>
                              ) : diff < 0 ? (
                                <span className="inline-flex items-center gap-0.5 text-emerald-700">
                                  <ArrowDownRight className="w-3.5 h-3.5" />
                                  {formatCurrency(diff)}
                                </span>
                              ) : (
                                <span className="text-slate-400">Initial</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

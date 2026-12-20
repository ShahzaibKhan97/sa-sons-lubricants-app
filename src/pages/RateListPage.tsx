import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  History,
  Lock,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, isValidManualBpCode } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables, TablesUpdate } from '../types/database';

type RateCategory = Tables<'rate_list_categories'>;
type RateItem = Tables<'rate_list_items'>;
type RateHistory = Tables<'rate_list_price_history'>;
type ProductRow = Tables<'products'>;

interface BpEntry {
  bp_mode: 'auto' | 'manual';
  bp_code: string | null;
}

const RATE_UNITS: Array<'Per Litre' | 'Per KG' | 'Per Piece'> = ['Per Litre', 'Per KG', 'Per Piece'];

export const RateListPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [search, setSearch] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [activeSubSize, setActiveSubSize] = useState<string>('all');

  // B.P is strictly owner-only and hidden by default
  const [showBp, setShowBp] = useState(false);
  const [bpMap, setBpMap] = useState<Record<string, BpEntry>>({});

  const [categories, setCategories] = useState<RateCategory[]>([]);
  const [items, setItems] = useState<RateItem[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Quick inline rate edit
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlineNewRate, setInlineNewRate] = useState('');

  // Add/Edit item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RateItem | null>(null);
  const [fCategoryId, setFCategoryId] = useState('');
  const [fSubSize, setFSubSize] = useState('');
  const [fItemName, setFItemName] = useState('');
  const [fRateUnit, setFRateUnit] = useState<'Per Litre' | 'Per KG' | 'Per Piece'>('Per Litre');
  const [fOldRate, setFOldRate] = useState('0');
  const [fNewRate, setFNewRate] = useState('0');
  const [fProductId, setFProductId] = useState('');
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

  const loadData = async () => {
    if (!shop) return;
    setLoading(true);

    const [catRes, itemRes, prodRes] = await Promise.all([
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
      supabase
        .from('products')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
    ]);

    setCategories(catRes.data ?? []);
    setItems(itemRes.data ?? []);
    setProducts(prodRes.data ?? []);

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
    if (activeSubSize !== 'all' && (item.sub_size || '') !== activeSubSize) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const catName = categories.find((c) => c.id === item.category_id)?.name ?? '';
    return (
      item.item_name.toLowerCase().includes(q) ||
      (item.sub_size ?? '').toLowerCase().includes(q) ||
      item.rate_unit.toLowerCase().includes(q) ||
      catName.toLowerCase().includes(q)
    );
  };

  const openAddItem = (presetCategoryId?: string, presetSubSize?: string) => {
    setEditingItem(null);
    const catId = presetCategoryId || (activeCategoryId !== 'all' ? activeCategoryId : categories[0]?.id ?? '');
    setFCategoryId(catId);
    setFSubSize(presetSubSize || (activeSubSize !== 'all' ? activeSubSize : ''));
    setFItemName('');
    const selectedCat = categories.find((c) => c.id === catId);
    setFRateUnit(selectedCat?.name === 'KG Items' ? 'Per KG' : selectedCat?.name.includes('Filter') ? 'Per Piece' : 'Per Litre');
    setFOldRate('0');
    setFNewRate('0');
    setFProductId('');
    setFBpMode('auto');
    setFBpManualCode('');
    setItemModalOpen(true);
  };

  const openEditItem = (item: RateItem) => {
    setEditingItem(item);
    setFCategoryId(item.category_id);
    setFSubSize(item.sub_size ?? '');
    setFItemName(item.item_name);
    setFRateUnit(item.rate_unit as 'Per Litre' | 'Per KG' | 'Per Piece');
    setFOldRate(String(item.old_rate));
    setFNewRate(String(item.new_rate));
    setFProductId(item.product_id ?? '');
    const bp = bpMap[item.id];
    setFBpMode(bp?.bp_mode ?? 'auto');
    setFBpManualCode(bp?.bp_mode === 'manual' ? bp.bp_code ?? '' : '');
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !fItemName.trim() || !fCategoryId) return;
    setFeedback(null);

    const upperBp = fBpManualCode.trim().toUpperCase();
    if (isOwner && fBpMode === 'manual' && !isValidManualBpCode(upperBp)) {
      setFeedback({
        type: 'error',
        text: 'Manual B.P code must use only letters L, U, B, R, I, C, A, N, T, S (and optional decimal point).',
      });
      return;
    }

    setSavingItem(true);

    const newRateNum = Number(fNewRate || 0);
    const oldRateNum = Number(fOldRate || 0);

    let savedId = editingItem?.id ?? null;

    if (editingItem) {
      // If New Rate changed, DB trigger shifts previous New Rate into Old Rate automatically unless Old Rate was manually changed
      const updatePayload: TablesUpdate<'rate_list_items'> = {
        category_id: fCategoryId,
        sub_size: fSubSize.trim() || null,
        item_name: fItemName.trim(),
        rate_unit: fRateUnit,
        new_rate: newRateNum,
        effective_date: selectedDate,
        product_id: fProductId || null,
      };
      if (oldRateNum !== editingItem.old_rate) {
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
    } else {
      const { data: inserted, error } = await supabase
        .from('rate_list_items')
        .insert({
          shop_id: shop.id,
          category_id: fCategoryId,
          sub_size: fSubSize.trim() || null,
          item_name: fItemName.trim(),
          rate_unit: fRateUnit,
          old_rate: oldRateNum,
          new_rate: newRateNum,
          effective_date: selectedDate,
          product_id: fProductId || null,
        })
        .select('id')
        .single();

      if (error || !inserted) {
        setFeedback({ type: 'error', text: error?.message ?? 'Failed to add Rate List item.' });
        setSavingItem(false);
        return;
      }
      savedId = inserted.id;
    }

    if (isOwner && savedId) {
      const { error: bpErr } = await supabase.from('rate_list_bp_secrets').upsert(
        {
          rate_list_item_id: savedId,
          shop_id: shop.id,
          bp_mode: fBpMode,
          bp_manual_code: fBpMode === 'manual' ? upperBp || null : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'rate_list_item_id' }
      );
      if (bpErr) {
        setFeedback({ type: 'error', text: bpErr.message });
        setSavingItem(false);
        return;
      }
    }

    setItemModalOpen(false);
    setSavingItem(false);
    setFeedback({
      type: 'success',
      text: editingItem
        ? 'Rate List item updated (previous New Rate shifted to Old Rate). Sales billing prices remain unaffected.'
        : 'Rate List item added.',
    });
    await loadData();
  };

  const handleQuickRateSave = async (item: RateItem) => {
    const nextRate = Number(inlineNewRate);
    if (!Number.isFinite(nextRate) || nextRate < 0) return;

    const { error } = await supabase
      .from('rate_list_items')
      .update({
        new_rate: nextRate,
        effective_date: selectedDate,
      })
      .eq('id', item.id);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setInlineEditId(null);
      setFeedback({
        type: 'success',
        text: `Updated "${item.item_name}": Old Rate = ${formatCurrency(item.new_rate)}, New Rate = ${formatCurrency(nextRate)}.`,
      });
      await loadData();
    }
  };

  const handleDeleteItem = async (item: RateItem) => {
    if (!window.confirm(`Remove "${item.item_name}" from Rate List?`)) return;
    const { error } = await supabase.from('rate_list_items').delete().eq('id', item.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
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
    const { data } = await supabase
      .from('rate_list_price_history')
      .select('*')
      .eq('rate_list_item_id', item.id)
      .order('created_at', { ascending: false })
      .limit(50);
    setHistoryRows(data ?? []);
  };

  // Build customer-safe WhatsApp summary (NEVER includes B.P!)
  const whatsAppRateSummary = useMemo(() => {
    const lines = [
      `*S A & Sons Lubricants*`,
      `*RATE LIST* (${formatDateDisplay(selectedDate)})`,
      ``,
    ];
    for (const cat of filteredCategories) {
      const catItems = items.filter((i) => i.category_id === cat.id && matchesSearchAndSubSize(i));
      if (catItems.length === 0) continue;
      lines.push(`*${cat.code ? `${cat.code}. ` : ''}${cat.name}*`);
      for (const it of catItems) {
        const sizePart = it.sub_size ? ` (${it.sub_size})` : '';
        lines.push(`- ${it.item_name}${sizePart}: ${formatCurrency(it.new_rate)} ${it.rate_unit}`);
      }
      lines.push('');
    }
    return lines.join('\n').trim();
  }, [filteredCategories, items, selectedDate, search, activeSubSize]);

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
            Standalone Rate List with Old/New rates, manual date selection, and private owner B.P codewords.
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
                Add Category
              </button>
              <button
                type="button"
                onClick={() => openAddItem()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-navy-900 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4 text-gold-400" />
                Add Item
              </button>
            </>
          )}
        </div>
      </div>

      {/* Controls: Manual Date Picker, Search & Category Filter */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-gold-600" />
              Rate List Date (Manual Selection)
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
              Search Rate List
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by item name, size (700ml, 1L, 4L...), unit, or category..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Section Tabs A-F + Custom */}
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
            All Sections
          </button>
          {categories.map((c) => (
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
              {c.name}
            </button>
          ))}
        </div>

        {/* Sub-size pills when category defines them (e.g. Packing Oil / Loose Oil) */}
        {activeCategory && activeCategory.sub_sizes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">Pack Sizes:</span>
            <button
              type="button"
              onClick={() => setActiveSubSize('all')}
              className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                activeSubSize === 'all' ? 'bg-gold-500 text-navy-950 font-bold' : 'bg-slate-100 text-slate-700'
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
                  activeSubSize === sz ? 'bg-gold-500 text-navy-950 font-bold' : 'bg-slate-100 text-slate-700'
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
            <strong>Private Owner Mode:</strong> The <code>B.P</code> column is currently visible (Auto weighted-average from posted purchases or Manual codeword). Hide <code>B.P</code> before printing or exporting a customer copy. WhatsApp sharing never includes <code>B.P</code>.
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

      {/* PRINTABLE / EXPORTABLE RATE LIST DOCUMENT */}
      <div
        ref={printRef}
        className="printable-doc bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-6"
      >
        <BusinessHeader
          shop={shop}
          logoUrl={logoUrl}
          documentTitle="RATE LIST"
          documentMeta={`Date: ${formatDateDisplay(selectedDate)}`}
        />

        {loading ? (
          <div className="py-10 text-center text-slate-500 text-sm">Loading Rate List...</div>
        ) : (
          filteredCategories.map((cat) => {
            const catItems = items.filter((i) => i.category_id === cat.id && matchesSearchAndSubSize(i));
            return (
              <section key={cat.id} className="space-y-2">
                <div className="flex items-center justify-between bg-navy-900 text-white px-3.5 py-2 rounded-lg">
                  <div className="font-bold text-sm flex items-center gap-2">
                    <span className="text-gold-400">
                      {cat.code ? `${cat.code}.` : '•'}
                    </span>
                    <span>{cat.name}</span>
                    {cat.sub_sizes.length > 0 && (
                      <span className="text-[11px] font-normal text-slate-300 hidden sm:inline">
                        ({cat.sub_sizes.join(' · ')})
                      </span>
                    )}
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => openAddItem(cat.id)}
                      className="no-print text-xs font-semibold text-gold-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add to {cat.name}
                    </button>
                  )}
                </div>

                {catItems.length === 0 ? (
                  <p className="text-xs text-slate-400 px-2 py-2">
                    No items in {cat.name} matching current filters.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-100 text-navy-900 text-xs uppercase border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-left">Item Name</th>
                          <th className="py-2.5 px-3 text-left">Pack / Size</th>
                          <th className="py-2.5 px-3 text-right">Old Rate</th>
                          <th className="py-2.5 px-3 text-right">New Rate</th>
                          <th className="py-2.5 px-3 text-left">Unit</th>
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
                          const bpInfo = bpMap[item.id];
                          const isEditingInline = inlineEditId === item.id;

                          return (
                            <tr key={item.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-semibold text-navy-900">
                                {item.item_name}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {item.sub_size || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-500">
                                {formatCurrency(item.old_rate)}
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
                                    className={isOwner ? 'cursor-pointer hover:underline decoration-gold-500' : ''}
                                    title={isOwner ? 'Click to update New Rate (auto-shifts to Old Rate)' : undefined}
                                  >
                                    {formatCurrency(item.new_rate)}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700">{item.rate_unit}</td>
                              {isOwner && showBp && (
                                <td className="py-2.5 px-3 text-center bg-amber-50/70 font-mono font-bold tracking-widest text-amber-900">
                                  {bpInfo?.bp_code || '—'}
                                  <span className="no-print block text-[9px] font-sans font-normal tracking-normal text-amber-700 uppercase">
                                    {bpInfo?.bp_mode || 'auto'}
                                  </span>
                                </td>
                              )}
                              {isOwner && (
                                <td className="no-print py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                                  <button
                                    type="button"
                                    onClick={() => void openHistory(item)}
                                    className="text-slate-500 hover:text-navy-900 cursor-pointer"
                                    title="Price history"
                                  >
                                    <History className="w-4 h-4 inline" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditItem(item)}
                                    className="text-navy-800 hover:text-navy-950 cursor-pointer"
                                    title="Edit item & B.P mode"
                                  >
                                    <Edit3 className="w-4 h-4 inline" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteItem(item)}
                                    className="text-red-600 hover:text-red-800 cursor-pointer"
                                    title="Delete item"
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
                {editingItem ? 'Edit Rate List Item' : 'Add Rate List Item'}
              </h2>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveItem} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Section / Category *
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

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Pack / Sub-Size
                  </label>
                  <input
                    type="text"
                    list="subsize-suggestions"
                    value={fSubSize}
                    onChange={(e) => setFSubSize(e.target.value)}
                    placeholder="e.g., 700ml, 1L, 3L, 4L, 10L"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <datalist id="subsize-suggestions">
                    {(categories.find((c) => c.id === fCategoryId)?.sub_sizes ?? []).map((sz) => (
                      <option key={sz} value={sz} />
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Item Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={fItemName}
                    onChange={(e) => setFItemName(e.target.value)}
                    placeholder="e.g., Shell Helix HX5 15W-40"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Unit *</label>
                  <select
                    value={fRateUnit}
                    onChange={(e) => setFRateUnit(e.target.value as typeof fRateUnit)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {RATE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Link Product (for Auto B.P)
                  </label>
                  <SearchableSelect
                    value={fProductId}
                    onChange={setFProductId}
                    options={[
                      { value: '', label: 'Not linked' },
                      ...products.map((p) => ({
                        value: p.id,
                        label: `${p.name}${p.packaging_size ? ` (${p.packaging_size})` : ''}`,
                      })),
                    ]}
                    placeholder="Search product to link..."
                    emptyText="No products found"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Old Rate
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
                      Changing New Rate automatically moves {formatCurrency(editingItem.new_rate)} to Old Rate.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    New Rate *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={fNewRate}
                    onChange={(e) => setFNewRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                {/* Owner-only Private B.P Settings */}
                {isOwner && (
                  <div className="sm:col-span-2 bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-900">
                        Private B.P Configuration (Owner Only)
                      </span>
                      <span className="text-[11px] text-amber-800 font-mono">
                        L=1 U=2 B=3 R=4 I=5 C=6 A=7 N=8 T=9 S=0
                      </span>
                    </div>

                    <div className="flex gap-4 text-sm">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="bpMode"
                          checked={fBpMode === 'auto'}
                          onChange={() => setFBpMode('auto')}
                        />
                        <span>
                          <strong>AUTO</strong> (Weighted Avg from Purchases)
                        </span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="bpMode"
                          checked={fBpMode === 'manual'}
                          onChange={() => setFBpMode('manual')}
                        />
                        <span>
                          <strong>MANUAL</strong> (Protected Codeword)
                        </span>
                      </label>
                    </div>

                    {fBpMode === 'manual' ? (
                      <div>
                        <label className="block text-xs font-medium text-amber-900 mb-1">
                          Manual B.P Codeword (Letters L,U,B,R,I,C,A,N,T,S and &apos;.&apos; only)
                        </label>
                        <input
                          type="text"
                          value={fBpManualCode}
                          onChange={(e) => setFBpManualCode(e.target.value.toUpperCase())}
                          placeholder="e.g., LUIS or RNU.I"
                          className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-mono uppercase tracking-wider"
                        />
                      </div>
                    ) : (
                      <p className="text-xs text-amber-800">
                        Auto mode encodes <code>Total Purchase Cost / Total Purchased Quantity</code> from posted purchases for the linked product.
                      </p>
                    )}
                  </div>
                )}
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
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingItem ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD CUSTOM CATEGORY MODAL */}
      {catModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-bold">Add Rate List Category</h3>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddCategory} className="p-5 space-y-3">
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
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g., Gear Oil / Grease"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sub-sizes (comma-separated, optional)
                </label>
                <input
                  type="text"
                  value={newCatSubSizes}
                  onChange={(e) => setNewCatSubSizes(e.target.value)}
                  placeholder="e.g., 500g, 1KG, 5KG"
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
                  Create Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRICE HISTORY MODAL */}
      {historyItem && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[80vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold">Rate History: {historyItem.item_name}</h3>
                <p className="text-xs text-gold-400">{historyItem.rate_unit}</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryItem(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              {historyRows.length === 0 ? (
                <p className="text-sm text-slate-500">No rate changes logged yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-3">Rate Date</th>
                      <th className="py-2 pr-3 text-right">Old Rate</th>
                      <th className="py-2 text-right">New Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyRows.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-3">{formatDateDisplay(h.rate_date)}</td>
                        <td className="py-2 pr-3 text-right text-slate-500">
                          {formatCurrency(h.old_rate)}
                        </td>
                        <td className="py-2 text-right font-semibold text-navy-900">
                          {formatCurrency(h.new_rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

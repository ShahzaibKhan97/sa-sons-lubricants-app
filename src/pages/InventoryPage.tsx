import React, { useEffect, useMemo, useState } from 'react';
import { Boxes, History, Printer, Search, SlidersHorizontal, X } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { useAuth } from '../context/AuthContext';
import { formatDateDisplay, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;
type MovementRow = Tables<'stock_movements'>;

export const InventoryPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const [items, setItems] = useState<StockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'out' | 'low' | 'in'>('all');

  // Movement history modal
  const [historyProduct, setHistoryProduct] = useState<StockRow | null>(null);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Stock adjustment modal (owner only)
  const [adjustProduct, setAdjustProduct] = useState<StockRow | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStock = async () => {
    if (!shop) return;
    setLoading(true);
    const { data } = await supabase
      .from('v_product_stock')
      .select('*')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .order('name', { ascending: true });
    setItems(data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadStock();
  }, [shop?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'out' && !item.is_out_of_stock) return false;
      if (statusFilter === 'low' && (item.is_out_of_stock || !item.is_low_stock)) return false;
      if (statusFilter === 'in' && item.is_out_of_stock) return false;
      if (!q) return true;
      return (
        (item.name ?? '').toLowerCase().includes(q) ||
        (item.brand ?? '').toLowerCase().includes(q) ||
        (item.sku ?? '').toLowerCase().includes(q) ||
        (item.category_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const openHistory = async (item: StockRow) => {
    if (!shop || !item.id) return;
    setHistoryProduct(item);
    setLoadingHistory(true);
    const { data } = await supabase
      .from('stock_movements')
      .select('*')
      .eq('shop_id', shop.id)
      .eq('product_id', item.id)
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100);
    setMovements(data ?? []);
    setLoadingHistory(false);
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !adjustProduct?.id) return;
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      setErrorMsg('Adjustment quantity change must be non-zero (positive to add, negative to deduct).');
      return;
    }

    setSavingAdjust(true);
    setErrorMsg(null);

    const { error } = await supabase.from('stock_movements').insert({
      shop_id: shop.id,
      product_id: adjustProduct.id,
      movement_type: 'adjustment',
      quantity_change: delta,
      notes: adjustNotes.trim() || 'Manual stock adjustment',
    });

    if (error) {
      setErrorMsg(error.message);
    } else {
      setAdjustProduct(null);
      setAdjustDelta('');
      setAdjustNotes('');
      await loadStock();
    }
    setSavingAdjust(false);
  };

  return (
    <div className="space-y-5">
      {/* Print Header */}
      <div className="print-only">
        <BusinessHeader
          shop={shop}
          logoUrl={logoUrl}
          documentTitle="STOCK INVENTORY REPORT"
          documentMeta={`Printed: ${new Date().toLocaleDateString('en-GB')}`}
        />
      </div>

      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Boxes className="w-6 h-6 text-gold-600" />
            Stock Inventory
          </h1>
          <p className="text-sm text-slate-600">
            Real-time inventory synchronized with posted purchases, sales, and reversals.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-navy-900 font-semibold text-sm px-4 py-2 rounded-lg cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Print Stock List
        </button>
      </div>

      {/* Filters */}
      <div className="no-print flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stock by product name, brand, SKU, or category..."
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'out', label: 'OUT OF STOCK' },
            { id: 'low', label: 'Low Stock' },
            { id: 'in', label: 'Available' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-navy-900 text-gold-400'
                  : 'bg-white border border-slate-300 text-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
          {errorMsg}
        </div>
      )}

      {/* Stock Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-3 px-4 text-left">Product</th>
                <th className="py-3 px-3 text-left">Category</th>
                <th className="py-3 px-3 text-right">Opening</th>
                <th className="py-3 px-3 text-right">Current Stock</th>
                <th className="py-3 px-3 text-right">Min Alert</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="no-print py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Loading inventory...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No inventory items found.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const unitLabel = item.base_unit_short_name || item.base_unit_name || '';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-navy-900">{item.name}</div>
                        <div className="text-xs text-slate-500">
                          {[item.brand, item.packaging_size, item.sku].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-700">{item.category_name || '—'}</td>
                      <td className="py-3 px-3 text-right text-slate-600">
                        {formatNumber(item.opening_stock)} {unitLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-navy-900">
                        {formatNumber(item.current_stock)} {unitLabel}
                      </td>
                      <td className="py-3 px-3 text-right text-slate-600">
                        {formatNumber(item.minimum_stock)} {unitLabel}
                      </td>
                      <td className="py-3 px-3 text-center">
                        {item.is_out_of_stock ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">
                            OUT OF STOCK
                          </span>
                        ) : item.is_low_stock ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                            LOW STOCK
                          </span>
                        ) : (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200">
                            IN STOCK
                          </span>
                        )}
                      </td>
                      <td className="no-print py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => void openHistory(item)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:underline cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          History
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustProduct(item);
                              setAdjustDelta('');
                              setAdjustNotes('');
                              setErrorMsg(null);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-gold-600 hover:underline cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Adjust
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Movement History Modal */}
      {historyProduct && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold">Stock Movement History: {historyProduct.name}</h3>
                <p className="text-xs text-gold-400">
                  Current Stock: {formatNumber(historyProduct.current_stock)}{' '}
                  {historyProduct.base_unit_short_name || historyProduct.base_unit_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              {loadingHistory ? (
                <p className="text-sm text-slate-500">Loading stock movements...</p>
              ) : movements.length === 0 ? (
                <p className="text-sm text-slate-500">No stock movements recorded yet (only opening stock).</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3 text-right">Change</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-3 text-xs text-slate-600">
                          {formatDateDisplay(m.movement_date.slice(0, 10))}
                        </td>
                        <td className="py-2 pr-3 capitalize text-xs font-semibold">
                          {m.movement_type.replace('_', ' ')}
                          {m.reversal_of_id && (
                            <span className="ml-1 text-[10px] text-amber-700">(Reversal)</span>
                          )}
                        </td>
                        <td
                          className={`py-2 pr-3 text-right font-bold ${
                            m.quantity_change > 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.quantity_change > 0 ? '+' : ''}
                          {formatNumber(m.quantity_change)}
                        </td>
                        <td className="py-2 text-xs text-slate-600">{m.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Owner Adjustment Modal */}
      {adjustProduct && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-bold">Stock Adjustment: {adjustProduct.name}</h3>
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAdjustment} className="p-5 space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                Current Stock:{' '}
                <strong>
                  {formatNumber(adjustProduct.current_stock)}{' '}
                  {adjustProduct.base_unit_short_name || adjustProduct.base_unit_name}
                </strong>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Quantity Change (+ to add, - to deduct) *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  placeholder="e.g., 5 or -2"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Reason / Notes *
                </label>
                <input
                  type="text"
                  required
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="e.g., Physical stock count correction"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustProduct(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdjust}
                  className="px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingAdjust ? 'Saving...' : 'Record Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

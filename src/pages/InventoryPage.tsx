import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Edit3,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;

export const InventoryPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [products, setProducts] = useState<StockRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'low' | 'out'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit Product Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<StockRow | null>(null);
  const [name, setName] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [salePrice, setSalePrice] = useState('0');
  const [openingStock, setOpeningStock] = useState('0');
  const [minimumStock, setMinimumStock] = useState('5');
  const [saving, setSaving] = useState(false);

  // Manual Stock Update Modal
  const [stockModalProduct, setStockModalProduct] = useState<StockRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'remove' | 'set'>('add');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const loadData = async () => {
    if (!shop) return;
    setLoading(true);
    const [prodRes, unitRes] = await Promise.all([
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase
        .from('units')
        .select('*')
        .eq('shop_id', shop.id)
        .order('name', { ascending: true }),
    ]);
    setProducts(prodRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, [shop?.id]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filterStatus === 'out' && !p.is_out_of_stock) return false;
      if (filterStatus === 'low' && !p.is_out_of_stock && !p.is_low_stock) return false;
      if (!q) return true;
      return (
        (p.name ?? '').toLowerCase().includes(q) ||
        (p.base_unit_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, search, filterStatus]);

  const openAddProduct = () => {
    setEditingProduct(null);
    setName('');
    const litreUnit = units.find((u) => u.short_name?.toLowerCase() === 'l' || u.name.toLowerCase() === 'litre');
    setBaseUnitId(litreUnit?.id ?? units[0]?.id ?? '');
    setPurchasePrice('0');
    setSalePrice('0');
    setOpeningStock('0');
    setMinimumStock('5');
    setFeedback(null);
    setProductModalOpen(true);
  };

  const openEditProduct = (p: StockRow) => {
    setEditingProduct(p);
    setName(p.name ?? '');
    setBaseUnitId(p.base_unit_id ?? '');
    setPurchasePrice(String(p.purchase_price ?? 0));
    setSalePrice(String(p.sale_price ?? 0));
    setOpeningStock(String(p.opening_stock ?? 0));
    setMinimumStock(String(p.minimum_stock ?? 0));
    setFeedback(null);
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    const trimmedName = name.trim();
    if (!trimmedName || !baseUnitId) {
      setFeedback({ type: 'error', text: 'Please enter product name and select a unit.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    const selectedUnit = units.find((u) => u.id === baseUnitId);

    const payload = {
      shop_id: shop.id,
      name: trimmedName,
      base_unit_id: baseUnitId,
      base_unit_name: selectedUnit?.name ?? null,
      purchase_price: Number(purchasePrice || 0),
      sale_price: Number(salePrice || 0),
      opening_stock: Number(openingStock || 0),
      minimum_stock: Number(minimumStock || 0),
      allow_decimal: true,
      is_active: true,
    };

    const res = editingProduct?.id
      ? await supabase.from('products').update(payload).eq('id', editingProduct.id)
      : await supabase.from('products').insert(payload);

    setSaving(false);
    if (res.error) {
      setFeedback({ type: 'error', text: res.error.message });
      return;
    }

    setProductModalOpen(false);
    setFeedback({
      type: 'success',
      text: editingProduct ? `"${trimmedName}" updated.` : `"${trimmedName}" added to inventory.`,
    });
    await loadData();
  };

  const openStockUpdate = (p: StockRow) => {
    setStockModalProduct(p);
    setAdjustMode('add');
    setAdjustQty('');
    setAdjustNotes('');
  };

  const handleSaveStockUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !stockModalProduct?.id) return;
    const qty = Number(adjustQty || 0);
    if (!Number.isFinite(qty) || qty < 0) {
      setFeedback({ type: 'error', text: 'Enter a valid quantity.' });
      return;
    }

    const current = Number(stockModalProduct.current_stock ?? 0);
    let delta = 0;
    if (adjustMode === 'add') delta = qty;
    else if (adjustMode === 'remove') delta = -qty;
    else delta = qty - current;

    if (delta === 0) {
      setStockModalProduct(null);
      return;
    }

    setAdjusting(true);
    const { error } = await supabase.from('stock_movements').insert({
      shop_id: shop.id,
      product_id: stockModalProduct.id,
      movement_type: 'adjustment',
      quantity_change: delta,
      notes: adjustNotes.trim() || `Manual stock update (${adjustMode})`,
    });
    setAdjusting(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setStockModalProduct(null);
    setFeedback({
      type: 'success',
      text: `Stock updated for "${stockModalProduct.name}".`,
    });
    await loadData();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Inventory</h1>
          <p className="text-sm text-slate-600">
            Manage products, purchase/selling rates, available stock, and low-stock alerts.
          </p>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={openAddProduct}
            className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            Add Product
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
          />
        </div>
        <div className="flex gap-2">
          {(['all', 'low', 'out'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                filterStatus === status
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {status === 'all' ? 'All Items' : status === 'low' ? 'Low & Out' : 'Out of Stock'}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Product Name</th>
                <th className="px-4 py-3">Unit</th>
                {isOwner && <th className="px-4 py-3 text-right">Purchase Rate</th>}
                <th className="px-4 py-3 text-right">Selling Rate</th>
                <th className="px-4 py-3 text-right">Available Stock</th>
                <th className="px-4 py-3 text-right">Alert Level</th>
                <th className="px-4 py-3 text-center">Status</th>
                {isOwner && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Loading inventory...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No products found. Click &quot;Add Product&quot; to add one.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const isLitre = p.base_unit_short_name?.toLowerCase() === 'l';
                  const stockVal = Number(p.current_stock ?? 0);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-navy-900">{p.name}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {p.base_unit_name} ({p.base_unit_short_name})
                      </td>
                      {isOwner && (
                        <td className="px-4 py-3 text-right text-slate-700">
                          {formatCurrency(p.purchase_price)}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right font-medium text-navy-900">
                        {formatCurrency(p.sale_price)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-navy-900">
                        <div>
                          {formatNumber(stockVal)} {p.base_unit_short_name}
                        </div>
                        {isLitre && stockVal > 0 && (
                          <div className="text-[11px] font-normal text-slate-500">
                            ({formatNumber(stockVal * 1000, 0)} ml)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">
                        {formatNumber(p.minimum_stock)} {p.base_unit_short_name}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {p.is_out_of_stock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700">
                            <AlertTriangle className="w-3 h-3" />
                            Out of Stock
                          </span>
                        ) : p.is_low_stock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                            <AlertTriangle className="w-3 h-3" />
                            Low Stock
                          </span>
                        ) : (
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
                            In Stock
                          </span>
                        )}
                      </td>
                      {isOwner && (
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openStockUpdate(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold-500/15 hover:bg-gold-500/25 text-navy-900 text-xs font-semibold cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Update Stock
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold">
                <Boxes className="w-4 h-4 text-gold-400" />
                <span>{editingProduct ? 'Edit Product' : 'Add New Product'}</span>
              </div>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveProduct(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Havoline 4T Oil"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Base Unit * (Litre, ML, Piece, KG, etc.)
                </label>
                <select
                  value={baseUnitId}
                  onChange={(e) => setBaseUnitId(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.short_name})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Purchase Rate (Rs)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Selling Rate (Rs)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingProduct ? 'Opening Stock' : 'Available Stock'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={openingStock}
                    onChange={(e) => setOpeningStock(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Min Stock Alert Qty
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={minimumStock}
                    onChange={(e) => setMinimumStock(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Stock Update Modal */}
      {stockModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="font-bold">Update Stock — {stockModalProduct.name}</div>
              <button
                type="button"
                onClick={() => setStockModalProduct(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveStockUpdate(e)} className="p-5 space-y-4">
              <div className="bg-slate-50 rounded-lg p-3 text-sm">
                Current Stock:{' '}
                <strong className="text-navy-900">
                  {formatNumber(stockModalProduct.current_stock)}{' '}
                  {stockModalProduct.base_unit_short_name}
                </strong>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'add', label: '+ Add Stock' },
                    { id: 'remove', label: '- Remove' },
                    { id: 'set', label: '= Set Exact' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAdjustMode(m.id)}
                    className={`py-2 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      adjustMode === m.id
                        ? 'bg-navy-900 text-white border-navy-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantity ({stockModalProduct.base_unit_short_name}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  placeholder="Enter quantity"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reason / Note (Optional)
                </label>
                <input
                  type="text"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="e.g., New drum opened / Physical count"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockModalProduct(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjusting}
                  className="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {adjusting ? 'Updating...' : 'Save Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

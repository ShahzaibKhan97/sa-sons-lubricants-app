import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Edit3,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { computeFifoLedger, type StockBatch } from '../lib/fifoUtils';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { getUnitConversionFactor } from '../lib/profitUtils';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type PartyRow = Tables<'parties'>;

export const InventoryPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [products, setProducts] = useState<StockRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRow[]>([]);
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
  const [openingStock, setOpeningStock] = useState('');
  const [minimumStock, setMinimumStock] = useState('5');
  const [saving, setSaving] = useState(false);

  // Manual Stock Update Modal
  const [stockModalProduct, setStockModalProduct] = useState<StockRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'remove' | 'set'>('add');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustRate, setAdjustRate] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  // FIFO Batches Modal
  const [batchesByProduct, setBatchesByProduct] = useState<Map<string, StockBatch[]>>(new Map());
  const [batchModalProduct, setBatchModalProduct] = useState<StockRow | null>(null);

  // Add Stock Batch Modal
  const [addBatchOpen, setAddBatchOpen] = useState(false);
  const [batchProductId, setBatchProductId] = useState('');
  const [batchQty, setBatchQty] = useState('');
  const [batchUnitId, setBatchUnitId] = useState('');
  const [batchTotalAmount, setBatchTotalAmount] = useState('');
  const [batchRatePerUnit, setBatchRatePerUnit] = useState('');
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchSupplierId, setBatchSupplierId] = useState('');
  const [batchBillNo, setBatchBillNo] = useState('');
  const [batchNotes, setBatchNotes] = useState('');
  const [savingBatch, setSavingBatch] = useState(false);

  const loadData = async () => {
    if (!shop) return;
    setLoading(true);
    const [prodRes, unitRes, convRes, txRes, movRes, supRes] = await Promise.all([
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
      supabase.from('product_unit_conversions').select('*').eq('shop_id', shop.id),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'posted'),
      supabase.from('stock_movements').select('*').eq('shop_id', shop.id),
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['supplier', 'both'])
        .order('name', { ascending: true }),
    ]);
    const prods = prodRes.data ?? [];
    const uList = unitRes.data ?? [];
    const txList = txRes.data ?? [];
    let txItems: Tables<'transaction_items'>[] = [];
    if (txList.length > 0) {
      const { data } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          txList.map((t) => t.id)
        );
      txItems = data ?? [];
    }
    const fifo = computeFifoLedger({
      products: prods,
      units: uList,
      conversions: convRes.data ?? [],
      transactions: txList,
      transactionItems: txItems,
      stockMovements: movRes.data ?? [],
    });

    setProducts(prods);
    setUnits(uList);
    setConversions(convRes.data ?? []);
    setSuppliers(supRes.data ?? []);
    setBatchesByProduct(fifo.batchesByProduct);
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
    setOpeningStock('');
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
    setAdjustRate(String(p.purchase_price ?? 0));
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

    const rateTag =
      adjustMode === 'add' && Number(adjustRate) > 0 ? ` @ Rs ${Number(adjustRate)}` : '';
    const noteText =
      (adjustNotes.trim() || `Manual stock update (${adjustMode})`) + rateTag;

    setAdjusting(true);
    const { error } = await supabase.from('stock_movements').insert({
      shop_id: shop.id,
      product_id: stockModalProduct.id,
      movement_type: 'adjustment',
      quantity_change: delta,
      notes: noteText,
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

  const openAddBatchModal = (preselectProduct?: StockRow) => {
    const p = preselectProduct ?? products[0];
    setBatchProductId(p?.id ?? '');
    setBatchUnitId(p?.base_unit_id ?? '');
    setBatchQty('');
    setBatchTotalAmount('');
    setBatchRatePerUnit('');
    setBatchDate(new Date().toISOString().slice(0, 10));
    setBatchSupplierId('');
    setBatchBillNo('');
    setBatchNotes('');
    setFeedback(null);
    setAddBatchOpen(true);
  };

  const handleSaveAddBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !batchProductId || !batchUnitId) return;
    const qty = Number(batchQty || 0);
    const rate = Number(batchRatePerUnit || 0);
    const total = Number(batchTotalAmount || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFeedback({ type: 'error', text: 'Enter a valid quantity > 0.' });
      return;
    }

    const prod = products.find((p) => p.id === batchProductId);
    const factor = getUnitConversionFactor(prod, batchUnitId, units, conversions);
    const qtyInBase = qty * factor;
    const effectiveTotal = total > 0 ? total : qty * rate;
    const effectiveRatePerUnit = rate > 0 ? rate : qty > 0 ? effectiveTotal / qty : 0;
    const ratePerBase = factor > 0 ? effectiveRatePerUnit / factor : effectiveRatePerUnit;

    setSavingBatch(true);

    if (batchSupplierId) {
      // Create a full posted purchase transaction linked to supplier
      const { data: tx, error: txErr } = await supabase
        .from('business_transactions')
        .insert({
          shop_id: shop.id,
          transaction_type: 'purchase',
          bill_type: 'credit',
          invoice_number: batchBillNo.trim() || 'PENDING',
          party_id: batchSupplierId,
          transaction_date: batchDate,
          subtotal: effectiveTotal,
          discount: 0,
          tax: 0,
          total_amount: effectiveTotal,
          paid_amount: 0,
          notes:
            [batchBillNo.trim() ? `Supplier Bill: ${batchBillNo.trim()}` : '', batchNotes.trim()]
              .filter(Boolean)
              .join(' — ') || null,
          status: 'posted',
        })
        .select('id')
        .single();

      if (txErr || !tx) {
        setSavingBatch(false);
        setFeedback({ type: 'error', text: txErr?.message || 'Failed to save stock batch.' });
        return;
      }

      const { error: itemErr } = await supabase.from('transaction_items').insert({
        transaction_id: tx.id,
        product_id: batchProductId,
        unit_id: batchUnitId,
        quantity: qty,
        unit_price: Number(effectiveRatePerUnit.toFixed(4)),
        line_discount: 0,
        line_total: Number(effectiveTotal.toFixed(2)),
      });

      setSavingBatch(false);
      if (itemErr) {
        setFeedback({ type: 'error', text: itemErr.message });
        return;
      }
    } else {
      // Record standalone FIFO batch movement without overwriting older batch rates
      const noteParts = [
        batchBillNo.trim() ? `Bill #${batchBillNo.trim()}` : '',
        batchNotes.trim() || 'New Stock Batch',
        `@ Rs ${Number(ratePerBase.toFixed(4))}`,
      ].filter(Boolean);

      const { error: movErr } = await supabase.from('stock_movements').insert({
        shop_id: shop.id,
        product_id: batchProductId,
        movement_type: 'adjustment',
        quantity_change: qtyInBase,
        movement_date: `${batchDate}T12:00:00Z`,
        notes: noteParts.join(' — '),
      });

      setSavingBatch(false);
      if (movErr) {
        setFeedback({ type: 'error', text: movErr.message });
        return;
      }
    }

    setAddBatchOpen(false);
    setFeedback({
      type: 'success',
      text: `Added ${formatNumber(qty)} to "${prod?.name}" as a separate FIFO batch (Rs ${formatNumber(ratePerBase)}/${prod?.base_unit_short_name}). Old stock rates remain unchanged.`,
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
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openAddBatchModal()}
              className="inline-flex items-center gap-2 bg-gold-500 hover:bg-gold-600 text-navy-950 text-sm font-bold px-4 py-2.5 rounded-lg transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Stock
            </button>
            <button
              type="button"
              onClick={openAddProduct}
              className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition cursor-pointer"
            >
              <Plus className="w-4 h-4 text-gold-400" />
              Add Product
            </button>
          </div>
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
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setBatchModalProduct(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                            title="View FIFO Batches"
                          >
                            <Layers className="w-3.5 h-3.5 text-gold-400" />
                            Batches
                          </button>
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
                    placeholder="Enter Quantity"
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
                  placeholder="Enter Quantity"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
              </div>

              {adjustMode === 'add' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Purchase Rate for this Batch (Rs / {stockModalProduct.base_unit_short_name})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={adjustRate}
                    onChange={(e) => setAdjustRate(e.target.value)}
                    placeholder="e.g., 150"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                  />
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Creates a new FIFO batch without overwriting older stock rates.
                  </div>
                </div>
              )}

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
      {/* Add Stock Batch Modal */}
      {addBatchOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold">
                <Layers className="w-4 h-4 text-gold-400" />
                <span>Add Stock (New FIFO Purchase Batch)</span>
              </div>
              <button
                type="button"
                onClick={() => setAddBatchOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveAddBatch(e)} className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Name *
                </label>
                <SearchableSelect
                  required
                  value={batchProductId}
                  onChange={(pid) => {
                    setBatchProductId(pid);
                    const p = products.find((x) => x.id === pid);
                    if (p?.base_unit_id) setBatchUnitId(p.base_unit_id);
                  }}
                  placeholder="Search product..."
                  options={products.map((p) => ({
                    value: p.id ?? '',
                    label: p.name ?? '',
                    subLabel: `Stock: ${formatNumber(p.current_stock)} ${p.base_unit_short_name ?? ''}`,
                  }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity Purchased *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    required
                    value={batchQty}
                    onChange={(e) => {
                      const qStr = e.target.value;
                      setBatchQty(qStr);
                      const q = Number(qStr || 0);
                      const t = Number(batchTotalAmount || 0);
                      if (q > 0 && t > 0) {
                        setBatchRatePerUnit(String(Number((t / q).toFixed(4))));
                      } else if (q > 0 && Number(batchRatePerUnit || 0) > 0) {
                        setBatchTotalAmount(String(Number((q * Number(batchRatePerUnit)).toFixed(2))));
                      }
                    }}
                    placeholder="Enter Quantity"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit *
                  </label>
                  <select
                    value={batchUnitId}
                    onChange={(e) => setBatchUnitId(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    {(() => {
                      const p = products.find((x) => x.id === batchProductId);
                      const customIds = new Set(
                        conversions.filter((c) => c.product_id === p?.id).map((c) => c.unit_id)
                      );
                      return units
                        .filter(
                          (u) =>
                            !p ||
                            u.id === p.base_unit_id ||
                            customIds.has(u.id) ||
                            (p.unit_category && u.unit_category === p.unit_category && u.base_factor !== null)
                        )
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.short_name})
                          </option>
                        ));
                    })()}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Total Purchase Amount (Rs)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={batchTotalAmount}
                    onChange={(e) => {
                      const tStr = e.target.value;
                      setBatchTotalAmount(tStr);
                      const q = Number(batchQty || 0);
                      const t = Number(tStr || 0);
                      if (q > 0 && tStr !== '') {
                        setBatchRatePerUnit(String(Number((t / q).toFixed(4))));
                      }
                    }}
                    placeholder="e.g., 30000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Purchase Rate Per Unit (Rs) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={batchRatePerUnit}
                    onChange={(e) => {
                      const rStr = e.target.value;
                      setBatchRatePerUnit(rStr);
                      const q = Number(batchQty || 0);
                      const r = Number(rStr || 0);
                      if (q > 0 && rStr !== '') {
                        setBatchTotalAmount(String(Number((q * r).toFixed(2))));
                      }
                    }}
                    placeholder="Auto or manual"
                    className="w-full px-3 py-2 border border-navy-300 rounded-lg text-sm font-bold text-navy-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Purchase Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={batchDate}
                    onChange={(e) => setBatchDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Purchase Bill # (Optional)
                  </label>
                  <input
                    type="text"
                    value={batchBillNo}
                    onChange={(e) => setBatchBillNo(e.target.value)}
                    placeholder="e.g., INV-102"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier (Optional)
                </label>
                <SearchableSelect
                  value={batchSupplierId}
                  onChange={(val) => setBatchSupplierId(val)}
                  placeholder="Search supplier (optional)..."
                  options={suppliers.map((s) => ({
                    value: s.id,
                    label: s.name,
                    subLabel: s.phone ?? undefined,
                  }))}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  placeholder="e.g., New drum stock at updated rate"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-[11px] text-slate-600">
                Saved as a separate FIFO stock batch. Old stock batches keep their original purchase rates.
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddBatchOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBatch}
                  className="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingBatch ? 'Saving...' : 'Save Stock Batch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FIFO Batches Modal */}
      {batchModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold">
                <Layers className="w-4 h-4 text-gold-400" />
                <span>FIFO Stock Batches — {batchModalProduct.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalProduct(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[75vh] overflow-y-auto">
              <p className="text-xs text-slate-600">
                Oldest batches are consumed first on every sale. Remaining batches keep their own purchase rate.
              </p>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Batch #</th>
                      <th className="px-3 py-2">Purchase Date</th>
                      <th className="px-3 py-2">Reference</th>
                      <th className="px-3 py-2 text-right">Purchased</th>
                      <th className="px-3 py-2 text-right">Remaining</th>
                      <th className="px-3 py-2 text-right">Rate / {batchModalProduct.base_unit_short_name}</th>
                      <th className="px-3 py-2 text-right">Stock Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(batchesByProduct.get(batchModalProduct.id ?? '') ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                          No batches recorded yet.
                        </td>
                      </tr>
                    ) : (
                      (batchesByProduct.get(batchModalProduct.id ?? '') ?? []).map((b) => (
                        <tr key={b.batchId} className={b.remainingQtyBase <= 0 ? 'opacity-50' : ''}>
                          <td className="px-3 py-2 font-bold text-navy-900">{b.batchNumber}</td>
                          <td className="px-3 py-2">{formatDateDisplay(b.purchaseDate)}</td>
                          <td className="px-3 py-2 font-medium text-navy-900">{b.reference}</td>
                          <td className="px-3 py-2 text-right">
                            {formatNumber(b.purchasedQtyBase)} {batchModalProduct.base_unit_short_name}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-700">
                            {formatNumber(b.remainingQtyBase)} {batchModalProduct.base_unit_short_name}
                          </td>
                          <td className="px-3 py-2 text-right">{formatCurrency(b.ratePerBase)}</td>
                          <td className="px-3 py-2 text-right font-bold text-navy-900">
                            {formatCurrency(b.remainingQtyBase * b.ratePerBase)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

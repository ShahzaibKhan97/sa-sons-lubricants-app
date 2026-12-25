import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Plus, RotateCw, Search, X } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DescriptionCell } from '../components/DescriptionCell';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { computeFifoLedger, type StockBatch } from '../lib/fifoUtils';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { getUnitConversionFactor } from '../lib/profitUtils';
import {
  encodeSupplierReturnNotes,
  parseSupplierReturnFromMovement,
  type SupplierReturnRecord,
} from '../lib/returnsUtils';
import { getAttachmentSignedUrl, supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PartyRow = Tables<'parties'>;
type StockProduct = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;

export const SupplierReturnPage: React.FC = () => {
  const { shop, logoUrl, user } = useAuth();
  const receiptRef = useRef<HTMLDivElement>(null);

  const [returns, setReturns] = useState<SupplierReturnRecord[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRow[]>([]);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [purchases, setPurchases] = useState<TxRow[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<TxItemRow[]>([]);
  const [batchesByProduct, setBatchesByProduct] = useState<Map<string, StockBatch[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [originalBillId, setOriginalBillId] = useState('');
  const [originalBillNumber, setOriginalBillNumber] = useState('');
  const [originalPurchaseDate, setOriginalPurchaseDate] = useState('');
  const [productId, setProductId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [returnedQty, setReturnedQty] = useState('');
  const [originalPurchaseRate, setOriginalPurchaseRate] = useState('0');
  const [returnAmount, setReturnAmount] = useState('0');
  const [paymentAdjustment, setPaymentAdjustment] = useState<'reduce_payable' | 'cash_refund'>('reduce_payable');
  const [returnReason, setReturnReason] = useState('');
  const [description, setDescription] = useState('');
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [returnTime, setReturnTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  // View Receipt Modal
  const [viewReturn, setViewReturn] = useState<SupplierReturnRecord | null>(null);
  const [viewImageUrl, setViewImageUrl] = useState<string | null>(null);

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [supRes, prodRes, unitRes, convRes, txRes, movRes] = await Promise.all([
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['supplier', 'both'])
        .order('name', { ascending: true }),
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase.from('units').select('*').eq('shop_id', shop.id).order('name', { ascending: true }),
      supabase.from('product_unit_conversions').select('*').eq('shop_id', shop.id),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'posted')
        .order('transaction_date', { ascending: false }),
      supabase
        .from('stock_movements')
        .select('*')
        .eq('shop_id', shop.id)
        .order('created_at', { ascending: false }),
    ]);

    const txList = txRes.data ?? [];
    let allItems: TxItemRow[] = [];
    if (txList.length > 0) {
      const { data } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          txList.map((t) => t.id)
        );
      allItems = data ?? [];
    }

    const fifo = computeFifoLedger({
      products: prodRes.data ?? [],
      units: unitRes.data ?? [],
      conversions: convRes.data ?? [],
      transactions: txList,
      transactionItems: allItems,
      stockMovements: movRes.data ?? [],
    });

    const parsedReturns: SupplierReturnRecord[] = [];
    for (const m of movRes.data ?? []) {
      const sr = parseSupplierReturnFromMovement(m);
      if (sr) parsedReturns.push(sr);
    }

    setReturns(parsedReturns);
    setSuppliers(supRes.data ?? []);
    setProducts(prodRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setPurchases(txList.filter((t) => t.transaction_type === 'purchase'));
    setPurchaseItems(allItems);
    setBatchesByProduct(fifo.batchesByProduct);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id]);

  const productMap = useMemo(() => {
    const m = new Map<string, StockProduct>();
    for (const p of products) if (p.id) m.set(p.id, p);
    return m;
  }, [products]);

  const unitMap = useMemo(() => {
    const m = new Map<string, UnitRow>();
    for (const u of units) m.set(u.id, u);
    return m;
  }, [units]);

  const supplierMap = useMemo(() => {
    const m = new Map<string, PartyRow>();
    for (const s of suppliers) m.set(s.id, s);
    return m;
  }, [suppliers]);

  const supplierBills = useMemo(() => {
    if (!supplierId) return purchases;
    return purchases.filter((b) => b.party_id === supplierId);
  }, [purchases, supplierId]);

  const productBatches = useMemo(() => {
    if (!productId) return [];
    return (batchesByProduct.get(productId) ?? []).filter((b) => b.remainingQtyBase > 0);
  }, [batchesByProduct, productId]);

  const handleBillSelect = (billId: string) => {
    setOriginalBillId(billId);
    const bill = purchases.find((b) => b.id === billId);
    if (!bill) return;
    setOriginalBillNumber(bill.invoice_number);
    setOriginalPurchaseDate(bill.transaction_date);
    if (bill.party_id) setSupplierId(bill.party_id);

    const bItems = purchaseItems.filter((it) => it.transaction_id === bill.id);
    if (bItems.length > 0) {
      const first = bItems[0];
      setProductId(first.product_id);
      setUnitId(first.unit_id);
      setBatchId(first.id); // Purchase item ID IS the batchId in fifoUtils!
      setReturnedQty('');
      setOriginalPurchaseRate(String(first.unit_price));
      setReturnAmount('');
    }
  };

  const handleProductSelect = (pid: string) => {
    setProductId(pid);
    const p = productMap.get(pid);
    setUnitId(p?.base_unit_id ?? '');
    const pBatches = (batchesByProduct.get(pid) ?? []).filter((b) => b.remainingQtyBase > 0);
    if (pBatches.length > 0) {
      setBatchId(pBatches[0].batchId);
      setOriginalPurchaseRate(String(pBatches[0].ratePerBase));
      setReturnAmount(String(pBatches[0].ratePerBase));
    } else {
      setBatchId('');
      setOriginalPurchaseRate(String(p?.purchase_price ?? 0));
    }
  };

  const handleBatchSelect = (bId: string) => {
    setBatchId(bId);
    const found = (batchesByProduct.get(productId) ?? []).find((b) => b.batchId === bId);
    if (found) {
      setOriginalPurchaseRate(String(found.ratePerBase));
      const q = Number(returnedQty || 0);
      if (q > 0) setReturnAmount(String(Number((q * found.ratePerBase).toFixed(2))));
    }
  };

  const openNewReturn = () => {
    setSupplierId('');
    setOriginalBillId('');
    setOriginalBillNumber('');
    setOriginalPurchaseDate('');
    setProductId('');
    setUnitId('');
    setBatchId('');
    setReturnedQty('');
    setOriginalPurchaseRate('0');
    setReturnAmount('0');
    setPaymentAdjustment('reduce_payable');
    setReturnReason('');
    setDescription('');
    setReturnDate(new Date().toISOString().slice(0, 10));
    setReturnTime(new Date().toTimeString().slice(0, 5));
    setPendingFiles([]);
    setFeedback(null);
    setModalOpen(true);
  };

  const handleSaveReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !supplierId || !productId || !unitId) {
      setFeedback({ type: 'error', text: 'Select supplier, product, and unit.' });
      return;
    }

    const qty = Number(returnedQty || 0);
    const amt = Number(returnAmount || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFeedback({ type: 'error', text: 'Returned quantity must be > 0.' });
      return;
    }

    const prod = productMap.get(productId);
    const factor = getUnitConversionFactor(prod, unitId, units, conversions);
    const qtyBase = qty * factor;
    const selectedBatch = (batchesByProduct.get(productId) ?? []).find(
      (b) => b.batchId === batchId
    );
    if (selectedBatch && qtyBase > selectedBatch.remainingQtyBase + 0.0001) {
      setFeedback({
        type: 'error',
        text: `Batch ${selectedBatch.batchNumber} only has ${formatNumber(selectedBatch.remainingQtyBase)} ${prod?.base_unit_short_name} remaining.`,
      });
      return;
    }

    const supName = supplierMap.get(supplierId)?.name || 'Supplier';
    const retNo = `PRET-${Date.now().toString().slice(-6)}`;
    setSaving(true);

    let attachmentPath: string | null = null;
    if (pendingFiles.length > 0) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: pendingFiles.slice(0, 1),
        recordType: 'transaction',
        recordId: originalBillId || null,
        attachmentType: 'other',
        folder: 'purchases',
        skipMetadataInsert: !originalBillId,
      });
      if (upRes.failed.length > 0) {
        setSaving(false);
        setFeedback({
          type: 'error',
          text: `Image upload failed (${upRes.failed.map((f) => `${f.fileName}: ${f.error}`).join('; ')}). Your return form data has been kept — please retry.`,
        });
        return;
      }
      attachmentPath = upRes.uploadedPaths[0] ?? null;
    }

    const notePayload = encodeSupplierReturnNotes({
      returnNumber: retNo,
      supplierId,
      supplierName: supName,
      originalBillId: originalBillId || null,
      originalBillNumber: originalBillNumber.trim() || 'Manual',
      originalPurchaseDate: originalPurchaseDate || returnDate,
      productId,
      unitId,
      batchId: selectedBatch?.batchId || batchId || `opening-${productId}`,
      batchNumber: selectedBatch?.batchNumber || 'B-001',
      returnedQty: qty,
      returnedQtyBase: qtyBase,
      originalPurchaseRate: Number(originalPurchaseRate || 0),
      returnAmount: amt,
      paymentAdjustment,
      returnReason: returnReason.trim() || 'Supplier return',
      description: description.trim(),
      returnDate,
      returnTime,
      attachmentPath,
    });

    // 1. Deduct stock from exact batch via stock_movements (-qtyBase)
    const { data: insertedMov, error: movErr } = await supabase
      .from('stock_movements')
      .insert({
        shop_id: shop.id,
        product_id: productId,
        movement_type: 'adjustment',
        quantity_change: -qtyBase,
        movement_date: `${returnDate}T${returnTime}:00`,
        notes: notePayload,
      })
      .select()
      .single();

    if (movErr) {
      setSaving(false);
      setFeedback({ type: 'error', text: movErr.message });
      return;
    }

    // 2. Reduce supplier payable balance in party_ledger_entries
    if (amt > 0 && paymentAdjustment === 'reduce_payable') {
      await supabase.from('party_ledger_entries').insert({
        shop_id: shop.id,
        party_id: supplierId,
        entry_type: 'adjustment',
        debit: amt,
        credit: 0,
        entry_date: returnDate,
        entry_time: `${returnTime}:00`,
        description: `Supplier Return ${retNo} (${prod?.name || 'Item'})`,
      });
    }

    // 3. If cash refund received from supplier, add to Cash Book
    if (amt > 0 && paymentAdjustment === 'cash_refund') {
      await supabase.from('cash_book_adjustments').insert({
        shop_id: shop.id,
        entry_direction: 'in',
        amount: amt,
        entry_date: returnDate,
        entry_time: `${returnTime}:00`,
        payment_method: 'cash',
        description: `Supplier Return Cash Refund ${retNo} — ${supName}`,
      });
    }

    setSaving(false);
    setModalOpen(false);
    setFeedback({
      type: 'success',
      text: `Supplier Return ${retNo} saved. Deducted from Batch ${selectedBatch?.batchNumber || 'B-001'}.`,
    });
    await loadAll();
    if (insertedMov) {
      const parsed = parseSupplierReturnFromMovement(insertedMov);
      if (parsed) await openViewReceipt(parsed);
    }
  };

  const openViewReceipt = async (sr: SupplierReturnRecord) => {
    setViewReturn(sr);
    if (sr.attachmentPath) {
      const url = await getAttachmentSignedUrl(sr.attachmentPath, 600);
      setViewImageUrl(url);
    } else {
      setViewImageUrl(null);
    }
  };

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return returns;
    return returns.filter((r) => {
      const pName = productMap.get(r.productId)?.name ?? '';
      return (
        r.returnNumber.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.originalBillNumber.toLowerCase().includes(q) ||
        pName.toLowerCase().includes(q) ||
        r.batchNumber.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [returns, search, productMap]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <RotateCw className="w-6 h-6 text-gold-600" />
            Supplier Return
          </h1>
          <p className="text-sm text-slate-600">
            Return purchased stock to suppliers from the exact original batch and adjust payable balance.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewReturn}
          className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4 text-gold-400" />
          New Supplier Return
        </button>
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

      <div className="bg-white rounded-xl border border-slate-200 p-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search return #, supplier, bill #, product, batch, or notes..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Return #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Orig Bill</th>
                <th className="px-4 py-3">Product &amp; Batch</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Return Amount</th>
                <th className="px-4 py-3">Description / Reason</th>
                <th className="px-4 py-3 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Loading supplier returns...
                  </td>
                </tr>
              ) : filteredReturns.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No supplier returns recorded yet.
                  </td>
                </tr>
              ) : (
                filteredReturns.map((r) => {
                  const prod = productMap.get(r.productId);
                  const unit = unitMap.get(r.unitId);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-bold text-navy-900">{r.returnNumber}</td>
                      <td className="px-4 py-3 text-slate-600">{formatDateDisplay(r.returnDate)}</td>
                      <td className="px-4 py-3 font-medium">{r.supplierName}</td>
                      <td className="px-4 py-3 text-xs font-mono">{r.originalBillNumber}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-navy-900">{prod?.name || 'Product'}</div>
                        <div className="text-[11px] text-gold-600 font-bold">
                          Batch {r.batchNumber} (Rate: {formatCurrency(r.originalPurchaseRate)})
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {formatNumber(r.returnedQty)} {unit?.short_name || ''}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-700">
                        {formatCurrency(r.returnAmount)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <DescriptionCell text={r.description || r.returnReason} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openViewReceipt(r)}
                          className="px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 inline mr-1" />
                          Receipt
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Supplier Return Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="font-bold">New Supplier Return</div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveReturn(e)} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier (Searchable) *
                  </label>
                  <SearchableSelect
                    required
                    value={supplierId}
                    onChange={setSupplierId}
                    placeholder="Search Supplier"
                    options={suppliers.map((s) => ({
                      value: s.id,
                      label: s.name,
                      subLabel: s.phone ?? undefined,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Original Purchase Bill #
                  </label>
                  <SearchableSelect
                    value={originalBillId}
                    onChange={handleBillSelect}
                    placeholder="Search purchase bill #..."
                    options={supplierBills.map((b) => ({
                      value: b.id,
                      label: `${b.invoice_number} — ${formatCurrency(b.total_amount)}`,
                      subLabel: formatDateDisplay(b.transaction_date),
                    }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Original Bill # (Manual)
                  </label>
                  <input
                    type="text"
                    value={originalBillNumber}
                    onChange={(e) => setOriginalBillNumber(e.target.value)}
                    placeholder="e.g., PUR-0002"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Original Purchase Date
                  </label>
                  <input
                    type="date"
                    value={originalPurchaseDate}
                    onChange={(e) => setOriginalPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Date &amp; Time
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="date"
                      value={returnDate}
                      onChange={(e) => setReturnDate(e.target.value)}
                      className="px-2 py-2 border border-slate-300 rounded-lg text-xs"
                    />
                    <input
                      type="time"
                      value={returnTime}
                      onChange={(e) => setReturnTime(e.target.value)}
                      className="px-2 py-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Product Name (Searchable) *
                  </label>
                  <SearchableSelect
                    required
                    value={productId}
                    onChange={handleProductSelect}
                    placeholder="Search Product"
                    options={products.map((p) => ({
                      value: p.id ?? '',
                      label: p.name ?? '',
                      subLabel: `${formatNumber(p.current_stock)} ${p.base_unit_short_name ?? ''}`,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Original Batch Number (Deducted from exact batch) *
                  </label>
                  <select
                    value={batchId}
                    onChange={(e) => handleBatchSelect(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    {productBatches.length === 0 ? (
                      <option value="">No active batch</option>
                    ) : (
                      productBatches.map((b) => (
                        <option key={b.batchId} value={b.batchId}>
                          {b.batchNumber} · {b.reference} ({formatCurrency(b.ratePerBase)} · Rem: {formatNumber(b.remainingQtyBase)})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Returned Qty *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    required
                    placeholder="Enter Quantity"
                    value={returnedQty}
                    onChange={(e) => {
                      const qStr = e.target.value;
                      setReturnedQty(qStr);
                      const q = Number(qStr || 0);
                      const r = Number(originalPurchaseRate || 0);
                      if (q > 0 && r > 0) setReturnAmount(String(Number((q * r).toFixed(2))));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
                  <select
                    value={unitId}
                    onChange={(e) => setUnitId(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.short_name || u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Orig. Purchase Rate
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={originalPurchaseRate}
                    onChange={(e) => setOriginalPurchaseRate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Amount (Rs) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={returnAmount}
                    onChange={(e) => setReturnAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-emerald-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Adjustment
                  </label>
                  <select
                    value={paymentAdjustment}
                    onChange={(e) =>
                      setPaymentAdjustment(e.target.value as 'reduce_payable' | 'cash_refund')
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="reduce_payable">Reduce Supplier Payable</option>
                    <option value="cash_refund">Cash Refund Received</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Reason
                  </label>
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="e.g., Expired / Damaged drum"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Description
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Additional notes..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <PendingFilePicker
                files={pendingFiles}
                onChange={setPendingFiles}
                label="Upload Return Picture / Proof (Optional)"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Supplier Return'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Supplier Return Receipt Modal */}
      {viewReturn && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Supplier Return Receipt — {viewReturn.returnNumber}</div>
              <button
                type="button"
                onClick={() => setViewReturn(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <DocumentActionsBar
                targetRef={receiptRef}
                fileName={`Supplier-Return-${viewReturn.returnNumber}`}
                recipientName={viewReturn.supplierName}
                directAttachmentPaths={viewReturn.attachmentPath ? [viewReturn.attachmentPath] : []}
                recipientPhone={
                  viewReturn.supplierId
                    ? supplierMap.get(viewReturn.supplierId)?.whatsapp_number ||
                      supplierMap.get(viewReturn.supplierId)?.phone
                    : undefined
                }
                whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Supplier Return*\nReturn #: ${viewReturn.returnNumber}\nSupplier: ${viewReturn.supplierName}\nProduct: ${productMap.get(viewReturn.productId)?.name || 'Item'}\nBatch: ${viewReturn.batchNumber}\nQty: ${formatNumber(viewReturn.returnedQty)} ${unitMap.get(viewReturn.unitId)?.short_name || ''}\nReturn Amount: ${formatCurrency(viewReturn.returnAmount)}`}
              />
              <div ref={receiptRef} className="border border-slate-200 rounded-xl p-5 space-y-3 bg-white">
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle="SUPPLIER RETURN RECEIPT"
                  documentMeta={`Return #: ${viewReturn.returnNumber}`}
                />
                <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 py-3">
                  <div>
                    <div className="text-slate-500">Supplier</div>
                    <div className="font-bold text-navy-900 text-sm">{viewReturn.supplierName}</div>
                    <div>Orig. Bill: {viewReturn.originalBillNumber}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500">Return Date</div>
                    <div className="font-semibold">
                      {formatDateDisplay(viewReturn.returnDate)} · {viewReturn.returnTime}
                    </div>
                    <div>Batch Deducted: <strong>{viewReturn.batchNumber}</strong></div>
                  </div>
                </div>
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Product</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Return Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="px-3 py-2 font-semibold">
                        {productMap.get(viewReturn.productId)?.name || 'Product'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(viewReturn.returnedQty)}{' '}
                        {unitMap.get(viewReturn.unitId)?.short_name || ''}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">
                        {formatCurrency(viewReturn.returnAmount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  <div><strong>Adjustment:</strong> {viewReturn.paymentAdjustment.replace('_', ' ')}</div>
                  <div><strong>Reason:</strong> {viewReturn.returnReason}</div>
                  {viewReturn.description && <div><strong>Description:</strong> {viewReturn.description}</div>}
                </div>
                {viewImageUrl && (
                  <div className="pt-2">
                    <div className="text-xs font-semibold text-slate-600 mb-1">Attached Picture:</div>
                    <img src={viewImageUrl} alt="Return attachment" className="max-h-56 rounded-lg border border-slate-200" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

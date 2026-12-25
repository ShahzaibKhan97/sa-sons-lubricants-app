import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Edit3, Eye, Plus, RotateCcw, Search, X } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DescriptionCell } from '../components/DescriptionCell';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { computeFifoLedger, type FifoSaleItemCost, type StockBatch } from '../lib/fifoUtils';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { getUnitConversionFactor } from '../lib/profitUtils';
import {
  encodeSalesReturnNotes,
  parseSalesReturnFromMovement,
  type SalesReturnRecord,
} from '../lib/returnsUtils';
import { getAttachmentSignedUrl, supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PartyRow = Tables<'parties'>;
type StockProduct = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;

export const SalesReturnPage: React.FC = () => {
  const { shop, logoUrl, user } = useAuth();
  const receiptRef = useRef<HTMLDivElement>(null);

  const [returns, setReturns] = useState<SalesReturnRecord[]>([]);
  const [customers, setCustomers] = useState<PartyRow[]>([]);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [sales, setSales] = useState<TxRow[]>([]);
  const [saleItems, setSaleItems] = useState<TxItemRow[]>([]);
  const [batchesByProduct, setBatchesByProduct] = useState<Map<string, StockBatch[]>>(new Map());
  const [fifoItemCosts, setFifoItemCosts] = useState<Map<string, FifoSaleItemCost>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReturn, setEditingReturn] = useState<SalesReturnRecord | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [originalBillId, setOriginalBillId] = useState('');
  const [originalBillNumber, setOriginalBillNumber] = useState('');
  const [originalSaleDate, setOriginalSaleDate] = useState('');
  const [productId, setProductId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [returnedQty, setReturnedQty] = useState('');
  const [originalSellingPrice, setOriginalSellingPrice] = useState('0');
  const [originalPurchaseCost, setOriginalPurchaseCost] = useState('0');
  const [refundAmount, setRefundAmount] = useState('0');
  const [refundMethod, setRefundMethod] = useState<'cash' | 'credit_adjustment' | 'other'>('cash');
  const [returnReason, setReturnReason] = useState('');
  const [description, setDescription] = useState('');
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [returnTime, setReturnTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  // View Receipt Modal
  const [viewReturn, setViewReturn] = useState<SalesReturnRecord | null>(null);
  const [viewImageUrl, setViewImageUrl] = useState<string | null>(null);

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [custRes, prodRes, unitRes, convRes, txRes, movRes] = await Promise.all([
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['customer', 'both'])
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

    const parsedReturns: SalesReturnRecord[] = [];
    for (const m of movRes.data ?? []) {
      const sr = parseSalesReturnFromMovement(m);
      if (sr) parsedReturns.push(sr);
    }

    setReturns(parsedReturns);
    setCustomers(custRes.data ?? []);
    setProducts(prodRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setSales(txList.filter((t) => t.transaction_type === 'sale'));
    setSaleItems(allItems);
    setBatchesByProduct(fifo.batchesByProduct);
    setFifoItemCosts(fifo.itemCostsById);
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

  const customerMap = useMemo(() => {
    const m = new Map<string, PartyRow>();
    for (const c of customers) m.set(c.id, c);
    return m;
  }, [customers]);

  const customerSales = useMemo(() => {
    if (!customerId) return sales;
    return sales.filter((s) => s.party_id === customerId);
  }, [sales, customerId]);

  const productBatches = useMemo(() => {
    if (!productId) return [];
    return batchesByProduct.get(productId) ?? [];
  }, [batchesByProduct, productId]);

  const handleBillSelect = (billId: string) => {
    setOriginalBillId(billId);
    const bill = sales.find((s) => s.id === billId);
    if (!bill) return;
    setOriginalBillNumber(bill.invoice_number);
    setOriginalSaleDate(bill.transaction_date);
    if (bill.party_id) {
      setCustomerId(bill.party_id);
      setCustomerName(customerMap.get(bill.party_id)?.name ?? bill.customer_name ?? '');
    } else if (bill.customer_name) {
      setCustomerName(bill.customer_name);
    }

    // Default refund method: reduce credit if unpaid credit bill, else cash
    const unpaid = Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount));
    if (bill.bill_type === 'credit' && unpaid > 0) {
      setRefundMethod('credit_adjustment');
    } else {
      setRefundMethod('cash');
    }

    // Auto-select first product from that bill and its consumed FIFO batch
    const bItems = saleItems.filter((it) => it.transaction_id === bill.id);
    if (bItems.length > 0) {
      const firstItem = bItems[0];
      setProductId(firstItem.product_id);
      setUnitId(firstItem.unit_id);
      setReturnedQty('');
      setOriginalSellingPrice(String(firstItem.unit_price));
      setRefundAmount('');

      const fifoCost = fifoItemCosts.get(firstItem.id);
      if (fifoCost && fifoCost.batchesUsed.length > 0) {
        const bUsed = fifoCost.batchesUsed[0];
        setBatchId(bUsed.batchId);
        setOriginalPurchaseCost(String(Number(bUsed.ratePerBase.toFixed(4))));
      } else {
        setOriginalPurchaseCost(String(firstItem.cost_price || 0));
      }
    }
  };

  const handleProductSelect = (pid: string) => {
    setProductId(pid);
    const p = productMap.get(pid);
    setUnitId(p?.base_unit_id ?? '');

    // If an original bill is selected and contains this product, pull its exact batch & prices
    if (originalBillId) {
      const matchingItem = saleItems.find(
        (it) => it.transaction_id === originalBillId && it.product_id === pid
      );
      if (matchingItem) {
        setUnitId(matchingItem.unit_id);
        setOriginalSellingPrice(String(matchingItem.unit_price));
        const fifoCost = fifoItemCosts.get(matchingItem.id);
        if (fifoCost && fifoCost.batchesUsed.length > 0) {
          setBatchId(fifoCost.batchesUsed[0].batchId);
          setOriginalPurchaseCost(String(Number(fifoCost.batchesUsed[0].ratePerBase.toFixed(4))));
          return;
        }
      }
    }

    const pBatches = batchesByProduct.get(pid) ?? [];
    if (pBatches.length > 0) {
      setBatchId(pBatches[0].batchId);
      setOriginalPurchaseCost(String(pBatches[0].ratePerBase));
    } else {
      setBatchId('');
      setOriginalPurchaseCost(String(p?.purchase_price ?? 0));
    }
  };

  const handleBatchSelect = (bId: string) => {
    setBatchId(bId);
    const found = productBatches.find((b) => b.batchId === bId);
    if (found) {
      setOriginalPurchaseCost(String(found.ratePerBase));
    }
  };

  const openNewReturn = () => {
    setEditingReturn(null);
    setCustomerId('');
    setCustomerName('');
    setOriginalBillId('');
    setOriginalBillNumber('');
    setOriginalSaleDate('');
    setProductId('');
    setUnitId('');
    setBatchId('');
    setReturnedQty('');
    setOriginalSellingPrice('0');
    setOriginalPurchaseCost('0');
    setRefundAmount('0');
    setRefundMethod('cash');
    setReturnReason('');
    setDescription('');
    setReturnDate(new Date().toISOString().slice(0, 10));
    setReturnTime(new Date().toTimeString().slice(0, 5));
    setPendingFiles([]);
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditReturn = (sr: SalesReturnRecord) => {
    setEditingReturn(sr);
    setReturnReason(sr.returnReason);
    setDescription(sr.description);
    setModalOpen(true);
  };

  const handleSaveReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;

    if (editingReturn) {
      setSaving(true);
      const updatedPayload = {
        ...editingReturn,
        returnReason: returnReason.trim(),
        description: description.trim(),
      };
      const { error } = await supabase
        .from('stock_movements')
        .update({
          notes: encodeSalesReturnNotes(updatedPayload),
        })
        .eq('id', editingReturn.id);
      setSaving(false);
      if (error) {
        setFeedback({ type: 'error', text: error.message });
        return;
      }
      setModalOpen(false);
      setFeedback({ type: 'success', text: 'Sales return updated.' });
      await loadAll();
      return;
    }

    const qty = Number(returnedQty || 0);
    const refund = Number(refundAmount || 0);
    if (!productId || !unitId || !Number.isFinite(qty) || qty <= 0) {
      setFeedback({ type: 'error', text: 'Select a product, unit, and returned quantity > 0.' });
      return;
    }

    const prod = productMap.get(productId);
    const factor = getUnitConversionFactor(prod, unitId, units, conversions);
    const qtyBase = qty * factor;
    const selectedBatch = productBatches.find((b) => b.batchId === batchId);
    const resolvedCustName =
      (customerId ? customerMap.get(customerId)?.name : null) ||
      customerName.trim() ||
      'Walk-in Customer';
    const retNo = `SRET-${Date.now().toString().slice(-6)}`;

    setSaving(true);

    // Upload optional picture first so its storage path is permanently stored in the return record
    let attachmentPath: string | null = null;
    if (pendingFiles.length > 0) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: pendingFiles.slice(0, 1),
        recordType: 'transaction',
        recordId: originalBillId || null,
        attachmentType: 'other',
        folder: 'sales',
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

    const notePayload = encodeSalesReturnNotes({
      returnNumber: retNo,
      customerId: customerId || null,
      customerName: resolvedCustName,
      originalBillId: originalBillId || null,
      originalBillNumber: originalBillNumber.trim() || 'Manual',
      originalSaleDate: originalSaleDate || returnDate,
      productId,
      unitId,
      batchId: selectedBatch?.batchId || batchId || `opening-${productId}`,
      batchNumber: selectedBatch?.batchNumber || 'B-001',
      returnedQty: qty,
      returnedQtyBase: qtyBase,
      originalSellingPrice: Number(originalSellingPrice || 0),
      originalPurchaseCost: Number(originalPurchaseCost || 0),
      refundAmount: refund,
      refundMethod,
      returnReason: returnReason.trim() || 'Customer return',
      description: description.trim(),
      returnDate,
      returnTime,
      attachmentPath,
    });

    // 1. Add stock back via stock_movements (+qtyBase) so v_product_stock updates immediately
    const { data: insertedMov, error: movErr } = await supabase
      .from('stock_movements')
      .insert({
        shop_id: shop.id,
        product_id: productId,
        movement_type: 'adjustment',
        quantity_change: qtyBase,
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

    // 2. If credit adjustment for a registered customer, reduce customer's outstanding balance
    if (customerId && refund > 0 && refundMethod === 'credit_adjustment') {
      await supabase.from('party_ledger_entries').insert({
        shop_id: shop.id,
        party_id: customerId,
        entry_type: 'adjustment',
        debit: 0,
        credit: refund,
        entry_date: returnDate,
        entry_time: `${returnTime}:00`,
        description: `Sales Return ${retNo} (${prod?.name || 'Item'})`,
      });
    }

    // 3. If cash refund paid, deduct from Cash Book
    if (refund > 0 && (refundMethod === 'cash' || refundMethod === 'other')) {
      await supabase.from('cash_book_adjustments').insert({
        shop_id: shop.id,
        entry_direction: 'out',
        amount: refund,
        entry_date: returnDate,
        entry_time: `${returnTime}:00`,
        payment_method: refundMethod === 'cash' ? 'cash' : 'other',
        description: `Sales Return Refund ${retNo} — ${resolvedCustName}`,
      });
    }

    setSaving(false);
    setModalOpen(false);
    setFeedback({
      type: 'success',
      text: `Sales Return ${retNo} recorded. Stock restored to Batch ${selectedBatch?.batchNumber || 'B-001'}.`,
    });
    await loadAll();
    if (insertedMov) {
      const parsed = parseSalesReturnFromMovement(insertedMov);
      if (parsed) await openViewReceipt(parsed);
    }
  };

  const openViewReceipt = async (sr: SalesReturnRecord) => {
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
        r.customerName.toLowerCase().includes(q) ||
        r.originalBillNumber.toLowerCase().includes(q) ||
        pName.toLowerCase().includes(q) ||
        r.batchNumber.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.returnReason.toLowerCase().includes(q)
      );
    });
  }, [returns, search, productMap]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <RotateCcw className="w-6 h-6 text-gold-600" />
            Sales Return
          </h1>
          <p className="text-sm text-slate-600">
            Record customer returns and restore stock directly to the exact original FIFO batch.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewReturn}
          className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4 text-gold-400" />
          New Sales Return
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
            placeholder="Search return #, customer, bill #, product, batch, or reason..."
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
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Orig Bill</th>
                <th className="px-4 py-3">Product &amp; Batch</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Refund</th>
                <th className="px-4 py-3">Description / Reason</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Loading sales returns...
                  </td>
                </tr>
              ) : filteredReturns.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No sales returns recorded yet.
                  </td>
                </tr>
              ) : (
                filteredReturns.map((r) => {
                  const prod = productMap.get(r.productId);
                  const unit = unitMap.get(r.unitId);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-bold text-navy-900">{r.returnNumber}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateDisplay(r.returnDate)}
                      </td>
                      <td className="px-4 py-3 font-medium">{r.customerName}</td>
                      <td className="px-4 py-3 text-xs font-mono">{r.originalBillNumber}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-navy-900">{prod?.name || 'Product'}</div>
                        <div className="text-[11px] text-gold-600 font-bold">
                          Batch {r.batchNumber} (Cost: {formatCurrency(r.originalPurchaseCost)})
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {formatNumber(r.returnedQty)} {unit?.short_name || ''}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-red-700">
                        {formatCurrency(r.refundAmount)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <DescriptionCell text={r.description || r.returnReason} />
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void openViewReceipt(r)}
                          className="px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 inline mr-1" />
                          Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditReturn(r)}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 inline" />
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="font-bold">
                {editingReturn ? `Edit Sales Return — ${editingReturn.returnNumber}` : 'New Sales Return'}
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveReturn(e)} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {!editingReturn ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Customer (Searchable)
                      </label>
                      <SearchableSelect
                        value={customerId}
                        onChange={(val) => {
                          setCustomerId(val);
                          setCustomerName(customerMap.get(val)?.name ?? '');
                        }}
                        placeholder="Search customer..."
                        options={customers.map((c) => ({
                          value: c.id,
                          label: c.name,
                          subLabel: c.phone ?? undefined,
                        }))}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Original Sale Bill #
                      </label>
                      <SearchableSelect
                        value={originalBillId}
                        onChange={handleBillSelect}
                        placeholder="Search sale bill #..."
                        options={customerSales.map((s) => ({
                          value: s.id,
                          label: `${s.invoice_number} — ${formatCurrency(s.total_amount)}`,
                          subLabel: formatDateDisplay(s.transaction_date),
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
                        placeholder="e.g., SALE-0010"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Original Sale Date
                      </label>
                      <input
                        type="date"
                        value={originalSaleDate}
                        onChange={(e) => setOriginalSaleDate(e.target.value)}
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
                        placeholder="Search product..."
                        options={products.map((p) => ({
                          value: p.id ?? '',
                          label: p.name ?? '',
                          subLabel: `${formatNumber(p.current_stock)} ${p.base_unit_short_name ?? ''}`,
                        }))}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Original Batch Number (Restored to exact batch) *
                      </label>
                      <select
                        value={batchId}
                        onChange={(e) => handleBatchSelect(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      >
                        {productBatches.length === 0 ? (
                          <option value="">Default Batch</option>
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
                          const sp = Number(originalSellingPrice || 0);
                          if (q > 0 && sp > 0) setRefundAmount(String(Number((q * sp).toFixed(2))));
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
                        Orig. Selling Price
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={originalSellingPrice}
                        onChange={(e) => setOriginalSellingPrice(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Orig. Purchase Cost
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={originalPurchaseCost}
                        onChange={(e) => setOriginalPurchaseCost(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Refund Amount (Rs) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-red-700"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Refund Method
                      </label>
                      <select
                        value={refundMethod}
                        onChange={(e) =>
                          setRefundMethod(
                            e.target.value as 'cash' | 'credit_adjustment' | 'other'
                          )
                        }
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      >
                        <option value="cash">Cash Refund</option>
                        <option value="credit_adjustment">Reduce Customer Credit Balance</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Reason
                  </label>
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="e.g., Wrong grade / Damaged seal"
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

              {!editingReturn && (
                <PendingFilePicker
                  files={pendingFiles}
                  onChange={setPendingFiles}
                  label="Upload Return Picture (Optional)"
                />
              )}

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
                  {saving ? 'Saving...' : 'Save Sales Return'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Return Receipt Modal */}
      {viewReturn && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Sales Return Receipt — {viewReturn.returnNumber}</div>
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
                fileName={`Sales-Return-${viewReturn.returnNumber}`}
                recipientName={viewReturn.customerName}
                directAttachmentPaths={viewReturn.attachmentPath ? [viewReturn.attachmentPath] : []}
                recipientPhone={
                  viewReturn.customerId
                    ? customerMap.get(viewReturn.customerId)?.whatsapp_number ||
                      customerMap.get(viewReturn.customerId)?.phone
                    : undefined
                }
                whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Sales Return Receipt*\nReturn #: ${viewReturn.returnNumber}\nCustomer: ${viewReturn.customerName}\nProduct: ${productMap.get(viewReturn.productId)?.name || 'Item'}\nBatch: ${viewReturn.batchNumber}\nQty: ${formatNumber(viewReturn.returnedQty)} ${unitMap.get(viewReturn.unitId)?.short_name || ''}\nRefund: ${formatCurrency(viewReturn.refundAmount)}`}
              />
              <div ref={receiptRef} className="border border-slate-200 rounded-xl p-5 space-y-3 bg-white">
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle="SALES RETURN RECEIPT"
                  documentMeta={`Return #: ${viewReturn.returnNumber}`}
                />
                <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 py-3">
                  <div>
                    <div className="text-slate-500">Customer</div>
                    <div className="font-bold text-navy-900 text-sm">{viewReturn.customerName}</div>
                    <div>Orig. Bill: {viewReturn.originalBillNumber}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500">Return Date</div>
                    <div className="font-semibold">
                      {formatDateDisplay(viewReturn.returnDate)} · {viewReturn.returnTime}
                    </div>
                    <div>Batch Restored: <strong>{viewReturn.batchNumber}</strong></div>
                  </div>
                </div>
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Product</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Refund</th>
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
                      <td className="px-3 py-2 text-right font-bold text-red-700">
                        {formatCurrency(viewReturn.refundAmount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  <div><strong>Method:</strong> {viewReturn.refundMethod.replace('_', ' ')}</div>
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

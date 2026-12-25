import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Edit3, Eye, Plus, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DescriptionCell } from '../components/DescriptionCell';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import {
  getSupplierBillBalanceBreakdown,
  getSupplierCurrentPayable,
} from '../lib/ledgerUtils';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type StockProduct = Tables<'v_product_stock'>;
type PartyRow = Tables<'parties'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type LedgerRow = Tables<'party_ledger_entries'>;

interface DraftLine {
  key: string;
  product_id: string;
  unit_id: string;
  quantity: string;
  unit_price: string;
  line_discount: string;
}

export const PurchasesPage: React.FC = () => {
  const { shop, logoUrl, isOwner, user } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const [purchases, setPurchases] = useState<TxRow[]>([]);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'posted' | 'draft' | 'cancelled'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TxRow | null>(null);
  const [partyId, setPartyId] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txTime, setTxTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [dueDate, setDueDate] = useState('');
  const [discount, setDiscount] = useState('0');
  const [tax, setTax] = useState('0');
  const [paidInput, setPaidInput] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'>('cash');
  const [notes, setNotes] = useState('');
  const [supplierBillNo, setSupplierBillNo] = useState('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);

  const [viewTx, setViewTx] = useState<TxRow | null>(null);
  const [viewItems, setViewItems] = useState<TxItemRow[]>([]);
  const [showUnitPrice, setShowUnitPrice] = useState(true);

  const loadAll = async () => {
    if (!shop || !isOwner) return;
    setLoading(true);
    const [purRes, prodRes, supRes, unitRes, convRes, ledgerRes] = await Promise.all([
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'purchase')
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['supplier', 'both'])
        .order('name', { ascending: true }),
      supabase
        .from('units')
        .select('*')
        .eq('shop_id', shop.id)
        .order('name', { ascending: true }),
      supabase
        .from('product_unit_conversions')
        .select('*')
        .eq('shop_id', shop.id),
      supabase
        .from('party_ledger_entries')
        .select('*')
        .eq('shop_id', shop.id),
    ]);

    setPurchases(purRes.data ?? []);
    setProducts(prodRes.data ?? []);
    setSuppliers(supRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setLedgerEntries(ledgerRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id, isOwner]);

  const supplierMap = useMemo(() => {
    const map = new Map<string, PartyRow>();
    for (const s of suppliers) map.set(s.id, s);
    return map;
  }, [suppliers]);

  const productMap = useMemo(() => {
    const map = new Map<string, StockProduct>();
    for (const p of products) if (p.id) map.set(p.id, p);
    return map;
  }, [products]);

  const unitMap = useMemo(() => {
    const map = new Map<string, UnitRow>();
    for (const u of units) map.set(u.id, u);
    return map;
  }, [units]);

  const getConversionFactor = (product: StockProduct | undefined, unitId: string): number => {
    if (!product || !product.id || !unitId) return 1;
    if (unitId === product.base_unit_id) return 1;
    const custom = conversions.find((c) => c.product_id === product.id && c.unit_id === unitId);
    if (custom) return Number(custom.quantity_in_base);
    const selUnit = unitMap.get(unitId);
    if (
      product.unit_category &&
      selUnit?.unit_category === product.unit_category &&
      product.base_factor &&
      product.base_factor > 0 &&
      selUnit.base_factor &&
      selUnit.base_factor > 0
    ) {
      return Number(selUnit.base_factor) / Number(product.base_factor);
    }
    return 1;
  };

  const getCompatibleUnits = (product: StockProduct | undefined): UnitRow[] => {
    if (!product) return units;
    const customIds = new Set(
      conversions.filter((c) => c.product_id === product.id).map((c) => c.unit_id)
    );
    return units.filter(
      (u) =>
        u.id === product.base_unit_id ||
        customIds.has(u.id) ||
        (product.unit_category && u.unit_category === product.unit_category && u.base_factor !== null)
    );
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      const supName = p.party_id ? supplierMap.get(p.party_id)?.name ?? '' : '';
      return (
        p.invoice_number.toLowerCase().includes(q) ||
        supName.toLowerCase().includes(q) ||
        (p.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [purchases, statusFilter, search, supplierMap]);

  const emptyLine = (): DraftLine => ({
    key: crypto.randomUUID(),
    product_id: '',
    unit_id: '',
    quantity: '',
    unit_price: '0',
    line_discount: '0',
  });

  const openNewPurchase = () => {
    setEditingTx(null);
    setPartyId('');
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxTime(new Date().toTimeString().slice(0, 5));
    setDueDate('');
    setDiscount('0');
    setTax('0');
    setPaidInput('0');
    setPaymentMethod('cash');
    setNotes('');
    setSupplierBillNo('');
    setPendingFiles([]);
    setLines([emptyLine()]);
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditPurchase = async (tx: TxRow) => {
    if (tx.status === 'cancelled') return;
    setEditingTx(tx);
    setPartyId(tx.party_id ?? '');
    setTxDate(tx.transaction_date);
    setTxTime((tx.transaction_time || '12:00:00').slice(0, 5));
    setDueDate(tx.due_date ?? '');
    setDiscount(String(tx.discount ?? 0));
    setTax(String(tx.tax ?? 0));
    setPaidInput(String(tx.paid_amount ?? 0));
    const rawNotes = tx.notes ?? '';
    const sbMatch = rawNotes.match(/^\[Supplier Bill #:\s*([^\]]+)\]\s*(.*)$/s);
    if (sbMatch) {
      setSupplierBillNo(sbMatch[1].trim());
      setNotes(sbMatch[2].trim());
    } else {
      setSupplierBillNo('');
      setNotes(rawNotes);
    }
    setPendingFiles([]);

    const { data: itemsData } = await supabase
      .from('transaction_items')
      .select('*')
      .eq('transaction_id', tx.id)
      .order('created_at', { ascending: true });

    setLines(
      (itemsData ?? []).map((it) => ({
        key: it.id,
        product_id: it.product_id,
        unit_id: it.unit_id,
        quantity: String(it.quantity),
        unit_price: String(it.unit_price),
        line_discount: String(it.line_discount),
      }))
    );
    setFeedback(null);
    setModalOpen(true);
  };

  const computedSubtotal = useMemo(() => {
    return lines.reduce((sum, l) => {
      const q = Number(l.quantity || 0);
      const p = Number(l.unit_price || 0);
      const d = Number(l.line_discount || 0);
      return sum + Math.max(0, q * p - d);
    }, 0);
  }, [lines]);

  const computedTotal = useMemo(() => {
    return Math.max(0, computedSubtotal - Number(discount || 0) + Number(tax || 0));
  }, [computedSubtotal, discount, tax]);

  const handleSavePurchase = async (targetStatus: 'draft' | 'posted') => {
    if (!shop) return;
    setFeedback(null);

    if (!partyId) {
      setFeedback({ type: 'error', text: 'Please select a supplier for this purchase.' });
      return;
    }

    const validLines = lines.filter((l) => l.product_id && l.unit_id && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      setFeedback({ type: 'error', text: 'Add at least one valid product line.' });
      return;
    }

    setSaving(true);
    const timeVal = txTime.length === 5 ? `${txTime}:00` : txTime;
    const paidNum = Math.max(0, Math.min(Number(paidInput || 0), computedTotal));

    let txId = editingTx?.id ?? null;

    if (!editingTx) {
      const { data: created, error: createErr } = await supabase
        .from('business_transactions')
        .insert({
          shop_id: shop.id,
          transaction_type: 'purchase',
          bill_type: paidNum >= computedTotal ? 'cash' : 'credit',
          party_id: partyId,
          invoice_number: 'PENDING',
          transaction_date: txDate,
          transaction_time: timeVal,
          due_date: dueDate || null,
          subtotal: computedSubtotal,
          discount: Number(discount || 0),
          tax: Number(tax || 0),
          total_amount: computedTotal,
          paid_amount: 0,
          notes: notes.trim() || null,
          status: 'draft',
        })
        .select('*')
        .single();

      if (createErr || !created) {
        setFeedback({ type: 'error', text: createErr?.message ?? 'Failed to create purchase.' });
        setSaving(false);
        return;
      }
      txId = created.id;
    } else {
      const { error: clearErr } = await supabase
        .from('transaction_items')
        .delete()
        .eq('transaction_id', editingTx.id);
      if (clearErr) {
        setFeedback({ type: 'error', text: clearErr.message });
        setSaving(false);
        return;
      }
    }

    const itemsPayload = validLines.map((l) => {
      const q = Number(l.quantity);
      const p = Number(l.unit_price || 0);
      const d = Number(l.line_discount || 0);
      return {
        transaction_id: txId!,
        product_id: l.product_id,
        unit_id: l.unit_id,
        quantity: q,
        unit_price: p,
        line_discount: d,
        line_total: Math.max(0, q * p - d),
      };
    });

    const { error: itemsErr } = await supabase.from('transaction_items').insert(itemsPayload);
    if (itemsErr) {
      setFeedback({ type: 'error', text: itemsErr.message });
      setSaving(false);
      return;
    }

    const combinedNotes = [
      supplierBillNo.trim() ? `[Supplier Bill #: ${supplierBillNo.trim()}]` : '',
      notes.trim(),
    ]
      .filter(Boolean)
      .join(' ') || null;

    const { data: updatedTx, error: postErr } = await supabase
      .from('business_transactions')
      .update({
        party_id: partyId,
        bill_type: paidNum >= computedTotal ? 'cash' : 'credit',
        transaction_date: txDate,
        transaction_time: timeVal,
        due_date: dueDate || null,
        subtotal: computedSubtotal,
        discount: Number(discount || 0),
        tax: Number(tax || 0),
        total_amount: computedTotal,
        notes: combinedNotes,
        status: targetStatus,
      })
      .eq('id', txId!)
      .select('*')
      .single();

    if (postErr || !updatedTx) {
      setFeedback({ type: 'error', text: postErr?.message ?? 'Failed to save purchase.' });
      setSaving(false);
      return;
    }

    if (targetStatus === 'posted') {
      // Only set default purchase_price if product had 0; never overwrite older batch purchase rates (FIFO)
      for (const l of validLines) {
        const prod = productMap.get(l.product_id);
        const factor = getConversionFactor(prod, l.unit_id);
        const unitCost = Number(l.unit_price || 0);
        if (prod?.id && Number(prod.purchase_price || 0) === 0 && unitCost > 0 && factor > 0) {
          const baseCost = Number((unitCost / factor).toFixed(2));
          await supabase
            .from('products')
            .update({ purchase_price: baseCost })
            .eq('id', prod.id);
        }
      }
    }

    if (targetStatus === 'posted' && !editingTx && paidNum > 0) {
      const { error: payErr } = await supabase.from('payments').insert({
        shop_id: shop.id,
        party_id: partyId,
        transaction_id: updatedTx.id,
        payment_type: 'paid',
        payment_method: paymentMethod,
        amount: paidNum,
        payment_date: txDate,
        payment_time: timeVal,
        notes: `Supplier payment on ${updatedTx.invoice_number}`,
      });
      if (payErr) {
        setFeedback({ type: 'error', text: `Purchase posted, but payment failed: ${payErr.message}` });
      }
    }

    let uploadWarning: string | null = null;
    if (pendingFiles.length > 0) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: pendingFiles,
        recordType: 'transaction',
        recordId: updatedTx.id,
        attachmentType: 'purchase_bill',
        folder: 'purchases',
      });
      if (upRes.failed.length > 0) {
        uploadWarning = `Purchase saved, but ${upRes.failed.length} attachment(s) failed (${upRes.failed.map((f) => `${f.fileName}: ${f.error}`).join('; ')}). Retry inside the purchase bill below.`;
        setPendingFiles(upRes.failedFiles);
      } else {
        setPendingFiles([]);
      }
    }

    setModalOpen(false);
    setSaving(false);
    if (uploadWarning) {
      setFeedback({ type: 'error', text: uploadWarning });
    } else {
      setFeedback({
        type: 'success',
        text: `${updatedTx.invoice_number} saved as ${targetStatus.toUpperCase()}. Stock and Rate List Auto B.P synchronized.${pendingFiles.length > 0 ? ' Attachment(s) uploaded permanently.' : ''}`,
      });
    }
    await loadAll();
    await openViewPurchase(updatedTx);
  };

  const handleCancelPurchase = async (tx: TxRow) => {
    if (!window.confirm(`Cancel purchase ${tx.invoice_number}? Stock and supplier ledger entries will reverse.`)) {
      return;
    }
    const { error } = await supabase
      .from('business_transactions')
      .update({ status: 'cancelled' })
      .eq('id', tx.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({ type: 'success', text: `Purchase ${tx.invoice_number} cancelled.` });
      await loadAll();
    }
  };

  const openViewPurchase = async (tx: TxRow) => {
    setViewTx(tx);
    const { data } = await supabase
      .from('transaction_items')
      .select('*')
      .eq('transaction_id', tx.id)
      .order('created_at', { ascending: true });
    setViewItems(data ?? []);
  };

  const viewSupplier = viewTx?.party_id ? supplierMap.get(viewTx.party_id) : null;

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <ShoppingCart className="w-6 h-6 text-gold-600" />
            Purchase Management
          </h1>
          <p className="text-sm text-slate-600">
            Record supplier purchases, attach invoices, update stock automatically, and feed Rate List Auto B.P averages.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewPurchase}
          className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4 text-gold-400" />
          New Purchase
        </button>
      </div>

      <div className="no-print flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search purchases by reference, supplier, or notes..."
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="posted">Posted</option>
          <option value="draft">Draft</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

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

      <div className="no-print bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-3 px-4 text-left">Purchase #</th>
                <th className="py-3 px-3 text-left">Date</th>
                <th className="py-3 px-3 text-left">Supplier</th>
                <th className="py-3 px-3 text-left">Description</th>
                <th className="py-3 px-3 text-right">Total</th>
                <th className="py-3 px-3 text-right">Paid</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Loading purchases...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No purchase records found.
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-navy-900">{tx.invoice_number}</td>
                    <td className="py-3 px-3 text-slate-600">{formatDateDisplay(tx.transaction_date)}</td>
                    <td className="py-3 px-3 text-slate-800">
                      {(tx.party_id ? supplierMap.get(tx.party_id)?.name : null) || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <DescriptionCell text={tx.notes} />
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-navy-900">
                      {formatCurrency(tx.total_amount)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-700">
                      {formatCurrency(tx.paid_amount)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                          tx.status === 'posted'
                            ? 'bg-emerald-100 text-emerald-700'
                            : tx.status === 'cancelled'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => void openViewPurchase(tx)}
                        className="text-navy-800 hover:text-navy-950 cursor-pointer"
                        title="View / Print / Attachments"
                      >
                        <Eye className="w-4 h-4 inline" />
                      </button>
                      {tx.status !== 'cancelled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void openEditPurchase(tx)}
                            className="text-gold-600 hover:text-navy-900 cursor-pointer"
                            title="Edit purchase"
                          >
                            <Edit3 className="w-4 h-4 inline" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCancelPurchase(tx)}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                            title="Cancel purchase"
                          >
                            <Ban className="w-4 h-4 inline" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE / EDIT PURCHASE MODAL */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h2 className="font-bold text-lg">
                {editingTx ? `Edit Purchase (${editingTx.invoice_number})` : 'New Purchase Entry'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier *</label>
                  <SearchableSelect
                    required
                    value={partyId}
                    onChange={(val) => setPartyId(val)}
                    placeholder="Search Supplier"
                    options={suppliers.map((s) => ({
                      value: s.id,
                      label: s.name,
                      subLabel: s.phone ?? undefined,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Date</label>
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Time</label>
                  <input
                    type="time"
                    value={txTime}
                    onChange={(e) => setTxTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Due Date (Optional)</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier Bill # (Handwritten / Original)
                  </label>
                  <input
                    type="text"
                    value={supplierBillNo}
                    onChange={(e) => setSupplierBillNo(e.target.value)}
                    placeholder="e.g., SUP-452"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Description / Notes (Optional)</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Transportation charges, or notes"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <PendingFilePicker
                files={pendingFiles}
                onChange={setPendingFiles}
                label="Upload Supplier Bill Picture / PDF or Take Photo (Optional)"
              />

              {/* Line Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-navy-900">Purchased Products</h3>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => [...prev, emptyLine()])}
                    className="text-xs font-semibold text-navy-800 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Line
                  </button>
                </div>

                {lines.map((line) => {
                  const prod = productMap.get(line.product_id);
                  const compatUnits = getCompatibleUnits(prod);
                  const lineTotal = Math.max(
                    0,
                    Number(line.quantity || 0) * Number(line.unit_price || 0) - Number(line.line_discount || 0)
                  );
                  return (
                    <div
                      key={line.key}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-slate-50 p-3 rounded-xl border border-slate-200"
                    >
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Product</label>
                        <SearchableSelect
                          required
                          value={line.product_id}
                          onChange={(pid) => {
                            const p = productMap.get(pid);
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? {
                                      ...l,
                                      product_id: pid,
                                      unit_id: p?.base_unit_id ?? '',
                                      unit_price: String(p?.purchase_price ?? 0),
                                    }
                                  : l
                              )
                            );
                          }}
                          placeholder="Search Product"
                          options={products.map((p) => ({
                            value: p.id ?? '',
                            label: p.name ?? '',
                            subLabel: `${formatNumber(p.current_stock)} ${p.base_unit_short_name || ''}`,
                          }))}
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unit</label>
                        <select
                          value={line.unit_id}
                          onChange={(e) => {
                            const uid = e.target.value;
                            const factor = getConversionFactor(prod, uid);
                            const basePur = Number(prod?.purchase_price ?? 0);
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? {
                                      ...l,
                                      unit_id: uid,
                                      unit_price: String(Number((basePur * factor).toFixed(2))),
                                    }
                                  : l
                              )
                            );
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                        >
                          <option value="">Unit...</option>
                          {compatUnits.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.short_name})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Qty</label>
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          required
                          placeholder="Enter Quantity"
                          value={line.quantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, quantity: e.target.value } : l
                              )
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Purchase Rate</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={line.unit_price}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, unit_price: e.target.value } : l
                              )
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                        />
                      </div>

                      <div className="sm:col-span-1 text-right">
                        <div className="text-[10px] text-slate-500">Total</div>
                        <div className="text-xs font-bold text-navy-900">{formatNumber(lineTotal, 2)}</div>
                      </div>

                      <div className="sm:col-span-1 text-right">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Totals */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Discount</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={discount}
                        onChange={(e) => setDiscount(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Tax</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={tax}
                        onChange={(e) => setTax(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  {!editingTx && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Paid to Supplier</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={paidInput}
                          onChange={(e) => setPaidInput(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="cash">Cash</option>
                          <option value="bank_transfer">Bank Transfer</option>
                          <option value="jazzcash">JazzCash</option>
                          <option value="easypaisa">Easypaisa</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
                <div className="bg-navy-900 text-white rounded-xl p-4 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-slate-300 uppercase">Supplier Balance Summary</div>
                    <div className="mt-2 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-300">Previous Pending:</span>
                        <span className="font-semibold">
                          {formatCurrency(getSupplierCurrentPayable(ledgerEntries, partyId, editingTx?.id))}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-300">Today&apos;s Purchase:</span>
                        <span className="font-semibold">{formatCurrency(computedTotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-300">Paid Today:</span>
                        <span className="font-semibold text-emerald-300">
                          {formatCurrency(Math.min(computedTotal, Math.max(0, Number(paidInput || 0))))}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-300">Remaining Current Bill:</span>
                        <span className="font-semibold text-amber-300">
                          {formatCurrency(Math.max(0, computedTotal - Math.min(computedTotal, Math.max(0, Number(paidInput || 0)))))}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-navy-700 pt-1 text-sm font-bold text-gold-400">
                        <span>Total Payable:</span>
                        <span>
                          {formatCurrency(
                            getSupplierCurrentPayable(ledgerEntries, partyId, editingTx?.id) +
                              Math.max(0, computedTotal - Math.min(computedTotal, Math.max(0, Number(paidInput || 0))))
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between text-xs text-slate-300 mt-2">
                    <span>Subtotal</span>
                    <span>{formatCurrency(computedSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-lg font-extrabold text-gold-400 border-t border-navy-800 pt-2">
                    <span>Total Purchase</span>
                    <span>{formatCurrency(computedTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePurchase('draft')}
                className="px-4 py-2 rounded-lg bg-white border border-navy-900 text-navy-900 text-sm font-semibold cursor-pointer"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePurchase('posted')}
                className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Posting...' : 'Post Purchase & Add Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW PURCHASE MODAL */}
      {viewTx && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="no-print px-5 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm">Purchase Record: {viewTx.invoice_number}</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold bg-navy-800 border border-navy-700 rounded-lg px-2.5 py-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showUnitPrice}
                    onChange={(e) => setShowUnitPrice(e.target.checked)}
                    className="w-3.5 h-3.5 accent-gold-500 cursor-pointer"
                  />
                  <span>Show Unit Price on Bill</span>
                </label>
                <DocumentActionsBar
                  targetRef={printRef}
                  fileName={viewTx.invoice_number}
                  whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'}*\nPurchase: ${viewTx.invoice_number}\nSupplier: ${viewSupplier?.name || 'Supplier'}\nDate: ${formatDateDisplay(viewTx.transaction_date)}\nTotal: ${formatCurrency(viewTx.total_amount)}`}
                  attachmentRecordType="transaction"
                  attachmentRecordId={viewTx.id}
                  recipientName={viewSupplier?.name}
                  recipientPhone={viewSupplier?.whatsapp_number || viewSupplier?.phone}
                />
                <button
                  type="button"
                  onClick={() => setViewTx(null)}
                  className="text-slate-300 hover:text-white ml-2 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
              <div ref={printRef} className="printable-doc p-4 border border-slate-200 rounded-xl">
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle="PURCHASE RECORD"
                  documentMeta={`${viewTx.invoice_number} · ${formatDateDisplay(viewTx.transaction_date)}`}
                />
                <div className="text-xs bg-slate-50 p-3 rounded-lg border border-slate-200 mb-4 flex justify-between">
                  <div>
                    <span className="text-slate-500 font-semibold uppercase">Supplier: </span>
                    <strong className="text-navy-900 text-sm">{viewSupplier?.name || '—'}</strong>
                  </div>
                  <div className="font-bold uppercase text-navy-900">Status: {viewTx.status}</div>
                </div>

                <table className="w-full text-sm border border-slate-200">
                  <thead className="bg-navy-900 text-white text-xs uppercase">
                    <tr>
                      <th className="py-2 px-3 text-left">Product</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-left">Unit</th>
                      {showUnitPrice && <th className="py-2 px-3 text-right">Unit Price</th>}
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {viewItems.map((it) => {
                      const prod = productMap.get(it.product_id);
                      const unit = unitMap.get(it.unit_id);
                      return (
                        <tr key={it.id}>
                          <td className="py-2 px-3 font-medium text-navy-900">{prod?.name ?? 'Product'}</td>
                          <td className="py-2 px-3 text-right">{formatNumber(it.quantity)}</td>
                          <td className="py-2 px-3">{unit?.short_name || unit?.name || ''}</td>
                          {showUnitPrice && (
                            <td className="py-2 px-3 text-right">{formatCurrency(it.unit_price)}</td>
                          )}
                          <td className="py-2 px-3 text-right font-semibold">{formatCurrency(it.line_total)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {viewTx.notes && (
                  <div className="mt-3 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <span className="font-semibold text-navy-900">Description: </span>
                    {viewTx.notes}
                  </div>
                )}

                {(() => {
                  const bd = getSupplierBillBalanceBreakdown(ledgerEntries, viewTx);
                  return (
                    <div className="mt-4 border-t border-slate-200 pt-3 space-y-1.5 text-sm max-w-sm ml-auto">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Previous Pending Balance</span>
                        <span className="font-bold text-slate-800">{formatCurrency(bd.previousPending)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Today&apos;s Purchase Bill</span>
                        <span className="font-extrabold text-navy-900">{formatCurrency(bd.todayBill)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Amount Paid Today</span>
                        <span className="font-bold text-emerald-700">{formatCurrency(bd.paidToday)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Remaining from Current Bill</span>
                        <span className="font-bold text-amber-700">{formatCurrency(bd.remainingToday)}</span>
                      </div>
                      <div className="flex justify-between border-t-2 border-navy-900 pt-1.5">
                        <span className="font-bold text-navy-900">Total Outstanding Payable</span>
                        <span className="font-extrabold text-red-700 text-base">
                          {formatCurrency(bd.totalOutstanding)}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <AttachmentManager
                recordType="transaction"
                recordId={viewTx.id}
                attachmentType="purchase_bill"
                folder="purchases"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

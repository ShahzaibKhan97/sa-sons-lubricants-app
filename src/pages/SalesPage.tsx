import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Edit3,
  Eye,
  Plus,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type StockProduct = Tables<'v_product_stock'>;
type PartyRow = Tables<'parties'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;

interface DraftLine {
  key: string;
  product_id: string;
  unit_id: string;
  quantity: string;
  unit_price: string;
  line_discount: string;
}

export const SalesPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const billPrintRef = useRef<HTMLDivElement>(null);

  const [sales, setSales] = useState<TxRow[]>([]);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [customers, setCustomers] = useState<PartyRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'posted' | 'draft' | 'cancelled'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TxRow | null>(null);
  const [billType, setBillType] = useState<'cash' | 'credit' | 'debit'>('cash');
  const [partyId, setPartyId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txTime, setTxTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [dueDate, setDueDate] = useState('');
  const [discount, setDiscount] = useState('0');
  const [tax, setTax] = useState('0');
  const [paidInput, setPaidInput] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'>('cash');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);

  // View / Print / Export Bill modal
  const [viewTx, setViewTx] = useState<TxRow | null>(null);
  const [viewItems, setViewItems] = useState<TxItemRow[]>([]);

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [salesRes, prodRes, partyRes, unitRes, convRes] = await Promise.all([
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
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
        .in('party_type', ['customer', 'both'])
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
    ]);

    setSales(salesRes.data ?? []);
    setProducts(prodRes.data ?? []);
    setCustomers(partyRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id]);

  const partyMap = useMemo(() => {
    const map = new Map<string, PartyRow>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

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

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      const partyName = s.party_id ? partyMap.get(s.party_id)?.name ?? '' : '';
      return (
        s.invoice_number.toLowerCase().includes(q) ||
        (s.customer_name ?? '').toLowerCase().includes(q) ||
        partyName.toLowerCase().includes(q) ||
        s.bill_type.toLowerCase().includes(q) ||
        (s.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [sales, statusFilter, search, partyMap]);

  const emptyLine = (): DraftLine => ({
    key: crypto.randomUUID(),
    product_id: '',
    unit_id: '',
    quantity: '1',
    unit_price: '0',
    line_discount: '0',
  });

  const openNewSale = () => {
    setEditingTx(null);
    setBillType('cash');
    setPartyId('');
    setCustomerName('');
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxTime(new Date().toTimeString().slice(0, 5));
    setDueDate('');
    setDiscount('0');
    setTax('0');
    setPaidInput('0');
    setPaymentMethod('cash');
    setNotes('');
    setLines([emptyLine()]);
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditSale = async (tx: TxRow) => {
    if (tx.status === 'cancelled') return;
    setEditingTx(tx);
    setBillType((tx.bill_type as 'cash' | 'credit' | 'debit') || 'cash');
    setPartyId(tx.party_id ?? '');
    setCustomerName(tx.customer_name ?? '');
    setTxDate(tx.transaction_date);
    setTxTime((tx.transaction_time || '12:00:00').slice(0, 5));
    setDueDate(tx.due_date ?? '');
    setDiscount(String(tx.discount ?? 0));
    setTax(String(tx.tax ?? 0));
    setPaidInput(String(tx.paid_amount ?? 0));
    setNotes(tx.notes ?? '');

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

  const handleProductChange = (lineKey: string, productId: string) => {
    const prod = productMap.get(productId);
    setLines((prev) =>
      prev.map((l) =>
        l.key === lineKey
          ? {
              ...l,
              product_id: productId,
              unit_id: prod?.base_unit_id ?? '',
              unit_price: String(prod?.sale_price ?? 0),
            }
          : l
      )
    );
  };

  const handleUnitChange = (lineKey: string, nextUnitId: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== lineKey) return l;
        const prod = productMap.get(l.product_id);
        const factor = getConversionFactor(prod, nextUnitId);
        const baseSale = Number(prod?.sale_price ?? 0);
        return {
          ...l,
          unit_id: nextUnitId,
          unit_price: String(Number((baseSale * factor).toFixed(2))),
        };
      })
    );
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

  const handleSaveSale = async (targetStatus: 'draft' | 'posted') => {
    if (!shop) return;
    setFeedback(null);

    if ((billType === 'credit' || billType === 'debit') && !partyId) {
      setFeedback({ type: 'error', text: `${billType.toUpperCase()} Bill requires selecting a registered party/customer.` });
      return;
    }

    const validLines = lines.filter((l) => l.product_id && l.unit_id && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      setFeedback({ type: 'error', text: 'Add at least one valid product line with quantity > 0.' });
      return;
    }

    // Check stock availability when posting
    if (targetStatus === 'posted') {
      const requestedByProduct = new Map<string, number>();
      for (const l of validLines) {
        const prod = productMap.get(l.product_id);
        const qtyBase = Number(l.quantity) * getConversionFactor(prod, l.unit_id);
        requestedByProduct.set(l.product_id, (requestedByProduct.get(l.product_id) ?? 0) + qtyBase);
      }

      for (const [pid, reqQty] of requestedByProduct.entries()) {
        const prod = productMap.get(pid);
        if (!prod) continue;
        // If editing an already-posted sale, allow up to current_stock (or warn if DB stock <= 0 on new sale)
        if (!editingTx && Number(prod.current_stock ?? 0) <= 0) {
          setFeedback({ type: 'error', text: `"${prod.name}" is OUT OF STOCK and cannot be sold.` });
          return;
        }
        if (!editingTx && reqQty > Number(prod.current_stock ?? 0)) {
          setFeedback({
            type: 'error',
            text: `Insufficient stock for "${prod.name}". Available: ${formatNumber(prod.current_stock)} ${prod.base_unit_short_name || ''}.`,
          });
          return;
        }
      }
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
          transaction_type: 'sale',
          bill_type: billType,
          party_id: partyId || null,
          customer_name: !partyId ? customerName.trim() || null : null,
          invoice_number: 'PENDING',
          transaction_date: txDate,
          transaction_time: timeVal,
          due_date: dueDate || null,
          subtotal: computedSubtotal,
          discount: Number(discount || 0),
          tax: Number(tax || 0),
          total_amount: computedTotal,
          paid_amount: !partyId ? (billType === 'cash' && paidNum === 0 ? computedTotal : paidNum) : 0,
          notes: notes.trim() || null,
          status: 'draft',
        })
        .select('*')
        .single();

      if (createErr || !created) {
        setFeedback({ type: 'error', text: createErr?.message ?? 'Failed to create bill.' });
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

    const { data: updatedTx, error: postErr } = await supabase
      .from('business_transactions')
      .update({
        bill_type: billType,
        party_id: partyId || null,
        customer_name: !partyId ? customerName.trim() || null : null,
        transaction_date: txDate,
        transaction_time: timeVal,
        due_date: dueDate || null,
        subtotal: computedSubtotal,
        discount: Number(discount || 0),
        tax: Number(tax || 0),
        total_amount: computedTotal,
        paid_amount: !partyId ? (billType === 'cash' && paidNum === 0 && !editingTx ? computedTotal : paidNum) : undefined,
        notes: notes.trim() || null,
        status: targetStatus,
      })
      .eq('id', txId!)
      .select('*')
      .single();

    if (postErr || !updatedTx) {
      setFeedback({ type: 'error', text: postErr?.message ?? 'Failed to update bill status.' });
      setSaving(false);
      return;
    }

    // If registered party + owner entered initial payment on a new posted sale, record in payments
    if (targetStatus === 'posted' && partyId && !editingTx && paidNum > 0 && isOwner) {
      const { error: payErr } = await supabase.from('payments').insert({
        shop_id: shop.id,
        party_id: partyId,
        transaction_id: updatedTx.id,
        payment_type: 'received',
        payment_method: paymentMethod,
        amount: paidNum,
        payment_date: txDate,
        payment_time: timeVal,
        notes: `Payment on ${updatedTx.invoice_number}`,
      });
      if (payErr) {
        setFeedback({ type: 'error', text: `Bill posted, but payment failed: ${payErr.message}` });
      }
    }

    setModalOpen(false);
    setSaving(false);
    setFeedback({
      type: 'success',
      text: `${updatedTx.invoice_number} saved as ${targetStatus.toUpperCase()}.`,
    });
    await loadAll();
    await openViewSale(updatedTx);
  };

  const handleCancelSale = async (tx: TxRow) => {
    if (!window.confirm(`Cancel bill ${tx.invoice_number}? Stock and ledger entries will be reversed.`)) {
      return;
    }
    setFeedback(null);
    const { error } = await supabase
      .from('business_transactions')
      .update({ status: 'cancelled' })
      .eq('id', tx.id);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({ type: 'success', text: `Bill ${tx.invoice_number} cancelled and stock/ledger reversed.` });
      await loadAll();
    }
  };

  const openViewSale = async (tx: TxRow) => {
    setViewTx(tx);
    const { data } = await supabase
      .from('transaction_items')
      .select('*')
      .eq('transaction_id', tx.id)
      .order('created_at', { ascending: true });
    setViewItems(data ?? []);
  };

  const viewParty = viewTx?.party_id ? partyMap.get(viewTx.party_id) : null;
  const viewCustomerDisplay = viewParty?.name || viewTx?.customer_name || 'Walk-in Cash Customer';
  const viewBalanceDue = Math.max(0, Number(viewTx?.total_amount ?? 0) - Number(viewTx?.paid_amount ?? 0));

  const whatsAppBillSummary = useMemo(() => {
    if (!viewTx) return '';
    const itemLines = viewItems.map((it) => {
      const pName = productMap.get(it.product_id)?.name ?? 'Item';
      const uShort = unitMap.get(it.unit_id)?.short_name ?? unitMap.get(it.unit_id)?.name ?? '';
      return `• ${pName}: ${formatNumber(it.quantity)} ${uShort} × ${formatCurrency(it.unit_price)} = ${formatCurrency(it.line_total)}`;
    });
    return [
      `*${shop?.name || 'S A & Sons Lubricants'}*`,
      `Bill: *${viewTx.invoice_number}* (${viewTx.bill_type.toUpperCase()})`,
      `Date: ${formatDateDisplay(viewTx.transaction_date)}`,
      `Customer: ${viewCustomerDisplay}`,
      ``,
      ...itemLines,
      ``,
      `Total: *${formatCurrency(viewTx.total_amount)}*`,
      `Paid: ${formatCurrency(viewTx.paid_amount)}`,
      `Balance Due: *${formatCurrency(viewBalanceDue)}*`,
    ].join('\n');
  }, [viewTx, viewItems, shop?.name, viewCustomerDisplay, viewBalanceDue, productMap, unitMap]);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Receipt className="w-6 h-6 text-gold-600" />
            Sales &amp; Billing
          </h1>
          <p className="text-sm text-slate-600">
            Cash Bills (optional customer), Credit Bills, and Debit Bills with automatic stock deduction &amp; ledger sync.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewSale}
          className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4 text-gold-400" />
          New Sale Bill
        </button>
      </div>

      {/* Search & Status Filters */}
      <div className="no-print flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by invoice no, customer name, bill type, or notes..."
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

      {/* Sales Table */}
      <div className="no-print bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-3 px-4 text-left">Invoice</th>
                <th className="py-3 px-3 text-left">Date</th>
                <th className="py-3 px-3 text-left">Type</th>
                <th className="py-3 px-3 text-left">Customer</th>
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
                    Loading sales...
                  </td>
                </tr>
              ) : filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No sales bills found.
                  </td>
                </tr>
              ) : (
                filteredSales.map((tx) => {
                  const party = tx.party_id ? partyMap.get(tx.party_id) : null;
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-bold text-navy-900">{tx.invoice_number}</td>
                      <td className="py-3 px-3 text-slate-600">{formatDateDisplay(tx.transaction_date)}</td>
                      <td className="py-3 px-3 uppercase text-xs font-semibold text-slate-700">
                        {tx.bill_type}
                      </td>
                      <td className="py-3 px-3 text-slate-800">
                        {party?.name || tx.customer_name || 'Walk-in Cash'}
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
                          onClick={() => void openViewSale(tx)}
                          className="text-navy-800 hover:text-navy-950 cursor-pointer"
                          title="View / Print / Export Bill"
                        >
                          <Eye className="w-4 h-4 inline" />
                        </button>
                        {tx.status !== 'cancelled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void openEditSale(tx)}
                              className="text-gold-600 hover:text-navy-900 cursor-pointer"
                              title="Edit bill"
                            >
                              <Edit3 className="w-4 h-4 inline" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCancelSale(tx)}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                              title="Cancel bill & reverse stock"
                            >
                              <Ban className="w-4 h-4 inline" />
                            </button>
                          </>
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

      {/* CREATE / EDIT SALE MODAL */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h2 className="font-bold text-lg">
                {editingTx ? `Edit Sale Bill (${editingTx.invoice_number})` : 'New Sale Bill'}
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
              {/* Bill Type & Customer */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bill Type *</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(['cash', 'credit', 'debit'] as const).map((bt) => (
                      <button
                        key={bt}
                        type="button"
                        onClick={() => setBillType(bt)}
                        className={`py-2 rounded-lg text-xs font-bold uppercase cursor-pointer border ${
                          billType === bt
                            ? 'bg-navy-900 text-gold-400 border-navy-900'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {bt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registered Customer {billType === 'cash' ? '(Optional)' : '*'}
                  </label>
                  <select
                    value={partyId}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">
                      {billType === 'cash' ? '— Walk-in Cash Customer —' : '— Select Customer —'}
                    </option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {billType === 'cash' && !partyId ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Manual Customer Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Walk-in customer name"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Due Date (Optional)
                    </label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bill Date</label>
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bill Time</label>
                  <input
                    type="time"
                    value={txTime}
                    onChange={(e) => setTxTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Vehicle / notes"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-navy-900">Bill Items</h3>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => [...prev, emptyLine()])}
                    className="text-xs font-semibold text-navy-800 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Item Line
                  </button>
                </div>

                <div className="space-y-2">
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
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Product
                          </label>
                          <select
                            value={line.product_id}
                            onChange={(e) => handleProductChange(line.key, e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                          >
                            <option value="">Select Product...</option>
                            {products.map((p) => (
                              <option
                                key={p.id}
                                value={p.id ?? ''}
                                disabled={Boolean(p.is_out_of_stock) && !editingTx}
                              >
                                {p.name} —{' '}
                                {p.is_out_of_stock
                                  ? 'OUT OF STOCK'
                                  : `${formatNumber(p.current_stock)} ${p.base_unit_short_name || ''} avail`}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Unit
                          </label>
                          <select
                            value={line.unit_id}
                            onChange={(e) => handleUnitChange(line.key, e.target.value)}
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
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Qty
                          </label>
                          <input
                            type="number"
                            step={prod?.allow_decimal === false ? '1' : 'any'}
                            min="0.001"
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
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Rate
                          </label>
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
                          <div className="text-xs font-bold text-navy-900">
                            {formatNumber(lineTotal, 2)}
                          </div>
                        </div>

                        <div className="sm:col-span-1 text-right">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) => prev.filter((l) => l.key !== line.key))
                              }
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
              </div>

              {/* Totals & Payment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Invoice Discount
                      </label>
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

                  {(!partyId || (!editingTx && isOwner)) && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Amount Received
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={paidInput}
                          onChange={(e) => setPaidInput(e.target.value)}
                          placeholder={billType === 'cash' && !partyId ? String(computedTotal) : '0'}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      {partyId && isOwner && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Method
                          </label>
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
                      )}
                    </div>
                  )}
                </div>

                <div className="bg-navy-900 text-white rounded-xl p-4 space-y-2 flex flex-col justify-between">
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>Subtotal</span>
                    <span>{formatCurrency(computedSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-lg font-extrabold text-gold-400 border-t border-navy-800 pt-2">
                    <span>Final Bill Total</span>
                    <span>{formatCurrency(computedTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveSale('draft')}
                className="px-4 py-2 rounded-lg bg-white border border-navy-900 text-navy-900 text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveSale('posted')}
                className="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Posting...' : 'Post Bill & Deduct Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW / PRINT / PDF / WHATSAPP BILL MODAL */}
      {viewTx && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="no-print px-5 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm">Bill Preview: {viewTx.invoice_number}</div>
              <div className="flex items-center gap-2">
                <DocumentActionsBar
                  targetRef={billPrintRef}
                  fileName={viewTx.invoice_number}
                  whatsAppMessage={whatsAppBillSummary}
                  recipientName={viewCustomerDisplay}
                  recipientPhone={viewParty?.whatsapp_number || viewParty?.phone}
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
              <div ref={billPrintRef} className="printable-doc p-4 border border-slate-200 rounded-xl">
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle={`${viewTx.bill_type.toUpperCase()} BILL`}
                  documentMeta={`${viewTx.invoice_number} · ${formatDateDisplay(viewTx.transaction_date)} ${(viewTx.transaction_time || '').slice(0, 5)}`}
                />

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200 mb-4">
                  <div>
                    <div className="text-slate-500 uppercase font-semibold">Customer</div>
                    <div className="text-sm font-bold text-navy-900">{viewCustomerDisplay}</div>
                    {viewParty?.phone && <div className="text-slate-600">{viewParty.phone}</div>}
                    {viewParty?.address && <div className="text-slate-600">{viewParty.address}</div>}
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500 uppercase font-semibold">Status</div>
                    <div className="text-sm font-bold uppercase text-navy-900">{viewTx.status}</div>
                    {viewTx.due_date && (
                      <div className="text-slate-600">Due: {formatDateDisplay(viewTx.due_date)}</div>
                    )}
                  </div>
                </div>

                {/* Note: B.P NEVER appears on customer bills */}
                <table className="w-full text-sm border border-slate-200">
                  <thead className="bg-navy-900 text-white text-xs uppercase">
                    <tr>
                      <th className="py-2 px-3 text-left">#</th>
                      <th className="py-2 px-3 text-left">Item</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-left">Unit</th>
                      <th className="py-2 px-3 text-right">Rate</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {viewItems.map((it, idx) => {
                      const prod = productMap.get(it.product_id);
                      const unit = unitMap.get(it.unit_id);
                      return (
                        <tr key={it.id}>
                          <td className="py-2 px-3 text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-3 font-medium text-navy-900">{prod?.name ?? 'Product'}</td>
                          <td className="py-2 px-3 text-right">{formatNumber(it.quantity)}</td>
                          <td className="py-2 px-3">{unit?.short_name || unit?.name || ''}</td>
                          <td className="py-2 px-3 text-right">{formatCurrency(it.unit_price)}</td>
                          <td className="py-2 px-3 text-right font-semibold">{formatCurrency(it.line_total)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="mt-4 flex flex-col sm:flex-row justify-between gap-4 text-sm">
                  <div className="text-xs text-slate-600 max-w-sm">
                    {viewTx.notes && (
                      <div>
                        <strong>Notes:</strong> {viewTx.notes}
                      </div>
                    )}
                  </div>
                  <div className="w-full sm:w-64 space-y-1 text-right">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal:</span>
                      <span>{formatCurrency(viewTx.subtotal)}</span>
                    </div>
                    {Number(viewTx.discount) > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Discount:</span>
                        <span>-{formatCurrency(viewTx.discount)}</span>
                      </div>
                    )}
                    {Number(viewTx.tax) > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Tax:</span>
                        <span>{formatCurrency(viewTx.tax)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-extrabold text-base text-navy-900 border-t border-slate-300 pt-1">
                      <span>Net Total:</span>
                      <span>{formatCurrency(viewTx.total_amount)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Paid:</span>
                      <span>{formatCurrency(viewTx.paid_amount)}</span>
                    </div>
                    <div className="flex justify-between text-red-700 font-bold">
                      <span>Balance Due:</span>
                      <span>{formatCurrency(viewBalanceDue)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <AttachmentManager
                recordType="transaction"
                recordId={viewTx.id}
                attachmentType="sale_bill"
                folder="sales"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

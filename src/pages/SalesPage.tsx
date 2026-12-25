import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Edit3,
  Eye,
  Plus,
  Receipt,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DescriptionCell } from '../components/DescriptionCell';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { SearchableSelect } from '../components/SearchableSelect';
import { SimpleCalculator } from '../components/SimpleCalculator';
import { useAuth } from '../context/AuthContext';
import {
  computeFifoLedger,
  estimateFifoCostForDraftLine,
} from '../lib/fifoUtils';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import {
  getCustomerBillBalanceBreakdown,
  getCustomerCurrentBalance,
} from '../lib/ledgerUtils';
import { getUnitConversionFactor } from '../lib/profitUtils';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type StockProduct = Tables<'v_product_stock'>;
type PartyRow = Tables<'parties'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type LedgerRow = Tables<'party_ledger_entries'>;
type PaymentRow = Tables<'payments'>;

interface DraftLine {
  key: string;
  product_id: string;
  unit_id: string;
  quantity: string;
  selling_price: string; // Manual total selling price for this line (never auto-overwritten)
}

export const SalesPage: React.FC = () => {
  const { shop, logoUrl, user } = useAuth();
  const billPrintRef = useRef<HTMLDivElement>(null);

  const [sales, setSales] = useState<TxRow[]>([]);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [customers, setCustomers] = useState<PartyRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'cash' | 'credit'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [calcOpen, setCalcOpen] = useState(false);

  // Create / Edit Sale Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TxRow | null>(null);
  const [billType, setBillType] = useState<'cash' | 'credit'>('cash');
  const [partyId, setPartyId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txTime, setTxTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [advancePaid, setAdvancePaid] = useState('0');
  const [physicalBillNo, setPhysicalBillNo] = useState('');
  const [notes, setNotes] = useState('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);

  // Quick Add Customer & Searchable Customer Dropdown
  const [quickAddCust, setQuickAddCust] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);

  // View / Print / Export Bill Modal
  const [viewTx, setViewTx] = useState<TxRow | null>(null);
  const [viewItems, setViewItems] = useState<TxItemRow[]>([]);
  const [showUnitPrice, setShowUnitPrice] = useState(true);

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [salesRes, prodRes, partyRes, unitRes, convRes, ledgerRes, payRes] = await Promise.all([
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .neq('status', 'cancelled')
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
      supabase
        .from('party_ledger_entries')
        .select('*')
        .eq('shop_id', shop.id),
      supabase
        .from('payments')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'active')
        .eq('payment_type', 'received'),
    ]);

    setSales(salesRes.data ?? []);
    setProducts(prodRes.data ?? []);
    setCustomers(partyRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setLedgerEntries(ledgerRes.data ?? []);
    setPayments(payRes.data ?? []);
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
      if (typeFilter !== 'all' && s.bill_type !== typeFilter) return false;
      if (!q) return true;
      const partyName = s.party_id ? partyMap.get(s.party_id)?.name ?? '' : '';
      return (
        s.invoice_number.toLowerCase().includes(q) ||
        (s.customer_name ?? '').toLowerCase().includes(q) ||
        partyName.toLowerCase().includes(q) ||
        (s.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [sales, typeFilter, search, partyMap]);

  const emptyLine = (): DraftLine => ({
    key: crypto.randomUUID(),
    product_id: '',
    unit_id: '',
    quantity: '',
    selling_price: '',
  });

  const openNewSale = () => {
    setEditingTx(null);
    setBillType('cash');
    setPartyId('');
    setCustomerName('');
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxTime(new Date().toTimeString().slice(0, 5));
    setAdvancePaid('0');
    setPhysicalBillNo('');
    setNotes('');
    setPendingFiles([]);
    setLines([emptyLine()]);
    setQuickAddCust(false);
    setCustomerSearch('');
    setCustomerDropdownOpen(false);
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditSale = async (tx: TxRow) => {
    setEditingTx(tx);
    setBillType(tx.bill_type === 'credit' ? 'credit' : 'cash');
    setPartyId(tx.party_id ?? '');
    setCustomerName(tx.customer_name ?? '');
    setTxDate(tx.transaction_date);
    setTxTime((tx.transaction_time || '12:00:00').slice(0, 5));
    setAdvancePaid(String(tx.paid_amount ?? 0));
    const rawNotes = tx.notes ?? '';
    const pbMatch = rawNotes.match(/^\[Physical Bill #:\s*([^\]]+)\]\s*(.*)$/s);
    if (pbMatch) {
      setPhysicalBillNo(pbMatch[1].trim());
      setNotes(pbMatch[2].trim());
    } else {
      setPhysicalBillNo('');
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
        selling_price: String(it.line_total),
      }))
    );
    setQuickAddCust(false);
    setCustomerSearch(tx.party_id ? partyMap.get(tx.party_id)?.name ?? '' : '');
    setCustomerDropdownOpen(false);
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
              // Only suggest default price if user hasn't typed a manual selling price yet
              selling_price:
                l.selling_price === '' && prod?.sale_price && Number(prod.sale_price) > 0
                  ? String(prod.sale_price)
                  : l.selling_price,
            }
          : l
      )
    );
  };

  const handleUnitChange = (lineKey: string, nextUnitId: string) => {
    // Never overwrite manual selling_price when changing units!
    setLines((prev) =>
      prev.map((l) => (l.key === lineKey ? { ...l, unit_id: nextUnitId } : l))
    );
  };

  const applyVolumePreset = (lineKey: string, qty: string, unitShort: 'L' | 'ml') => {
    const targetUnit = units.find(
      (u) => u.short_name?.toLowerCase() === unitShort.toLowerCase()
    );
    if (!targetUnit) return;
    setLines((prev) =>
      prev.map((l) =>
        l.key === lineKey
          ? {
              ...l,
              quantity: qty,
              unit_id: targetUnit.id,
              // Never overwrite manual selling_price!
            }
          : l
      )
    );
  };

  const computedTotal = useMemo(() => {
    return lines.reduce((sum, l) => sum + Math.max(0, Number(l.selling_price || 0)), 0);
  }, [lines]);

  const handleQuickAddCustomer = async () => {
    if (!shop || !newCustName.trim()) return;
    const { data, error } = await supabase
      .from('parties')
      .insert({
        shop_id: shop.id,
        name: newCustName.trim(),
        phone: newCustPhone.trim() || null,
        whatsapp_number: newCustPhone.trim() || null,
        party_type: 'customer',
      })
      .select()
      .single();

    if (error || !data) {
      setFeedback({ type: 'error', text: error?.message || 'Could not add customer.' });
      return;
    }

    setCustomers((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
    setPartyId(data.id);
    setCustomerName(data.name);
    setCustomerSearch(data.name);
    setCustomerDropdownOpen(false);
    setNewCustName('');
    setNewCustPhone('');
    setQuickAddCust(false);
  };

  const handleSaveSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    setFeedback(null);

    if (billType === 'credit' && !partyId) {
      setFeedback({ type: 'error', text: 'Credit sale requires selecting or adding a customer.' });
      return;
    }

    const validLines = lines.filter(
      (l) => l.product_id && l.unit_id && Number(l.quantity) > 0 && Number(l.selling_price) >= 0
    );
    if (validLines.length === 0) {
      setFeedback({ type: 'error', text: 'Add at least one product with quantity > 0.' });
      return;
    }

    // Stock check for new bills
    const requestedByProduct = new Map<string, number>();
    for (const l of validLines) {
      const prod = productMap.get(l.product_id);
      const factor = getUnitConversionFactor(prod, l.unit_id, units, conversions);
      const qtyBase = Number(l.quantity) * factor;
      requestedByProduct.set(l.product_id, (requestedByProduct.get(l.product_id) ?? 0) + qtyBase);
    }

    for (const [pid, reqQty] of requestedByProduct.entries()) {
      const prod = productMap.get(pid);
      if (!prod) continue;
      if (!editingTx && Number(prod.current_stock ?? 0) <= 0) {
        setFeedback({ type: 'error', text: `"${prod.name}" is OUT OF STOCK.` });
        return;
      }
      if (!editingTx && reqQty > Number(prod.current_stock ?? 0) + 0.0001) {
        setFeedback({
          type: 'error',
          text: `Not enough stock for "${prod.name}". Available: ${formatNumber(prod.current_stock)} ${prod.base_unit_short_name}.`,
        });
        return;
      }
    }

    setSaving(true);
    const total = Number(computedTotal.toFixed(2));
    const paid = billType === 'cash' ? total : Math.min(total, Math.max(0, Number(advancePaid || 0)));
    const selectedParty = partyId ? partyMap.get(partyId) : null;
    const resolvedName = selectedParty ? selectedParty.name : customerName.trim() || 'Walk-in Customer';
    const timeFormatted = txTime.length === 5 ? `${txTime}:00` : txTime;

    let txId = editingTx?.id ?? '';

    const combinedNotes = [
      physicalBillNo.trim() ? `[Physical Bill #: ${physicalBillNo.trim()}]` : '',
      notes.trim(),
    ]
      .filter(Boolean)
      .join(' ') || null;

    if (editingTx) {
      const { error } = await supabase
        .from('business_transactions')
        .update({
          bill_type: billType,
          party_id: billType === 'credit' ? partyId : null,
          customer_name: resolvedName,
          transaction_date: txDate,
          transaction_time: timeFormatted,
          subtotal: total,
          discount: 0,
          tax: 0,
          total_amount: total,
          paid_amount: paid,
          notes: combinedNotes,
          status: 'posted',
        })
        .eq('id', editingTx.id);

      if (error) {
        setSaving(false);
        setFeedback({ type: 'error', text: error.message });
        return;
      }

      await supabase.from('transaction_items').delete().eq('transaction_id', editingTx.id);
    } else {
      const { data: inserted, error } = await supabase
        .from('business_transactions')
        .insert({
          shop_id: shop.id,
          transaction_type: 'sale',
          bill_type: billType,
          invoice_number: '', // Auto-generated by trigger
          party_id: billType === 'credit' ? partyId : null,
          customer_name: resolvedName,
          transaction_date: txDate,
          transaction_time: timeFormatted,
          subtotal: total,
          discount: 0,
          tax: 0,
          total_amount: total,
          paid_amount: paid,
          notes: combinedNotes,
          status: 'posted',
        })
        .select()
        .single();

      if (error || !inserted) {
        setSaving(false);
        setFeedback({ type: 'error', text: error?.message || 'Could not save sale.' });
        return;
      }
      txId = inserted.id;
    }

    // Compute FIFO cost from oldest remaining stock batches
    const [allTxRes, allMovRes] = await Promise.all([
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'posted'),
      supabase
        .from('stock_movements')
        .select('*')
        .eq('shop_id', shop.id),
    ]);
    const allPostedTx = (allTxRes.data ?? []).filter((t) => t.id !== editingTx?.id);
    let allTxItems: TxItemRow[] = [];
    if (allPostedTx.length > 0) {
      const { data } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          allPostedTx.map((t) => t.id)
        );
      allTxItems = data ?? [];
    }
    const fifoResult = computeFifoLedger({
      products,
      units,
      conversions,
      transactions: allPostedTx,
      transactionItems: allTxItems,
      stockMovements: allMovRes.data ?? [],
    });
    // Track remaining batches across multiple lines of the same product in this bill
    const workingBatchesByProduct = new Map(
      Array.from(fifoResult.batchesByProduct.entries()).map(([pid, list]) => [
        pid,
        list.map((b) => ({ ...b })),
      ])
    );

    const itemRows = validLines.map((l) => {
      const prod = productMap.get(l.product_id);
      const qty = Number(l.quantity);
      const lineTotal = Number(Number(l.selling_price || 0).toFixed(2));
      const unitPrice = qty > 0 ? Number((lineTotal / qty).toFixed(4)) : 0;
      const factor = getUnitConversionFactor(prod, l.unit_id, units, conversions);
      const qtyBase = qty * factor;

      const prodBatches = workingBatchesByProduct.get(l.product_id) ?? [];
      const fifoTotalCost = estimateFifoCostForDraftLine(
        prodBatches,
        qtyBase,
        Number(prod?.purchase_price || 0)
      );
      // Deduct from workingBatches so subsequent lines in same bill consume next batch
      let remToDeduct = qtyBase;
      for (const b of prodBatches) {
        if (remToDeduct <= 1e-9) break;
        if (b.remainingQtyBase <= 1e-9) continue;
        const take = Math.min(b.remainingQtyBase, remToDeduct);
        b.remainingQtyBase = Math.max(0, b.remainingQtyBase - take);
        remToDeduct -= take;
      }

      const costPerSoldUnit = qty > 0 ? Number((fifoTotalCost / qty).toFixed(4)) : 0;

      return {
        transaction_id: txId,
        product_id: l.product_id,
        unit_id: l.unit_id,
        quantity: qty,
        unit_price: unitPrice,
        line_discount: 0,
        line_total: lineTotal,
        cost_price: costPerSoldUnit,
      };
    });

    const { error: itemsErr } = await supabase.from('transaction_items').insert(itemRows);
    if (itemsErr) {
      setSaving(false);
      setFeedback({ type: 'error', text: itemsErr.message });
      return;
    }

    let uploadWarning: string | null = null;
    if (pendingFiles.length > 0) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: pendingFiles,
        recordType: 'transaction',
        recordId: txId,
        attachmentType: 'sale_bill',
        folder: 'sales',
      });
      if (upRes.failed.length > 0) {
        uploadWarning = `Sale saved, but ${upRes.failed.length} attachment(s) failed to upload (${upRes.failed.map((f) => `${f.fileName}: ${f.error}`).join('; ')}). You can retry uploading inside the bill below.`;
        setPendingFiles(upRes.failedFiles);
      } else {
        setPendingFiles([]);
      }
    }
    setSaving(false);

    if (uploadWarning) {
      setFeedback({ type: 'error', text: uploadWarning });
    } else if (pendingFiles.length > 0) {
      setFeedback({ type: 'success', text: 'Sale bill and attachment(s) saved permanently.' });
    }

    setModalOpen(false);
    await loadAll();

    // Automatically open the saved bill for quick Print / PDF / WhatsApp sharing
    const { data: savedTx } = await supabase
      .from('business_transactions')
      .select('*')
      .eq('id', txId)
      .single();
    if (savedTx) {
      await openViewBill(savedTx);
    }
  };

  const openViewBill = async (tx: TxRow) => {
    setViewTx(tx);
    const { data } = await supabase
      .from('transaction_items')
      .select('*')
      .eq('transaction_id', tx.id)
      .order('created_at', { ascending: true });
    setViewItems(data ?? []);
  };

  const handleDeleteOrCancel = async (tx: TxRow) => {
    if (!window.confirm(`Cancel bill ${tx.invoice_number}? Stock will be restored.`)) return;
    const { error } = await supabase
      .from('business_transactions')
      .update({ status: 'cancelled' })
      .eq('id', tx.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }
    await loadAll();
  };

  const viewParty = viewTx?.party_id ? partyMap.get(viewTx.party_id) : undefined;
  const viewBreakdown = viewTx
    ? getCustomerBillBalanceBreakdown(ledgerEntries, viewTx, payments)
    : { previousPending: 0, advanceCredit: 0, todayBill: 0, paidToday: 0, remainingToday: 0, totalOutstanding: 0 };

  const draftRawPrevPending = useMemo(() => {
    if (billType !== 'credit' || !partyId) return 0;
    return getCustomerCurrentBalance(ledgerEntries, partyId, editingTx?.id);
  }, [billType, partyId, ledgerEntries, editingTx?.id]);
  const draftPrevPending = Math.max(0, draftRawPrevPending);
  const draftAdvanceCredit = draftRawPrevPending < 0 ? Math.abs(draftRawPrevPending) : 0;
  const draftPaidToday = billType === 'cash' ? computedTotal : Math.min(computedTotal, Math.max(0, Number(advancePaid || 0)));
  const draftRemainingToday = Math.max(0, computedTotal - draftPaidToday);
  const draftTotalOutstanding = Math.max(0, draftRawPrevPending + draftRemainingToday);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Sales &amp; Billing</h1>
          <p className="text-sm text-slate-600">
            Fast Cash &amp; Credit sales with flexible Litre/ML units and manual selling prices.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setCalcOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-navy-900 text-sm font-semibold px-3.5 py-2.5 rounded-lg cursor-pointer"
          >
            <Calculator className="w-4 h-4 text-gold-600" />
            Calculator
          </button>
          <button
            type="button"
            onClick={openNewSale}
            className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            New Sale
          </button>
        </div>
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

      {/* Search & Filter */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bill # or customer..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
          />
        </div>
        <div className="flex gap-2">
          {(['all', 'cash', 'credit'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                typeFilter === t
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t === 'all' ? 'All Sales' : t === 'cash' ? 'Cash Sales' : 'Credit Sales'}
            </button>
          ))}
        </div>
      </div>

      {/* Sales Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Bill #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Loading sales...
                  </td>
                </tr>
              ) : filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No sales recorded yet. Click &quot;New Sale&quot; to make a bill.
                  </td>
                </tr>
              ) : (
                filteredSales.map((s) => {
                  const paid =
                    s.bill_type === 'cash' && Number(s.paid_amount) === 0
                      ? Number(s.total_amount)
                      : Number(s.paid_amount);
                  const balance = Math.max(0, Number(s.total_amount) - paid);
                  const custDisplay =
                    (s.party_id ? partyMap.get(s.party_id)?.name : null) ||
                    s.customer_name ||
                    'Walk-in Customer';
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-navy-900">{s.invoice_number}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateDisplay(s.transaction_date)}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{custDisplay}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                            s.bill_type === 'cash'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {s.bill_type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <DescriptionCell text={s.notes} />
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-navy-900">
                        {formatCurrency(s.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                        {formatCurrency(paid)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-amber-700">
                        {balance > 0 ? formatCurrency(balance) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void openViewBill(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Bill
                        </button>
                        <button
                          type="button"
                          onClick={() => void openEditSale(s)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteOrCancel(s)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Create / Edit Sale Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold">
                <Receipt className="w-4 h-4 text-gold-400" />
                <span>{editingTx ? `Edit Sale — ${editingTx.invoice_number}` : 'New Sale'}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCalcOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-navy-800 hover:bg-navy-700 text-gold-300 text-xs font-semibold cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  Calculator
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1 rounded hover:bg-navy-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveSale(e)} className="p-5 space-y-4 max-h-[85vh] overflow-y-auto">
              {/* Payment Type & Customer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Payment Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setBillType('cash')}
                      className={`py-2.5 rounded-lg text-sm font-bold border cursor-pointer ${
                        billType === 'cash'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Cash Sale
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillType('credit')}
                      className={`py-2.5 rounded-lg text-sm font-bold border cursor-pointer ${
                        billType === 'credit'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Credit Sale
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Date &amp; Time
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={txDate}
                      onChange={(e) => setTxDate(e.target.value)}
                      className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                    <input
                      type="time"
                      value={txTime}
                      onChange={(e) => setTxTime(e.target.value)}
                      className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                </div>
              </div>

              {billType === 'cash' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Walk-in Customer"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              ) : (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-amber-900">
                      Select Customer (Required for Credit) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setQuickAddCust((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-navy-900 hover:underline cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {quickAddCust ? 'Cancel New' : '+ New Customer'}
                    </button>
                  </div>

                  {quickAddCust ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={newCustName}
                        onChange={(e) => setNewCustName(e.target.value)}
                        placeholder="Customer Name *"
                        className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                      />
                      <input
                        type="text"
                        value={newCustPhone}
                        onChange={(e) => setNewCustPhone(e.target.value)}
                        placeholder="Phone / WhatsApp"
                        className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleQuickAddCustomer()}
                        className="px-3 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                      >
                        Save Customer
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="relative">
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={customerSearch}
                            onFocus={() => setCustomerDropdownOpen(true)}
                            onChange={(e) => {
                              setCustomerSearch(e.target.value);
                              setCustomerDropdownOpen(true);
                              if (!e.target.value.trim()) {
                                setPartyId('');
                              }
                            }}
                            placeholder="Search customer by name or phone..."
                            className="w-full pl-9 pr-8 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-gold-500"
                          />
                          {(customerSearch || partyId) && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomerSearch('');
                                setPartyId('');
                                setCustomerDropdownOpen(true);
                              }}
                              aria-label="Clear customer"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {customerDropdownOpen && (
                          <div className="absolute z-30 mt-1 w-full max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
                            {customers
                              .filter((c) => {
                                const q = customerSearch.trim().toLowerCase();
                                if (!q) return true;
                                return (
                                  c.name.toLowerCase().includes(q) ||
                                  (c.phone ?? '').toLowerCase().includes(q)
                                );
                              })
                              .map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    setPartyId(c.id);
                                    setCustomerSearch(`${c.name}${c.phone ? ` (${c.phone})` : ''}`);
                                    setCustomerDropdownOpen(false);
                                  }}
                                  className={`w-full text-left px-3 py-2 text-sm hover:bg-slate-50 cursor-pointer flex items-center justify-between ${
                                    partyId === c.id ? 'bg-navy-900 text-white hover:bg-navy-900' : 'text-slate-800'
                                  }`}
                                >
                                  <span className="font-medium truncate">{c.name}</span>
                                  {c.phone && (
                                    <span
                                      className={`text-xs ml-2 shrink-0 ${
                                        partyId === c.id ? 'text-gold-300' : 'text-slate-500'
                                      }`}
                                    >
                                      {c.phone}
                                    </span>
                                  )}
                                </button>
                              ))}
                            {customers.filter((c) => {
                              const q = customerSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                c.name.toLowerCase().includes(q) ||
                                (c.phone ?? '').toLowerCase().includes(q)
                              );
                            }).length === 0 && (
                              <div className="px-3 py-2.5 text-xs text-slate-500 text-center">
                                No matching customer found. Click &quot;+ New Customer&quot; to add.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <div>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={advancePaid}
                          onChange={(e) => setAdvancePaid(e.target.value)}
                          placeholder="Advance Paid Now (Rs)"
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                        />
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Amount paid upfront (leave 0 if full Credit)
                        </div>
                      </div>
                    </div>
                  )}

                  {partyId && (
                    <div className="bg-white border border-amber-200 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                      <div>
                        <div className="text-slate-500">Previous Pending</div>
                        <div className="font-bold text-navy-900">{formatCurrency(draftPrevPending)}</div>
                        {draftAdvanceCredit > 0 && (
                          <div className="text-[10px] font-semibold text-emerald-700">
                            Advance: {formatCurrency(draftAdvanceCredit)}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-slate-500">Today&apos;s Bill</div>
                        <div className="font-bold text-navy-900">{formatCurrency(computedTotal)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Paid Today</div>
                        <div className="font-bold text-emerald-700">{formatCurrency(draftPaidToday)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Remaining Today</div>
                        <div className="font-bold text-amber-700">{formatCurrency(draftRemainingToday)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 font-semibold">Total Outstanding</div>
                        <div className="font-extrabold text-red-700">{formatCurrency(draftTotalOutstanding)}</div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Items List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Products
                  </label>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => [...prev, emptyLine()])}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-navy-900 hover:text-gold-600 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Item
                  </button>
                </div>

                {lines.map((line) => {
                  const prod = productMap.get(line.product_id);
                  const compatUnits = getCompatibleUnits(prod);
                  const isVolume = prod?.unit_category === 'volume';
                  const isLitre = prod?.base_unit_short_name?.toLowerCase() === 'l';
                  return (
                    <div
                      key={line.key}
                      className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Product
                          </label>
                          <SearchableSelect
                            required
                            value={line.product_id}
                            onChange={(val) => handleProductChange(line.key, val)}
                            placeholder="Search Product"
                            options={products.map((p) => ({
                              value: p.id ?? '',
                              label: p.name ?? '',
                              subLabel: `${formatNumber(p.current_stock)} ${p.base_unit_short_name ?? ''}`,
                            }))}
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Quantity
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0.0001"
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
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Unit
                          </label>
                          <select
                            value={line.unit_id}
                            onChange={(e) => handleUnitChange(line.key, e.target.value)}
                            required
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                          >
                            <option value="">Unit</option>
                            {compatUnits.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.short_name || u.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-navy-900 mb-1">
                            Selling Price (Rs) *
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            required
                            placeholder="Enter Rs"
                            value={line.selling_price}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.key === line.key ? { ...l, selling_price: e.target.value } : l
                                )
                              )
                            }
                            className="w-full px-2.5 py-2 border border-navy-300 rounded-lg text-sm font-bold text-navy-900 bg-white focus:ring-2 focus:ring-gold-500"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) => prev.filter((l) => l.key !== line.key))
                              }
                              className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {prod && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <div>
                            Stock:{' '}
                            <strong className={prod.is_out_of_stock ? 'text-red-600' : 'text-emerald-700'}>
                              {formatNumber(prod.current_stock)} {prod.base_unit_short_name}
                              {isLitre && Number(prod.current_stock) > 0
                                ? ` (${formatNumber(Number(prod.current_stock) * 1000, 0)} ml)`
                                : ''}
                            </strong>
                            {' · '}
                            Default Rate: {formatCurrency(prod.sale_price)}/{prod.base_unit_short_name}
                          </div>

                          {isVolume && (
                            <div className="flex flex-wrap gap-1">
                              {[
                                { label: '1 L', qty: '1', unit: 'L' as const },
                                { label: '500 ml', qty: '500', unit: 'ml' as const },
                                { label: '200 ml', qty: '200', unit: 'ml' as const },
                                { label: '100 ml', qty: '100', unit: 'ml' as const },
                                { label: '1 L 200 ml', qty: '1.2', unit: 'L' as const },
                              ].map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() =>
                                    applyVolumePreset(line.key, preset.qty, preset.unit)
                                  }
                                  className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:border-navy-600 text-[11px] font-semibold text-slate-700 cursor-pointer"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Physical Bill # & Description (Optional) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Handwritten / Physical Bill # (Optional)
                  </label>
                  <input
                    type="text"
                    value={physicalBillNo}
                    onChange={(e) => setPhysicalBillNo(e.target.value)}
                    placeholder="e.g., Book-104"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Description / Purpose (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Oil supplied for generator, Workshop delivery..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <PendingFilePicker
                files={pendingFiles}
                onChange={setPendingFiles}
                label="Upload Handwritten Bill Picture or PDF (Optional)"
              />

              {/* Total & Save */}
              <div className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">Total Bill Amount</div>
                  <div className="text-2xl font-extrabold text-navy-900">
                    {formatCurrency(computedTotal)}
                  </div>
                </div>
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Save & Generate Bill'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bill View / PDF / WhatsApp Modal */}
      {viewTx && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Bill — {viewTx.invoice_number}</div>
              <button
                type="button"
                onClick={() => setViewTx(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="no-print flex flex-wrap items-center justify-between gap-3">
                <DocumentActionsBar
                  targetRef={billPrintRef}
                  fileName={`Bill-${viewTx.invoice_number}`}
                  attachmentRecordType="transaction"
                  attachmentRecordId={viewTx.id}
                  recipientName={viewParty?.name || viewTx.customer_name || 'Customer'}
                  recipientPhone={viewParty?.whatsapp_number || viewParty?.phone}
                  whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'}*\nBill #: ${viewTx.invoice_number}\nDate: ${formatDateDisplay(viewTx.transaction_date)}\n${viewTx.party_id ? `Previous Pending: ${formatCurrency(viewBreakdown.previousPending)}\n` : ''}Today's Bill: ${formatCurrency(viewBreakdown.todayBill)}\nPaid Today: ${formatCurrency(viewBreakdown.paidToday)}\nRemaining Today: ${formatCurrency(viewBreakdown.remainingToday)}\n*Total Outstanding Balance: ${formatCurrency(viewBreakdown.totalOutstanding)}*`}
                />
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-900 bg-slate-100 border border-slate-300 rounded-lg px-3 py-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showUnitPrice}
                    onChange={(e) => setShowUnitPrice(e.target.checked)}
                    className="w-4 h-4 accent-navy-900 cursor-pointer"
                  />
                  <span>Show Unit Price on Bill</span>
                </label>
              </div>

              <div
                ref={billPrintRef}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle={viewTx.bill_type === 'credit' ? 'CREDIT BILL' : 'CASH BILL'}
                  documentMeta={`Bill #: ${viewTx.invoice_number}`}
                />

                <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 py-3">
                  <div>
                    <div className="text-slate-500">Customer</div>
                    <div className="font-bold text-navy-900 text-sm">
                      {viewParty?.name || viewTx.customer_name || 'Walk-in Customer'}
                    </div>
                    {viewParty?.phone && <div className="text-slate-600">{viewParty.phone}</div>}
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500">Date &amp; Time</div>
                    <div className="font-semibold text-navy-900">
                      {formatDateDisplay(viewTx.transaction_date)} ·{' '}
                      {(viewTx.transaction_time || '').slice(0, 5)}
                    </div>
                    <div className="mt-0.5">
                      Payment:{' '}
                      <strong className="uppercase">
                        {viewTx.bill_type === 'credit' ? 'Credit' : 'Cash'}
                      </strong>
                    </div>
                  </div>
                </div>

                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Product</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-left">Unit</th>
                      {showUnitPrice && <th className="px-3 py-2 text-right">Unit Price</th>}
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewItems.map((it) => {
                      const prod = productMap.get(it.product_id);
                      const u = unitMap.get(it.unit_id);
                      return (
                        <tr key={it.id}>
                          <td className="px-3 py-2 font-medium text-navy-900">
                            {prod?.name || 'Product'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatNumber(it.quantity)}
                          </td>
                          <td className="px-3 py-2 text-left">
                            {u?.short_name || u?.name || ''}
                          </td>
                          {showUnitPrice && (
                            <td className="px-3 py-2 text-right">
                              {formatCurrency(it.unit_price)}
                            </td>
                          )}
                          <td className="px-3 py-2 text-right font-bold">
                            {formatCurrency(it.line_total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {viewTx.notes && (
                  <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <span className="font-semibold text-navy-900">Description: </span>
                    {viewTx.notes}
                  </div>
                )}

                <div className="border-t border-slate-200 pt-3 space-y-1.5 text-sm max-w-sm ml-auto">
                  {viewTx.party_id && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Previous Pending Balance</span>
                      <span className="font-bold text-slate-800">
                        {formatCurrency(viewBreakdown.previousPending)}
                      </span>
                    </div>
                  )}
                  {viewTx.party_id && viewBreakdown.advanceCredit > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Previous Advance Credit</span>
                      <span className="font-bold text-emerald-700">
                        {formatCurrency(viewBreakdown.advanceCredit)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-600">Today&apos;s Bill Amount</span>
                    <span className="font-extrabold text-navy-900">
                      {formatCurrency(viewBreakdown.todayBill)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Amount Paid Today</span>
                    <span className="font-bold text-emerald-700">
                      {formatCurrency(viewBreakdown.paidToday)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Remaining from Today&apos;s Bill</span>
                    <span className="font-bold text-amber-700">
                      {formatCurrency(viewBreakdown.remainingToday)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t-2 border-navy-900 pt-1.5">
                    <span className="font-bold text-navy-900">Total Outstanding Balance</span>
                    <span className="font-extrabold text-red-700 text-base">
                      {formatCurrency(viewBreakdown.totalOutstanding)}
                    </span>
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

      <SimpleCalculator open={calcOpen} onClose={() => setCalcOpen(false)} />
    </div>
  );
};

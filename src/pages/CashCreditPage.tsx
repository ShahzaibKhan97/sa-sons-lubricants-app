import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Ban, Banknote, CreditCard, Edit3, Plus, Receipt, Search, User, UserPlus, X } from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { CustomerProfileModal } from '../components/CustomerProfileModal';
import { DescriptionCell } from '../components/DescriptionCell';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PartyRow = Tables<'parties'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type PaymentRow = Tables<'payments'>;
type LedgerRow = Tables<'party_ledger_entries'>;
type ProductRow = Tables<'products'>;
type UnitRow = Tables<'units'>;

export const CashCreditPage: React.FC = () => {
  const { shop, logoUrl, user } = useAuth();
  const receiptPrintRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'credit' | 'cash' | 'receipts'>('credit');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [customers, setCustomers] = useState<PartyRow[]>([]);
  const [sales, setSales] = useState<TxRow[]>([]);
  const [saleItems, setSaleItems] = useState<TxItemRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerRow[]>([]);

  // Receive Credit Payment Modal
  const [receiveCustomer, setReceiveCustomer] = useState<PartyRow | null>(null);
  const [receiveBalance, setReceiveBalance] = useState(0);
  const [receiveAmount, setReceiveAmount] = useState('');
  const [receiveDate, setReceiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [receiveMethod, setReceiveMethod] = useState<
    'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'
  >('cash');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveFiles, setReceiveFiles] = useState<File[]>([]);
  const [savingPayment, setSavingPayment] = useState(false);
  const [viewReceiptPayment, setViewReceiptPayment] = useState<PaymentRow | null>(null);

  // Add Customer Modal
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [savingCust, setSavingCust] = useState(false);

  // Edit Payment Description Modal
  const [editingPayment, setEditingPayment] = useState<PaymentRow | null>(null);
  const [editPaymentNotes, setEditPaymentNotes] = useState('');
  const [savingEditPayment, setSavingEditPayment] = useState(false);

  // Customer Profile Modal
  const [profileCustomer, setProfileCustomer] = useState<PartyRow | null>(null);

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [custRes, salesRes, prodRes, unitRes, payRes, ledgerRes] = await Promise.all([
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['customer', 'both'])
        .order('name', { ascending: true }),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .eq('status', 'posted')
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('products').select('*').eq('shop_id', shop.id),
      supabase.from('units').select('*').eq('shop_id', shop.id),
      supabase
        .from('payments')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'active')
        .eq('payment_type', 'received')
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('party_ledger_entries')
        .select('*')
        .eq('shop_id', shop.id),
    ]);

    const sRows = salesRes.data ?? [];
    let items: TxItemRow[] = [];
    if (sRows.length > 0) {
      const { data } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          sRows.map((s) => s.id)
        );
      items = data ?? [];
    }

    setCustomers(custRes.data ?? []);
    setSales(sRows);
    setSaleItems(items);
    setProducts(prodRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setPayments(payRes.data ?? []);
    setLedgerEntries(ledgerRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id]);

  const productMap = useMemo(() => {
    const m = new Map<string, ProductRow>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const unitMap = useMemo(() => {
    const m = new Map<string, UnitRow>();
    for (const u of units) m.set(u.id, u);
    return m;
  }, [units]);

  const partyMap = useMemo(() => {
    const m = new Map<string, PartyRow>();
    for (const c of customers) m.set(c.id, c);
    return m;
  }, [customers]);

  // Customer-wise credit summary
  const customerCreditRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .map((c) => {
        const custCreditSales = sales.filter(
          (s) => s.party_id === c.id && s.bill_type !== 'cash'
        );
        const custTxIds = new Set(custCreditSales.map((s) => s.id));
        const custItems = saleItems.filter((it) => custTxIds.has(it.transaction_id));
        const productSummary = Array.from(
          new Set(
            custItems.map((it) => {
              const p = productMap.get(it.product_id);
              const u = unitMap.get(it.unit_id);
              return `${p?.name || 'Item'} (${formatNumber(it.quantity)} ${u?.short_name || ''})`;
            })
          )
        ).join(', ');

        const totalPurchased = custCreditSales.reduce(
          (sum, s) => sum + Number(s.total_amount || 0),
          0
        );
        const custPaymentRows = payments.filter((p) => p.party_id === c.id);
        const linkedByTx = new Map<string, number>();
        for (const p of custPaymentRows) {
          if (p.transaction_id) {
            linkedByTx.set(
              p.transaction_id,
              (linkedByTx.get(p.transaction_id) ?? 0) + Number(p.amount || 0)
            );
          }
        }
        const upfrontOnBills = custCreditSales.reduce((sum, s) => {
          const linked = linkedByTx.get(s.id) ?? 0;
          return sum + Math.max(0, Number(s.paid_amount || 0) - linked);
        }, 0);
        const directPayments = custPaymentRows.reduce(
          (sum, p) => sum + Number(p.amount || 0),
          0
        );

        const ledgerBal = ledgerEntries
          .filter((l) => l.party_id === c.id)
          .reduce((sum, l) => sum + Number(l.debit || 0) - Number(l.credit || 0), 0);

        // Non-destructive duplicate payment check (same amount + date for same customer)
        const paySigCounts = new Map<string, number>();
        for (const p of custPaymentRows) {
          const sig = `${Number(p.amount || 0).toFixed(2)}|${p.payment_date}`;
          paySigCounts.set(sig, (paySigCounts.get(sig) ?? 0) + 1);
        }
        const hasDuplicatePayments = Array.from(paySigCounts.values()).some((cnt) => cnt > 1);

        // Ledger vs transaction-based reconciliation check (excluding opening/adjustments)
        const openingAndAdj = ledgerEntries
          .filter(
            (l) =>
              l.party_id === c.id &&
              (l.entry_type === 'opening_balance' || l.entry_type === 'adjustment')
          )
          .reduce((sum, l) => sum + Number(l.debit || 0) - Number(l.credit || 0), 0);
        const expectedBal = openingAndAdj + totalPurchased - (upfrontOnBills + directPayments);
        const hasLedgerMismatch = Math.abs(ledgerBal - expectedBal) > 0.5;

        const descriptions = [
          ...custCreditSales.map((s) => s.notes?.trim()).filter(Boolean),
          ...payments
            .filter((p) => p.party_id === c.id)
            .map((p) => p.notes?.trim())
            .filter(Boolean),
        ] as string[];
        const latestDescription = descriptions[0] ?? '';

        const latestBill = custCreditSales[0];
        const latestBillAmount = latestBill ? Number(latestBill.total_amount || 0) : 0;
        const linkedForLatest = new Set(
          payments.filter((p) => latestBill && p.transaction_id === latestBill.id).map((p) => p.id)
        );
        const rawPrev = latestBill
          ? ledgerEntries
              .filter(
                (l) =>
                  l.party_id === c.id &&
                  l.transaction_id !== latestBill.id &&
                  (!l.payment_id || !linkedForLatest.has(l.payment_id)) &&
                  (l.entry_type === 'opening_balance' ||
                    l.entry_date < latestBill.transaction_date ||
                    (l.entry_date === latestBill.transaction_date &&
                      l.created_at <= latestBill.created_at))
              )
              .reduce((sum, l) => sum + Number(l.debit || 0) - Number(l.credit || 0), 0)
          : Math.max(0, ledgerBal);
        const previousBalance = Math.max(0, rawPrev);

        return {
          customer: c,
          productSummary,
          latestDescription,
          previousBalance,
          latestBillAmount,
          totalPurchased,
          totalPaid: upfrontOnBills + directPayments,
          remainingBalance: Math.max(0, ledgerBal),
          advanceCredit: ledgerBal < 0 ? Math.abs(ledgerBal) : 0,
          hasDuplicatePayments,
          hasLedgerMismatch,
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.customer.name.toLowerCase().includes(q) ||
          (row.customer.phone ?? '').toLowerCase().includes(q) ||
          row.productSummary.toLowerCase().includes(q) ||
          row.latestDescription.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.remainingBalance - a.remainingBalance);
  }, [customers, sales, saleItems, payments, ledgerEntries, productMap, unitMap, search]);

  const cashSalesList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales
      .filter((s) => s.bill_type === 'cash')
      .filter((s) => {
        if (!q) return true;
        return (
          s.invoice_number.toLowerCase().includes(q) ||
          (s.customer_name ?? '').toLowerCase().includes(q) ||
          (s.notes ?? '').toLowerCase().includes(q)
        );
      });
  }, [sales, search]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (!q) return true;
      const custNameStr = partyMap.get(p.party_id)?.name ?? '';
      return (
        custNameStr.toLowerCase().includes(q) ||
        (p.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [payments, partyMap, search]);

  const duplicatePaymentIds = useMemo(() => {
    const groups = new Map<string, PaymentRow[]>();
    for (const p of payments) {
      const sig = `${p.party_id}|${Number(p.amount || 0).toFixed(2)}|${p.payment_date}`;
      const list = groups.get(sig) ?? [];
      list.push(p);
      groups.set(sig, list);
    }
    const ids = new Set<string>();
    for (const list of groups.values()) {
      if (list.length > 1) {
        for (const p of list) ids.add(p.id);
      }
    }
    return ids;
  }, [payments]);

  const handleVoidDuplicatePayment = async (p: PaymentRow) => {
    const custNameStr = partyMap.get(p.party_id)?.name ?? 'Customer';
    const reason = window.prompt(
      `Void payment of ${formatCurrency(p.amount)} from ${custNameStr} (${formatDateDisplay(p.payment_date)})?\nEnter reason (record stays safely in history as void):`,
      'Duplicate payment entry'
    );
    if (!reason || !reason.trim()) return;
    const { error } = await supabase
      .from('payments')
      .update({ status: 'void', void_reason: reason.trim() })
      .eq('id', p.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text: `Payment voided (${formatCurrency(p.amount)}). Ledger balance updated safely.`,
      });
      await loadAll();
    }
  };

  const totalCashSales = useMemo(
    () =>
      sales
        .filter((s) => s.bill_type === 'cash')
        .reduce((sum, s) => sum + Number(s.total_amount || 0), 0),
    [sales]
  );

  const totalCreditPaymentsReceived = useMemo(
    () => payments.reduce((sum, p) => sum + Number(p.amount || 0), 0),
    [payments]
  );

  const totalRemainingCredit = useMemo(
    () => customerCreditRows.reduce((sum, r) => sum + r.remainingBalance, 0),
    [customerCreditRows]
  );

  const openReceivePayment = (c: PartyRow, balance: number) => {
    setReceiveCustomer(c);
    setReceiveBalance(balance);
    setReceiveAmount(balance > 0 ? String(balance) : '');
    setReceiveDate(new Date().toISOString().slice(0, 10));
    setReceiveMethod('cash');
    setReceiveNotes('');
    setReceiveFiles([]);
    setFeedback(null);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !receiveCustomer) return;
    const amt = Number(receiveAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFeedback({ type: 'error', text: 'Enter a valid received amount > 0.' });
      return;
    }

    const receiptRef = `RCPT-${Date.now().toString().slice(-6)}`;
    setSavingPayment(true);
    const { data: insertedPay, error } = await supabase
      .from('payments')
      .insert({
        shop_id: shop.id,
        party_id: receiveCustomer.id,
        payment_type: 'received',
        payment_method: receiveMethod,
        amount: amt,
        payment_date: receiveDate,
        reference_number: receiptRef,
        notes: receiveNotes.trim() || `Credit payment from ${receiveCustomer.name}`,
        status: 'active',
      })
      .select()
      .single();

    if (error) {
      setSavingPayment(false);
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    let uploadWarning: string | null = null;
    const hadFiles = receiveFiles.length > 0;
    if (insertedPay && hadFiles) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: receiveFiles,
        recordType: 'payment',
        recordId: insertedPay.id,
        attachmentType: 'payment_screenshot',
        folder: 'payments',
      });
      if (upRes.failed.length > 0) {
        uploadWarning = `Payment recorded, but ${upRes.failed.length} proof file(s) failed (${upRes.failed.map((f) => `${f.fileName}: ${f.error}`).join('; ')}). Retry inside the receipt below.`;
        setReceiveFiles(upRes.failedFiles);
      } else {
        setReceiveFiles([]);
      }
    }
    setSavingPayment(false);

    setReceiveCustomer(null);
    if (uploadWarning) {
      setFeedback({ type: 'error', text: uploadWarning });
    } else {
      setFeedback({
        type: 'success',
        text: `Received ${formatCurrency(amt)} from ${receiveCustomer.name}. Balance & Cash updated (not counted as new sale).${hadFiles ? ' Proof uploaded permanently.' : ''}`,
      });
    }
    await loadAll();
    if (insertedPay) {
      setViewReceiptPayment(insertedPay);
    }
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !custName.trim()) return;
    setSavingCust(true);
    const { error } = await supabase.from('parties').insert({
      shop_id: shop.id,
      name: custName.trim(),
      phone: custPhone.trim() || null,
      whatsapp_number: custPhone.trim() || null,
      party_type: 'customer',
    });
    setSavingCust(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }
    setCustName('');
    setCustPhone('');
    setAddCustOpen(false);
    await loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Cash &amp; Credit</h1>
          <p className="text-sm text-slate-600">
            Track Cash sales, Customer Credit balances, and receive credit payments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddCustOpen(true)}
          className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <UserPlus className="w-4 h-4 text-gold-400" />
          Add Customer
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">Total Cash Sales</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {formatCurrency(totalCashSales)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">
            Credit Payments Received
          </div>
          <div className="text-2xl font-bold text-navy-900 mt-1">
            {formatCurrency(totalCreditPaymentsReceived)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Added to cash, not new sales</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">
            Total Remaining Credit
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-1">
            {formatCurrency(totalRemainingCredit)}
          </div>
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

      {(duplicatePaymentIds.size > 0 ||
        customerCreditRows.some((r) => r.hasLedgerMismatch)) && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Account Check Notice:</strong>{' '}
              {duplicatePaymentIds.size > 0 &&
                `${duplicatePaymentIds.size} possible duplicate payment entries detected (same customer, amount & date). `}
              {customerCreditRows.some((r) => r.hasLedgerMismatch) &&
                `Some customer ledger totals differ from billed totals minus payments. `}
              Review entries in Cash Receiving Record — nothing is auto-deleted.
            </div>
          </div>
          {tab !== 'receipts' && duplicatePaymentIds.size > 0 && (
            <button
              type="button"
              onClick={() => setTab('receipts')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Review Payments
            </button>
          )}
        </div>
      )}

      {/* Tabs & Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('credit')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'credit'
                ? 'bg-navy-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            Credit Customers
          </button>
          <button
            type="button"
            onClick={() => setTab('cash')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'cash'
                ? 'bg-navy-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Banknote className="w-3.5 h-3.5" />
            Cash Sales
          </button>
          <button
            type="button"
            onClick={() => setTab('receipts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'receipts'
                ? 'bg-navy-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Cash Receiving Record
          </button>
        </div>

        <div className="relative max-w-xs w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
      </div>

      {/* Tab Content */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'credit' && (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Products Purchased</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Previous Bal</th>
                  <th className="px-4 py-3 text-right">New / Latest Bill</th>
                  <th className="px-4 py-3 text-right">Amount Paid</th>
                  <th className="px-4 py-3 text-right">Total Outstanding</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      Loading...
                    </td>
                  </tr>
                ) : customerCreditRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      No customers found.
                    </td>
                  </tr>
                ) : (
                  customerCreditRows.map((row) => (
                    <tr key={row.customer.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setProfileCustomer(row.customer)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-bold text-navy-900 group-hover:text-gold-600 group-hover:underline flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-navy-700" />
                            <span>{row.customer.name}</span>
                            {(row.hasDuplicatePayments || row.hasLedgerMismatch) && (
                              <span
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold"
                                title="Check Cash Receiving Record for possible duplicate or mismatched entry"
                              >
                                Check
                              </span>
                            )}
                          </div>
                          {row.customer.phone && (
                            <div className="text-xs text-slate-500 pl-5">{row.customer.phone}</div>
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                        {row.productSummary || '-'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <DescriptionCell text={row.latestDescription} />
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700 font-medium">
                        {formatCurrency(row.previousBalance)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-navy-900">
                        {formatCurrency(row.latestBillAmount)}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                        {formatCurrency(row.totalPaid)}
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold text-red-700">
                        <div>{formatCurrency(row.remainingBalance)}</div>
                        {row.advanceCredit > 0 && (
                          <div className="text-[10px] font-semibold text-emerald-700">
                            Advance: {formatCurrency(row.advanceCredit)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setProfileCustomer(row.customer)}
                          className="px-2.5 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => openReceivePayment(row.customer, row.remainingBalance)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Receive Payment
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'cash' && (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Cash Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cashSalesList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No cash sales found.
                    </td>
                  </tr>
                ) : (
                  cashSalesList.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-navy-900">{s.invoice_number}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateDisplay(s.transaction_date)}
                      </td>
                      <td className="px-4 py-3">{s.customer_name || 'Walk-in Customer'}</td>
                      <td className="px-4 py-3 text-xs">
                        <DescriptionCell text={s.notes} />
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-700">
                        {formatCurrency(s.total_amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'receipts' && (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Amount Received</th>
                  <th className="px-4 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No credit payments received yet.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map((p) => {
                    const isDup = duplicatePaymentIds.has(p.id);
                    return (
                    <tr key={p.id} className={isDup ? 'bg-amber-50/70 hover:bg-amber-50' : 'hover:bg-slate-50/70'}>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateDisplay(p.payment_date)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-navy-900">
                        <span>{partyMap.get(p.party_id)?.name || 'Customer'}</span>
                        {isDup && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-bold">
                            Possible Duplicate
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <DescriptionCell text={p.notes} />
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-700">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setViewReceiptPayment(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                          title="View / PDF / WhatsApp Receipt"
                        >
                          <Receipt className="w-3.5 h-3.5 text-gold-400" />
                          Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPayment(p);
                            setEditPaymentNotes(p.notes ?? '');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                          title="Edit description"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleVoidDuplicatePayment(p)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                          title="Void payment (reverses ledger safely without deleting)"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {isDup ? 'Void Dup' : ''}
                        </button>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Receive Credit Payment Modal */}
      {receiveCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-emerald-700 text-white px-5 py-4 flex items-center justify-between">
              <div className="font-bold">Receive Credit — {receiveCustomer.name}</div>
              <button
                type="button"
                onClick={() => setReceiveCustomer(null)}
                className="p-1 rounded hover:bg-emerald-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSavePayment(e)} className="p-5 space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm">
                Remaining Balance:{' '}
                <strong className="text-amber-800">{formatCurrency(receiveBalance)}</strong>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Amount Received (Rs) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={receiveAmount}
                  onChange={(e) => setReceiveAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={receiveDate}
                    onChange={(e) => setReceiveDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
                  <select
                    value={receiveMethod}
                    onChange={(e) =>
                      setReceiveMethod(
                        e.target.value as 'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'
                      )
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="jazzcash">JazzCash</option>
                    <option value="easypaisa">Easypaisa</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description / Reason (Optional)
                </label>
                <input
                  type="text"
                  value={receiveNotes}
                  onChange={(e) => setReceiveNotes(e.target.value)}
                  placeholder="e.g., Payment received against previous bill, Advance payment..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <PendingFilePicker
                files={receiveFiles}
                onChange={setReceiveFiles}
                label="Upload Payment Proof / Screenshot (Optional)"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReceiveCustomer(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPayment}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingPayment ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      {addCustOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="font-bold">Add Customer</div>
              <button
                type="button"
                onClick={() => setAddCustOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleAddCustomer(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone / WhatsApp
                </label>
                <input
                  type="text"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddCustOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCust}
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingCust ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Edit Payment Description Modal */}
      {editingPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="font-bold">Edit Payment Description</div>
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingEditPayment(true);
                const { error } = await supabase
                  .from('payments')
                  .update({ notes: editPaymentNotes.trim() || null })
                  .eq('id', editingPayment.id);
                setSavingEditPayment(false);
                if (error) {
                  setFeedback({ type: 'error', text: error.message });
                  return;
                }
                setEditingPayment(null);
                setFeedback({ type: 'success', text: 'Payment description updated.' });
                await loadAll();
              }}
              className="p-5 space-y-4"
            >
              <div className="text-xs text-slate-600">
                Customer:{' '}
                <strong className="text-navy-900">
                  {partyMap.get(editingPayment.party_id)?.name || 'Customer'}
                </strong>{' '}
                · Amount:{' '}
                <strong className="text-emerald-700">
                  {formatCurrency(editingPayment.amount)}
                </strong>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description / Reason
                </label>
                <textarea
                  rows={3}
                  value={editPaymentNotes}
                  onChange={(e) => setEditPaymentNotes(e.target.value)}
                  placeholder="Enter payment description..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPayment(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEditPayment}
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingEditPayment ? 'Saving...' : 'Save Description'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Customer Profile & Khata Modal */}
      {profileCustomer && (
        <CustomerProfileModal
          customer={profileCustomer}
          sales={sales}
          saleItems={saleItems}
          payments={payments}
          ledgerEntries={ledgerEntries}
          products={products}
          units={units}
          onClose={() => setProfileCustomer(null)}
          onReceivePayment={(c, bal) => {
            setProfileCustomer(null);
            openReceivePayment(c, bal);
          }}
        />
      )}

      {/* Payment Receipt & Proof Attachment Modal */}
      {viewReceiptPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">
                Payment Receipt — {viewReceiptPayment.reference_number || 'RECEIPT'}
              </div>
              <button
                type="button"
                onClick={() => setViewReceiptPayment(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {(() => {
                const cust = partyMap.get(viewReceiptPayment.party_id);
                const remBal = Math.max(
                  0,
                  ledgerEntries
                    .filter((l) => l.party_id === viewReceiptPayment.party_id)
                    .reduce((s, l) => s + Number(l.debit || 0) - Number(l.credit || 0), 0)
                );
                const rcptNo = viewReceiptPayment.reference_number || `RCPT-${viewReceiptPayment.id.slice(0, 6).toUpperCase()}`;
                return (
                  <>
                    <DocumentActionsBar
                      targetRef={receiptPrintRef}
                      fileName={`Receipt-${rcptNo}`}
                      attachmentRecordType="payment"
                      attachmentRecordId={viewReceiptPayment.id}
                      recipientName={cust?.name || 'Customer'}
                      recipientPhone={cust?.whatsapp_number || cust?.phone}
                      whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Payment Receipt*\nReceipt #: ${rcptNo}\nCustomer: ${cust?.name || 'Customer'}\nDate: ${formatDateDisplay(viewReceiptPayment.payment_date)}\nAmount Received: ${formatCurrency(viewReceiptPayment.amount)}\nMethod: ${viewReceiptPayment.payment_method.replace('_', ' ')}\nRemaining Balance: ${formatCurrency(remBal)}`}
                    />
                    <div ref={receiptPrintRef} className="border border-slate-200 rounded-xl p-5 space-y-3 bg-white">
                      <BusinessHeader
                        shop={shop}
                        logoUrl={logoUrl}
                        documentTitle="PAYMENT RECEIPT"
                        documentMeta={`Receipt #: ${rcptNo}`}
                      />
                      <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 py-3">
                        <div>
                          <div className="text-slate-500">Customer Name</div>
                          <div className="font-bold text-navy-900 text-sm">{cust?.name || 'Customer'}</div>
                          {cust?.phone && <div className="text-slate-600">{cust.phone}</div>}
                        </div>
                        <div className="text-right">
                          <div className="text-slate-500">Date &amp; Time</div>
                          <div className="font-semibold text-navy-900">
                            {formatDateDisplay(viewReceiptPayment.payment_date)} · {(viewReceiptPayment.payment_time || '').slice(0, 5)}
                          </div>
                          <div className="uppercase mt-0.5">
                            Method: <strong>{viewReceiptPayment.payment_method.replace('_', ' ')}</strong>
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-600">Amount Received</span>
                          <span className="font-extrabold text-emerald-700 text-base">
                            {formatCurrency(viewReceiptPayment.amount)}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-slate-200 pt-1.5">
                          <span className="font-semibold text-slate-700">Remaining Outstanding Balance</span>
                          <span className="font-extrabold text-amber-700">
                            {formatCurrency(remBal)}
                          </span>
                        </div>
                        {viewReceiptPayment.notes && (
                          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2 mt-2">
                            <strong>Description:</strong> {viewReceiptPayment.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    <AttachmentManager
                      recordType="payment"
                      recordId={viewReceiptPayment.id}
                      attachmentType="payment_screenshot"
                      folder="payments"
                    />
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

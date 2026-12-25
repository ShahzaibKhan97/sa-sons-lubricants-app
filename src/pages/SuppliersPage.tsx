import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Edit3,
  FileText,
  Paperclip,
  Plus,
  Receipt,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DescriptionCell } from '../components/DescriptionCell';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { getSupplierBillBalanceBreakdown } from '../lib/ledgerUtils';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PartyRow = Tables<'parties'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type PaymentRow = Tables<'payments'>;
type LedgerRow = Tables<'party_ledger_entries'>;
type ProductRow = Tables<'products'>;
type UnitRow = Tables<'units'>;

type SupplierTab =
  | 'list'
  | 'add'
  | 'bills'
  | 'ledger'
  | 'payments'
  | 'schedule'
  | 'pending'
  | 'statements';

function parseSupplierNotes(raw: string | null | undefined): {
  companyName: string;
  additionalNotes: string;
} {
  const text = (raw ?? '').trim();
  if (!text) return { companyName: '', additionalNotes: '' };
  const lines = text.split('\n');
  if (lines[0].startsWith('Company: ')) {
    return {
      companyName: lines[0].slice('Company: '.length).trim(),
      additionalNotes: lines.slice(1).join('\n').trim(),
    };
  }
  return { companyName: '', additionalNotes: text };
}

function buildSupplierNotes(companyName: string, additionalNotes: string): string | null {
  const comp = companyName.trim();
  const extra = additionalNotes.trim();
  if (!comp && !extra) return null;
  if (comp && extra) return `Company: ${comp}\n${extra}`;
  if (comp) return `Company: ${comp}`;
  return extra;
}

export function getBillPaymentStatus(
  bill: Pick<TxRow, 'total_amount' | 'paid_amount' | 'due_date' | 'status'>,
  todayStr: string
): 'Paid' | 'Partially Paid' | 'Overdue' | 'Pending' {
  const total = Number(bill.total_amount || 0);
  const paid = Number(bill.paid_amount || 0);
  if (paid >= total && total > 0) return 'Paid';
  if (bill.due_date && bill.due_date < todayStr && paid < total) return 'Overdue';
  if (paid > 0 && paid < total) return 'Partially Paid';
  return 'Pending';
}

export const SuppliersPage: React.FC = () => {
  const { shop, logoUrl, user } = useAuth();
  const statementRef = useRef<HTMLDivElement>(null);
  const payReceiptRef = useRef<HTMLDivElement>(null);

  const today = new Date().toISOString().slice(0, 10);
  const weekAhead = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  })();

  const [tab, setTab] = useState<SupplierTab>('list');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [suppliers, setSuppliers] = useState<PartyRow[]>([]);
  const [purchases, setPurchases] = useState<TxRow[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<TxItemRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerRow[]>([]);
  const [attachmentCounts, setAttachmentCounts] = useState<Map<string, number>>(new Map());

  // Add / Edit Supplier Form
  const [editingSupplier, setEditingSupplier] = useState<PartyRow | null>(null);
  const [supName, setSupName] = useState('');
  const [supCompany, setSupCompany] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supOpening, setSupOpening] = useState('0');
  const [supNotes, setSupNotes] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Selected Supplier for Ledger / Statements
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [statementPreset, setStatementPreset] = useState<'daily' | 'monthly' | 'custom'>('monthly');

  // Record Payment Form
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payBillId, setPayBillId] = useState('');
  const [payDate, setPayDate] = useState(today);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<
    'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'
  >('cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payFiles, setPayFiles] = useState<File[]>([]);
  const [savingPayment, setSavingPayment] = useState(false);

  // View Bill & Attachments Modal
  const [viewBill, setViewBill] = useState<TxRow | null>(null);
  // View Supplier Payment Receipt Modal
  const [viewSupPayment, setViewSupPayment] = useState<PaymentRow | null>(null);
  // Supplier Profile Modal
  const [profileSupplier, setProfileSupplier] = useState<PartyRow | null>(null);

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [supRes, purRes, prodRes, unitRes, payRes, ledgerRes, attRes] = await Promise.all([
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['supplier', 'both'])
        .order('name', { ascending: true }),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'purchase')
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
        .eq('payment_type', 'paid')
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('party_ledger_entries')
        .select('*')
        .eq('shop_id', shop.id)
        .order('entry_date', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('transaction_attachments')
        .select('transaction_id')
        .eq('shop_id', shop.id)
        .not('transaction_id', 'is', null),
    ]);

    const purRows = purRes.data ?? [];
    let items: TxItemRow[] = [];
    if (purRows.length > 0) {
      const { data } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          purRows.map((p) => p.id)
        );
      items = data ?? [];
    }

    const counts = new Map<string, number>();
    for (const row of attRes.data ?? []) {
      if (row.transaction_id) {
        counts.set(row.transaction_id, (counts.get(row.transaction_id) ?? 0) + 1);
      }
    }

    const supList = supRes.data ?? [];
    setSuppliers(supList);
    setPurchases(purRows);
    setPurchaseItems(items);
    setProducts(prodRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setPayments(payRes.data ?? []);
    setLedgerEntries(ledgerRes.data ?? []);
    setAttachmentCounts(counts);

    if (!selectedSupplierId && supList.length > 0) {
      setSelectedSupplierId(supList[0].id);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id]);

  const supplierMap = useMemo(() => {
    const m = new Map<string, PartyRow>();
    for (const s of suppliers) m.set(s.id, s);
    return m;
  }, [suppliers]);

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

  const itemsByBill = useMemo(() => {
    const m = new Map<string, TxItemRow[]>();
    for (const it of purchaseItems) {
      const arr = m.get(it.transaction_id) ?? [];
      arr.push(it);
      m.set(it.transaction_id, arr);
    }
    return m;
  }, [purchaseItems]);

  // Supplier balances & summary
  const supplierSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers
      .map((s) => {
        const meta = parseSupplierNotes(s.notes);
        const supPurchases = purchases.filter((p) => p.party_id === s.id);
        const supPayments = payments.filter((p) => p.party_id === s.id);
        const totalPurchased = supPurchases.reduce(
          (sum, p) => sum + Number(p.total_amount || 0),
          0
        );
        const totalPaid = supPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
        // For suppliers: credit increases payable, debit decreases payable
        const supLedger = ledgerEntries.filter((l) => l.party_id === s.id);
        const payableBalance = supLedger.reduce(
          (sum, l) => sum + Number(l.credit || 0) - Number(l.debit || 0),
          0
        );

        return {
          supplier: s,
          companyName: meta.companyName,
          additionalNotes: meta.additionalNotes,
          billCount: supPurchases.length,
          totalPurchased,
          totalPaid,
          payableBalance: Math.max(0, payableBalance),
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.supplier.name.toLowerCase().includes(q) ||
          row.companyName.toLowerCase().includes(q) ||
          (row.supplier.phone ?? '').toLowerCase().includes(q) ||
          (row.supplier.address ?? '').toLowerCase().includes(q)
        );
      });
  }, [suppliers, purchases, payments, ledgerEntries, search]);

  // Upcoming & Overdue Bills
  const unpaidBills = useMemo(() => {
    return purchases
      .filter((b) => Number(b.total_amount || 0) - Number(b.paid_amount || 0) > 0.01)
      .sort((a, b) => {
        if (!a.due_date && !b.due_date) return 0;
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return a.due_date.localeCompare(b.due_date);
      });
  }, [purchases]);

  const overdueBills = useMemo(
    () => unpaidBills.filter((b) => b.due_date && b.due_date < today),
    [unpaidBills, today]
  );

  const dueSoonBills = useMemo(
    () => unpaidBills.filter((b) => b.due_date && b.due_date >= today && b.due_date <= weekAhead),
    [unpaidBills, today, weekAhead]
  );

  const totalPayable = useMemo(
    () => supplierSummaries.reduce((sum, r) => sum + r.payableBalance, 0),
    [supplierSummaries]
  );

  // Handlers
  const startAddSupplier = () => {
    setEditingSupplier(null);
    setSupName('');
    setSupCompany('');
    setSupPhone('');
    setSupAddress('');
    setSupOpening('0');
    setSupNotes('');
    setFeedback(null);
    setTab('add');
  };

  const startEditSupplier = (s: PartyRow) => {
    const meta = parseSupplierNotes(s.notes);
    setEditingSupplier(s);
    setSupName(s.name);
    setSupCompany(meta.companyName);
    setSupPhone(s.phone ?? '');
    setSupAddress(s.address ?? '');
    setSupOpening(String(s.opening_balance ?? 0));
    setSupNotes(meta.additionalNotes);
    setFeedback(null);
    setTab('add');
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !supName.trim()) return;
    setSavingSupplier(true);
    setFeedback(null);

    const payload = {
      shop_id: shop.id,
      name: supName.trim(),
      phone: supPhone.trim() || null,
      whatsapp_number: supPhone.trim() || null,
      address: supAddress.trim() || null,
      opening_balance: Number(supOpening || 0),
      party_type: 'supplier' as const,
      notes: buildSupplierNotes(supCompany, supNotes),
    };

    const res = editingSupplier
      ? await supabase.from('parties').update(payload).eq('id', editingSupplier.id)
      : await supabase.from('parties').insert(payload);

    setSavingSupplier(false);
    if (res.error) {
      setFeedback({ type: 'error', text: res.error.message });
      return;
    }

    setFeedback({
      type: 'success',
      text: editingSupplier ? `Supplier "${supName}" updated.` : `Supplier "${supName}" added.`,
    });
    setEditingSupplier(null);
    setTab('list');
    await loadAll();
  };

  const openPayForBill = (bill: TxRow) => {
    const rem = Math.max(0, Number(bill.total_amount || 0) - Number(bill.paid_amount || 0));
    setPaySupplierId(bill.party_id ?? '');
    setPayBillId(bill.id);
    setPayAmount(String(rem));
    setPayDate(today);
    setPayMethod('cash');
    setPayRef('');
    setPayNotes(`Payment for ${bill.invoice_number}`);
    setTab('payments');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !paySupplierId) return;
    const amt = Number(payAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFeedback({ type: 'error', text: 'Enter a valid payment amount > 0.' });
      return;
    }

    setSavingPayment(true);
    const { data: insertedPay, error } = await supabase
      .from('payments')
      .insert({
        shop_id: shop.id,
        party_id: paySupplierId,
        transaction_id: payBillId || null,
        payment_type: 'paid',
        payment_method: payMethod,
        amount: amt,
        payment_date: payDate,
        reference_number: payRef.trim() || null,
        notes: payNotes.trim() || null,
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
    const hadFiles = payFiles.length > 0;
    if (insertedPay && hadFiles) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: payFiles,
        recordType: 'payment',
        recordId: insertedPay.id,
        attachmentType: 'payment_screenshot',
        folder: 'payments',
      });
      if (upRes.failed.length > 0) {
        uploadWarning = `Payment recorded, but ${upRes.failed.length} proof file(s) failed (${upRes.failed.map((f) => `${f.fileName}: ${f.error}`).join('; ')}). Retry inside the voucher below.`;
        setPayFiles(upRes.failedFiles);
      } else {
        setPayFiles([]);
      }
    }
    setSavingPayment(false);

    setPayAmount('');
    setPayBillId('');
    setPayRef('');
    setPayNotes('');
    if (uploadWarning) {
      setFeedback({ type: 'error', text: uploadWarning });
    } else {
      setFeedback({
        type: 'success',
        text: `Supplier payment of ${formatCurrency(amt)} recorded. Payable balance updated.${hadFiles ? ' Proof uploaded permanently.' : ''}`,
      });
    }
    await loadAll();
    if (insertedPay) {
      setViewSupPayment(insertedPay);
    }
  };

  // Selected Supplier Ledger & Statement Data
  const activeSupplier = supplierMap.get(selectedSupplierId) ?? suppliers[0];
  const activeSupplierMeta = parseSupplierNotes(activeSupplier?.notes);

  const supplierLedgerData = useMemo(() => {
    if (!activeSupplier) {
      return {
        openingBeforeRange: 0,
        rows: [] as Array<LedgerRow & { runningBalance: number }>,
        totalPurchasesInRange: 0,
        totalPaymentsInRange: 0,
        closingBalance: 0,
      };
    }

    const allSupEntries = ledgerEntries.filter((l) => l.party_id === activeSupplier.id);
    const beforeRange = allSupEntries.filter((l) => l.entry_date < fromDate);
    const inRange = allSupEntries.filter(
      (l) => l.entry_date >= fromDate && l.entry_date <= toDate
    );

    const openingBeforeRange = beforeRange.reduce(
      (sum, l) => sum + Number(l.credit || 0) - Number(l.debit || 0),
      0
    );

    let running = openingBeforeRange;
    let totalPurchasesInRange = 0;
    let totalPaymentsInRange = 0;

    const rows = inRange.map((entry) => {
      const credit = Number(entry.credit || 0);
      const debit = Number(entry.debit || 0);
      if (entry.entry_type === 'purchase' || entry.entry_type === 'opening_balance') {
        totalPurchasesInRange += credit;
      }
      if (entry.entry_type === 'payment') {
        totalPaymentsInRange += debit;
      }
      running += credit - debit;
      return { ...entry, runningBalance: running };
    });

    return {
      openingBeforeRange,
      rows,
      totalPurchasesInRange,
      totalPaymentsInRange,
      closingBalance: running,
    };
  }, [activeSupplier, ledgerEntries, fromDate, toDate]);

  const applyStatementPreset = (p: 'daily' | 'monthly' | 'custom') => {
    setStatementPreset(p);
    if (p === 'daily') {
      setFromDate(today);
      setToDate(today);
    } else if (p === 'monthly') {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    }
  };

  const paySupplierBills = useMemo(
    () =>
      purchases.filter(
        (b) =>
          b.party_id === paySupplierId &&
          Number(b.total_amount || 0) - Number(b.paid_amount || 0) > 0.01
      ),
    [purchases, paySupplierId]
  );

  const tabs: Array<{ id: SupplierTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'list', label: 'Supplier List', icon: Users },
    { id: 'add', label: editingSupplier ? 'Edit Supplier' : 'Add Supplier', icon: UserPlus },
    { id: 'bills', label: 'Purchase Bills', icon: Receipt },
    { id: 'ledger', label: 'Supplier Ledger', icon: BookOpen },
    { id: 'payments', label: 'Supplier Payments', icon: CreditCard },
    { id: 'schedule', label: 'Payment Schedule', icon: CalendarClock },
    { id: 'pending', label: 'Pending Payments', icon: AlertTriangle },
    { id: 'statements', label: 'Supplier Statements', icon: FileText },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Supplier Management</h1>
          <p className="text-sm text-slate-600">
            Suppliers, original bill archive, ledgers, payments, due schedule &amp; statements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={startAddSupplier}
            className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-xs sm:text-sm font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
          >
            <UserPlus className="w-4 h-4 text-gold-400" />
            Add Supplier
          </button>
          <Link
            to="/purchases"
            className="inline-flex items-center gap-1.5 bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs sm:text-sm font-semibold px-3.5 py-2 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            New Purchase Bill
          </Link>
        </div>
      </div>

      {/* Automatic In-App Reminder Banner */}
      {(overdueBills.length > 0 || dueSoonBills.length > 0) && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Bell className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-amber-900">Supplier Payment Reminders</div>
              <div className="text-amber-800 text-xs mt-0.5">
                {overdueBills.length > 0 && (
                  <span className="font-bold text-red-700 mr-2">
                    {overdueBills.length} Overdue bill(s)
                  </span>
                )}
                {dueSoonBills.length > 0 && (
                  <span>{dueSoonBills.length} bill(s) due within the next 7 days.</span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('schedule')}
            className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            View Schedule
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-2 flex flex-wrap gap-1.5">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-gold-400' : 'text-slate-500'}`} />
              <span>{t.label}</span>
            </button>
          );
        })}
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

      {/* 1. SUPPLIER LIST */}
      {tab === 'list' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Total Suppliers</div>
              <div className="text-2xl font-bold text-navy-900 mt-1">{suppliers.length}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Total Purchases</div>
              <div className="text-2xl font-bold text-navy-900 mt-1">
                {formatCurrency(purchases.reduce((s, p) => s + Number(p.total_amount || 0), 0))}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">
                Total Remaining Payable
              </div>
              <div className="text-2xl font-bold text-red-700 mt-1">
                {formatCurrency(totalPayable)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search supplier name, company, phone, or address..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3">Supplier / Company</th>
                    <th className="px-4 py-3">Contact &amp; Address</th>
                    <th className="px-4 py-3 text-right">Purchases</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Remaining Payable</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Loading suppliers...
                      </td>
                    </tr>
                  ) : supplierSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No suppliers found. Click &quot;Add Supplier&quot; to add one.
                      </td>
                    </tr>
                  ) : (
                    supplierSummaries.map((row) => (
                      <tr key={row.supplier.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setProfileSupplier(row.supplier)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-bold text-navy-900 group-hover:text-gold-600 group-hover:underline">
                              {row.supplier.name}
                            </div>
                            {row.companyName && (
                              <div className="text-xs text-slate-600 flex items-center gap-1">
                                <Building2 className="w-3 h-3 text-gold-600" />
                                {row.companyName}
                              </div>
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <div>{row.supplier.phone || '—'}</div>
                          <div className="truncate max-w-xs">{row.supplier.address || ''}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-medium">
                          {formatCurrency(row.totalPurchased)}
                        </td>
                        <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                          {formatCurrency(row.totalPaid)}
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold text-red-700">
                          {formatCurrency(row.payableBalance)}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setProfileSupplier(row.supplier)}
                            className="px-2.5 py-1 rounded-lg bg-gold-500 text-navy-950 text-xs font-bold cursor-pointer"
                          >
                            Profile
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSupplierId(row.supplier.id);
                              setTab('ledger');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                          >
                            Ledger
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPaySupplierId(row.supplier.id);
                              setPayBillId('');
                              setTab('payments');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Pay
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditSupplier(row.supplier)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. ADD / EDIT SUPPLIER */}
      {tab === 'add' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-2xl shadow-xs">
          <h2 className="text-lg font-bold text-navy-900 mb-4">
            {editingSupplier ? `Edit Supplier — ${editingSupplier.name}` : 'Add New Supplier'}
          </h2>
          <form onSubmit={(e) => void handleSaveSupplier(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier Name *
                </label>
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="e.g., Rashid Lubricants"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Company Name
                </label>
                <input
                  type="text"
                  value={supCompany}
                  onChange={(e) => setSupCompany(e.target.value)}
                  placeholder="e.g., Shell / Havoline Distributor"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contact Number / WhatsApp
                </label>
                <input
                  type="text"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Opening Balance (Rs)
                </label>
                <input
                  type="number"
                  step="any"
                  value={supOpening}
                  onChange={(e) => setSupOpening(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input
                type="text"
                value={supAddress}
                onChange={(e) => setSupAddress(e.target.value)}
                placeholder="Shop / Warehouse address"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Additional Notes
              </label>
              <textarea
                rows={3}
                value={supNotes}
                onChange={(e) => setSupNotes(e.target.value)}
                placeholder="Payment terms, bank details, or notes..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditingSupplier(null);
                  setTab('list');
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSupplier}
                className="px-6 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingSupplier ? 'Saving...' : editingSupplier ? 'Update Supplier' : 'Save Supplier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 3. PURCHASE BILLS & ATTACHMENTS ARCHIVE */}
      {tab === 'bills' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-bold text-navy-900">Supplier Purchase Bills &amp; Archive</h2>
              <p className="text-xs text-slate-500">
                Click &quot;Bills / Files&quot; to capture photos or upload/download original PDF &amp; image invoices.
              </p>
            </div>
            <Link
              to="/purchases"
              className="px-3.5 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold"
            >
              + New Purchase Bill
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Files</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                      No purchase bills recorded yet.
                    </td>
                  </tr>
                ) : (
                  purchases.map((b) => {
                    const status = getBillPaymentStatus(b, today);
                    const rem = Math.max(0, Number(b.total_amount) - Number(b.paid_amount));
                    const attCount = attachmentCounts.get(b.id) ?? 0;
                    return (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-bold text-navy-900">{b.invoice_number}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {formatDateDisplay(b.transaction_date)}
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {(b.party_id ? supplierMap.get(b.party_id)?.name : null) || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {b.due_date ? formatDateDisplay(b.due_date) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold">
                          {formatCurrency(b.total_amount)}
                        </td>
                        <td className="px-4 py-3 text-right text-emerald-700">
                          {formatCurrency(b.paid_amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-red-700">
                          {rem > 0 ? formatCurrency(rem) : '—'}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              status === 'Paid'
                                ? 'bg-emerald-100 text-emerald-700'
                                : status === 'Overdue'
                                  ? 'bg-red-100 text-red-700'
                                  : status === 'Partially Paid'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <DescriptionCell text={b.notes} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setViewBill(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Paperclip className="w-3.5 h-3.5 text-gold-400" />
                            Bills ({attCount})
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
      )}

      {/* 4. SUPPLIER LEDGER */}
      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-end">
            <div className="min-w-[220px] flex-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Supplier
              </label>
              <SearchableSelect
                value={activeSupplier?.id ?? ''}
                onChange={(val) => setSelectedSupplierId(val)}
                placeholder="Search supplier..."
                options={suppliers.map((s) => ({
                  value: s.id,
                  label: s.name,
                  subLabel: s.phone ?? undefined,
                }))}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">From</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">To</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          {activeSupplier && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500 font-semibold uppercase">
                    Opening Balance
                  </div>
                  <div className="text-lg font-bold text-navy-900 mt-1">
                    {formatCurrency(supplierLedgerData.openingBeforeRange)}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500 font-semibold uppercase">
                    Total Purchases
                  </div>
                  <div className="text-lg font-bold text-navy-900 mt-1">
                    {formatCurrency(supplierLedgerData.totalPurchasesInRange)}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500 font-semibold uppercase">
                    Total Payments
                  </div>
                  <div className="text-lg font-bold text-emerald-700 mt-1">
                    {formatCurrency(supplierLedgerData.totalPaymentsInRange)}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500 font-semibold uppercase">
                    Remaining Payable
                  </div>
                  <div className="text-lg font-extrabold text-red-700 mt-1">
                    {formatCurrency(supplierLedgerData.closingBalance)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-navy-900 text-white text-xs uppercase">
                      <tr>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Description / Reference</th>
                        <th className="px-4 py-3 text-right">Purchase (+)</th>
                        <th className="px-4 py-3 text-right">Paid (-)</th>
                        <th className="px-4 py-3 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {supplierLedgerData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                            No ledger entries in this date range.
                          </td>
                        </tr>
                      ) : (
                        supplierLedgerData.rows.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3 text-slate-600">
                              {formatDateDisplay(r.entry_date)}
                            </td>
                            <td className="px-4 py-3 uppercase text-xs font-bold text-navy-800">
                              {r.entry_type.replace('_', ' ')}
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <DescriptionCell text={r.description} />
                            </td>
                            <td className="px-4 py-3 text-right font-medium text-navy-900">
                              {Number(r.credit) > 0 ? formatCurrency(r.credit) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-medium text-emerald-700">
                              {Number(r.debit) > 0 ? formatCurrency(r.debit) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-red-700">
                              {formatCurrency(r.runningBalance)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 5. SUPPLIER PAYMENTS */}
      {tab === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs h-fit">
            <h2 className="text-base font-bold text-navy-900 mb-4">Record Supplier Payment</h2>
            <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier *
                </label>
                <SearchableSelect
                  required
                  value={paySupplierId}
                  onChange={(val) => {
                    setPaySupplierId(val);
                    setPayBillId('');
                  }}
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
                  Related Bill (Optional — leave blank for Advance / On-Account)
                </label>
                <select
                  value={payBillId}
                  onChange={(e) => setPayBillId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                >
                  <option value="">On-Account / Advance Payment</option>
                  {paySupplierBills.map((b) => {
                    const rem = Number(b.total_amount) - Number(b.paid_amount);
                    return (
                      <option key={b.id} value={b.id}>
                        {b.invoice_number} (Due: {formatCurrency(rem)})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Amount Paid (Rs) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as
                          | 'cash'
                          | 'bank_transfer'
                          | 'jazzcash'
                          | 'easypaisa'
                          | 'other'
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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Reference #
                  </label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Cheque / Tx ID"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="e.g., Partial payment, Advance for next order..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <PendingFilePicker
                files={payFiles}
                onChange={setPayFiles}
                label="Upload Cheque / Bank Screenshot / Proof (Optional)"
              />

              <button
                type="submit"
                disabled={savingPayment}
                className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {savingPayment ? 'Saving...' : 'Save Supplier Payment'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 font-bold text-navy-900">
              Supplier Payment History
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3 text-right">Amount Paid</th>
                    <th className="px-4 py-3 text-right">Receipt / Proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No supplier payments recorded yet.
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 text-slate-600">
                          {formatDateDisplay(p.payment_date)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-navy-900">
                          {supplierMap.get(p.party_id)?.name || 'Supplier'}
                        </td>
                        <td className="px-4 py-3 uppercase text-xs font-semibold">
                          {p.payment_method.replace('_', ' ')}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <DescriptionCell text={p.notes} />
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-700">
                          {formatCurrency(p.amount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setViewSupPayment(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5 text-gold-400" />
                            Receipt
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. PAYMENT SCHEDULE */}
      {tab === 'schedule' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-bold text-navy-900">Supplier Payment Schedule &amp; Due Dates</h2>
            <p className="text-xs text-slate-500">
              Overdue and upcoming bills sorted by due date.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3 text-right">Bill Total</th>
                  <th className="px-4 py-3 text-right">Remaining Payable</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unpaidBills.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-6 h-6 inline mr-1.5" />
                      All supplier bills are paid!
                    </td>
                  </tr>
                ) : (
                  unpaidBills.map((b) => {
                    const status = getBillPaymentStatus(b, today);
                    const rem = Number(b.total_amount) - Number(b.paid_amount);
                    const isApproaching =
                      b.due_date && b.due_date >= today && b.due_date <= weekAhead;
                    return (
                      <tr
                        key={b.id}
                        className={
                          status === 'Overdue'
                            ? 'bg-red-50/70'
                            : isApproaching
                              ? 'bg-amber-50/70'
                              : 'hover:bg-slate-50'
                        }
                      >
                        <td className="px-4 py-3 font-semibold text-navy-900">
                          {b.due_date ? formatDateDisplay(b.due_date) : 'No Due Date'}
                        </td>
                        <td className="px-4 py-3 font-bold">
                          {(b.party_id ? supplierMap.get(b.party_id)?.name : null) || '—'}
                        </td>
                        <td className="px-4 py-3 text-navy-800 font-medium">{b.invoice_number}</td>
                        <td className="px-4 py-3 text-right">{formatCurrency(b.total_amount)}</td>
                        <td className="px-4 py-3 text-right font-extrabold text-red-700">
                          {formatCurrency(rem)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                              status === 'Overdue'
                                ? 'bg-red-100 text-red-700'
                                : isApproaching
                                  ? 'bg-amber-200 text-amber-900'
                                  : status === 'Partially Paid'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isApproaching && status !== 'Overdue' ? 'Due Soon' : status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openPayForBill(b)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Record Payment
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
      )}

      {/* 7. PENDING PAYMENTS */}
      {tab === 'pending' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-bold text-navy-900">Pending Supplier Payments</h2>
            <div className="text-sm font-extrabold text-red-700">
              Total Owed: {formatCurrency(totalPayable)}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3 text-right">Total Purchased</th>
                  <th className="px-4 py-3 text-right">Total Paid</th>
                  <th className="px-4 py-3 text-right">Pending Payable</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supplierSummaries.filter((r) => r.payableBalance > 0).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-emerald-700 font-semibold">
                      No pending supplier balances!
                    </td>
                  </tr>
                ) : (
                  supplierSummaries
                    .filter((r) => r.payableBalance > 0)
                    .map((row) => (
                      <tr key={row.supplier.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-bold text-navy-900">{row.supplier.name}</td>
                        <td className="px-4 py-3 text-slate-600">{row.supplier.phone || '—'}</td>
                        <td className="px-4 py-3 text-right">
                          {formatCurrency(row.totalPurchased)}
                        </td>
                        <td className="px-4 py-3 text-right text-emerald-700">
                          {formatCurrency(row.totalPaid)}
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold text-red-700">
                          {formatCurrency(row.payableBalance)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setPaySupplierId(row.supplier.id);
                              setPayAmount(String(row.payableBalance));
                              setTab('payments');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Pay Now
                          </button>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 8. SUPPLIER STATEMENTS & PDF */}
      {tab === 'statements' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-end justify-between">
            <div className="flex flex-wrap gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier
                </label>
                <SearchableSelect
                  value={activeSupplier?.id ?? ''}
                  onChange={(val) => setSelectedSupplierId(val)}
                  placeholder="Search Supplier"
                  options={suppliers.map((s) => ({
                    value: s.id,
                    label: s.name,
                    subLabel: s.phone ?? undefined,
                  }))}
                />
              </div>
              <div className="flex gap-1.5">
                {(['daily', 'monthly', 'custom'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => applyStatementPreset(p)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                      statementPreset === p
                        ? 'bg-navy-900 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">From</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setStatementPreset('custom');
                    setFromDate(e.target.value);
                  }}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">To</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setStatementPreset('custom');
                    setToDate(e.target.value);
                  }}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            {activeSupplier && (
              <DocumentActionsBar
                targetRef={statementRef}
                fileName={`Supplier-Statement-${activeSupplier.name}-${fromDate}-to-${toDate}`}
                recipientName={activeSupplier.name}
                recipientPhone={activeSupplier.whatsapp_number || activeSupplier.phone}
                whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Supplier Statement*\nSupplier: ${activeSupplier.name}\nPeriod: ${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}\nTotal Purchases: ${formatCurrency(supplierLedgerData.totalPurchasesInRange)}\nTotal Payments: ${formatCurrency(supplierLedgerData.totalPaymentsInRange)}\nRemaining Payable: ${formatCurrency(supplierLedgerData.closingBalance)}`}
              />
            )}
          </div>

          {activeSupplier && (
            <div
              ref={statementRef}
              className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
            >
              <BusinessHeader
                shop={shop}
                logoUrl={logoUrl}
                documentTitle="SUPPLIER ACCOUNT STATEMENT"
                documentMeta={`Period: ${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}`}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div>
                  <div className="text-slate-500 uppercase font-semibold">Supplier Details</div>
                  <div className="text-sm font-bold text-navy-900 mt-0.5">
                    {activeSupplier.name}
                  </div>
                  {activeSupplierMeta.companyName && (
                    <div className="text-slate-700">Company: {activeSupplierMeta.companyName}</div>
                  )}
                  {activeSupplier.phone && <div>Phone: {activeSupplier.phone}</div>}
                  {activeSupplier.address && <div>Address: {activeSupplier.address}</div>}
                </div>
                <div className="sm:text-right space-y-1">
                  <div>
                    Opening Balance:{' '}
                    <strong>{formatCurrency(supplierLedgerData.openingBeforeRange)}</strong>
                  </div>
                  <div>
                    Total Purchases:{' '}
                    <strong>{formatCurrency(supplierLedgerData.totalPurchasesInRange)}</strong>
                  </div>
                  <div className="text-emerald-700">
                    Total Payments:{' '}
                    <strong>{formatCurrency(supplierLedgerData.totalPaymentsInRange)}</strong>
                  </div>
                  <div className="text-red-700 text-sm font-extrabold">
                    Remaining Balance: {formatCurrency(supplierLedgerData.closingBalance)}
                  </div>
                </div>
              </div>

              <table className="w-full text-xs sm:text-sm text-left border border-slate-200">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5">Description</th>
                    <th className="px-3 py-2.5 text-right">Purchase (+)</th>
                    <th className="px-3 py-2.5 text-right">Paid (-)</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierLedgerData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                        No transactions in this period.
                      </td>
                    </tr>
                  ) : (
                    supplierLedgerData.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2">{formatDateDisplay(r.entry_date)}</td>
                        <td className="px-3 py-2 uppercase text-xs font-bold">
                          {r.entry_type.replace('_', ' ')}
                        </td>
                        <td className="px-3 py-2 text-xs">{r.description || '—'}</td>
                        <td className="px-3 py-2 text-right">
                          {Number(r.credit) > 0 ? formatCurrency(r.credit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-emerald-700">
                          {Number(r.debit) > 0 ? formatCurrency(r.debit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-red-700">
                          {formatCurrency(r.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW BILL & ATTACHMENTS MODAL */}
      {viewBill && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">
                Purchase Bill — {viewBill.invoice_number} (
                {(viewBill.party_id ? supplierMap.get(viewBill.party_id)?.name : null) || 'Supplier'}
                )
              </div>
              <button
                type="button"
                onClick={() => setViewBill(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div>
                  <div className="text-slate-500">Bill Date</div>
                  <div className="font-bold">{formatDateDisplay(viewBill.transaction_date)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Due Date</div>
                  <div className="font-bold">
                    {viewBill.due_date ? formatDateDisplay(viewBill.due_date) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total</div>
                  <div className="font-bold text-navy-900">
                    {formatCurrency(viewBill.total_amount)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Remaining</div>
                  <div className="font-bold text-red-700">
                    {formatCurrency(
                      Math.max(0, Number(viewBill.total_amount) - Number(viewBill.paid_amount))
                    )}
                  </div>
                </div>
              </div>

              <table className="w-full text-xs sm:text-sm border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(itemsByBill.get(viewBill.id) ?? []).map((it) => {
                    const prod = productMap.get(it.product_id);
                    const unit = unitMap.get(it.unit_id);
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2 font-medium">{prod?.name || 'Product'}</td>
                        <td className="px-3 py-2 text-right">
                          {formatNumber(it.quantity)} {unit?.short_name || ''}
                        </td>
                        <td className="px-3 py-2 text-right">{formatCurrency(it.unit_price)}</td>
                        <td className="px-3 py-2 text-right font-bold">
                          {formatCurrency(it.line_total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {(() => {
                const bd = getSupplierBillBalanceBreakdown(ledgerEntries, viewBill);
                return (
                  <div className="border-t border-slate-200 pt-3 space-y-1.5 text-sm max-w-sm ml-auto">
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

              <AttachmentManager
                recordType="transaction"
                recordId={viewBill.id}
                attachmentType="purchase_bill"
                folder="purchases"
                onChanged={() => void loadAll()}
              />
            </div>
          </div>
        </div>
      )}

      {/* SUPPLIER PAYMENT RECEIPT & PROOF MODAL */}
      {viewSupPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Supplier Payment Voucher</div>
              <button
                type="button"
                onClick={() => setViewSupPayment(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {(() => {
                const sup = supplierMap.get(viewSupPayment.party_id);
                const remPay = Math.max(
                  0,
                  ledgerEntries
                    .filter((l) => l.party_id === viewSupPayment.party_id)
                    .reduce((s, l) => s + Number(l.credit || 0) - Number(l.debit || 0), 0)
                );
                return (
                  <>
                    <DocumentActionsBar
                      targetRef={payReceiptRef}
                      fileName={`Supplier-Payment-${sup?.name || 'Supplier'}-${viewSupPayment.payment_date}`}
                      attachmentRecordType="payment"
                      attachmentRecordId={viewSupPayment.id}
                      recipientName={sup?.name || 'Supplier'}
                      recipientPhone={sup?.whatsapp_number || sup?.phone}
                      whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Supplier Payment Voucher*\nSupplier: ${sup?.name || 'Supplier'}\nDate: ${formatDateDisplay(viewSupPayment.payment_date)}\nAmount Paid: ${formatCurrency(viewSupPayment.amount)}\nMethod: ${viewSupPayment.payment_method.replace('_', ' ')}\n${viewSupPayment.reference_number ? `Ref #: ${viewSupPayment.reference_number}\n` : ''}Remaining Payable: ${formatCurrency(remPay)}`}
                    />
                    <div ref={payReceiptRef} className="border border-slate-200 rounded-xl p-5 space-y-3 bg-white">
                      <BusinessHeader
                        shop={shop}
                        logoUrl={logoUrl}
                        documentTitle="SUPPLIER PAYMENT VOUCHER"
                        documentMeta={`Date: ${formatDateDisplay(viewSupPayment.payment_date)}`}
                      />
                      <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 py-3">
                        <div>
                          <div className="text-slate-500">Supplier</div>
                          <div className="font-bold text-navy-900 text-sm">{sup?.name || 'Supplier'}</div>
                          {sup?.phone && <div>{sup.phone}</div>}
                        </div>
                        <div className="text-right">
                          <div className="text-slate-500">Method &amp; Ref</div>
                          <div className="font-semibold uppercase">
                            {viewSupPayment.payment_method.replace('_', ' ')}
                          </div>
                          {viewSupPayment.reference_number && (
                            <div>Ref: {viewSupPayment.reference_number}</div>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-600">Amount Paid</span>
                          <span className="font-extrabold text-emerald-700 text-base">
                            {formatCurrency(viewSupPayment.amount)}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-slate-200 pt-1.5">
                          <span className="font-semibold text-slate-700">Remaining Payable Balance</span>
                          <span className="font-extrabold text-red-700">{formatCurrency(remPay)}</span>
                        </div>
                        {viewSupPayment.notes && (
                          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2 mt-2">
                            <strong>Description:</strong> {viewSupPayment.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    <AttachmentManager
                      recordType="payment"
                      recordId={viewSupPayment.id}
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

      {/* SUPPLIER PROFILE MODAL */}
      {profileSupplier && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            {(() => {
              const supMeta = parseSupplierNotes(profileSupplier.notes);
              const supBills = purchases.filter((b) => b.party_id === profileSupplier.id);
              const supPays = payments.filter((p) => p.party_id === profileSupplier.id);
              const lastPur = supBills[0]?.transaction_date ?? null;
              const lastPay = supPays[0]?.payment_date ?? null;
              const totPur = supBills.reduce((s, b) => s + Number(b.total_amount || 0), 0);
              const totPaid = supPays.reduce((s, p) => s + Number(p.amount || 0), 0);
              const remPayable = Math.max(
                0,
                ledgerEntries
                  .filter((l) => l.party_id === profileSupplier.id)
                  .reduce((s, l) => s + Number(l.credit || 0) - Number(l.debit || 0), 0)
              );

              return (
                <>
                  <div className="bg-navy-900 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold">{profileSupplier.name}</h2>
                      <div className="text-xs text-slate-300 flex flex-wrap gap-3 mt-0.5">
                        {supMeta.companyName && <span>Company: {supMeta.companyName}</span>}
                        {profileSupplier.phone && <span>Phone: {profileSupplier.phone}</span>}
                        <span>Last Purchase: {lastPur ? formatDateDisplay(lastPur) : '—'}</span>
                        <span>Last Payment: {lastPay ? formatDateDisplay(lastPay) : '—'}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSupplierId(profileSupplier.id);
                          setProfileSupplier(null);
                          setTab('statements');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs font-bold cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Generate Supplier Statement
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPaySupplierId(profileSupplier.id);
                          setPayBillId('');
                          setProfileSupplier(null);
                          setTab('payments');
                        }}
                        className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Record Payment
                      </button>
                      <button
                        type="button"
                        onClick={() => setProfileSupplier(null)}
                        className="p-1.5 rounded-lg hover:bg-navy-800 cursor-pointer"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  <div className="p-5 overflow-y-auto space-y-4">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                        <div className="text-[11px] uppercase font-semibold text-slate-500">
                          Opening Balance
                        </div>
                        <div className="text-lg font-bold text-navy-900 mt-1">
                          {formatCurrency(profileSupplier.opening_balance)}
                        </div>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                        <div className="text-[11px] uppercase font-semibold text-slate-500">
                          Total Purchases
                        </div>
                        <div className="text-lg font-bold text-navy-900 mt-1">
                          {formatCurrency(totPur)}
                        </div>
                      </div>
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                        <div className="text-[11px] uppercase font-semibold text-emerald-800">
                          Total Payments Made
                        </div>
                        <div className="text-lg font-bold text-emerald-700 mt-1">
                          {formatCurrency(totPaid)}
                        </div>
                      </div>
                      <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                        <div className="text-[11px] uppercase font-semibold text-red-800">
                          Remaining Payable
                        </div>
                        <div className="text-xl font-extrabold text-red-700 mt-1">
                          {formatCurrency(remPayable)}
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-navy-900 mb-2">
                        Purchase Bills ({supBills.length})
                      </h3>
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-navy-900 text-white uppercase">
                            <tr>
                              <th className="px-3 py-2">Date</th>
                              <th className="px-3 py-2">Bill #</th>
                              <th className="px-3 py-2">Products, Qty &amp; Rate</th>
                              <th className="px-3 py-2 text-right">Total</th>
                              <th className="px-3 py-2 text-right">Paid</th>
                              <th className="px-3 py-2 text-right">Remaining</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {supBills.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                                  No purchase bills for this supplier.
                                </td>
                              </tr>
                            ) : (
                              supBills.map((b) => {
                                const bItems = itemsByBill.get(b.id) ?? [];
                                const rem = Math.max(0, Number(b.total_amount) - Number(b.paid_amount));
                                return (
                                  <tr key={b.id}>
                                    <td className="px-3 py-2">{formatDateDisplay(b.transaction_date)}</td>
                                    <td className="px-3 py-2 font-bold text-navy-900">{b.invoice_number}</td>
                                    <td className="px-3 py-2">
                                      {bItems
                                        .map((it) => {
                                          const p = productMap.get(it.product_id);
                                          const u = unitMap.get(it.unit_id);
                                          return `${p?.name || 'Item'}: ${formatNumber(it.quantity)} ${u?.short_name || ''} @ ${formatCurrency(it.unit_price)}`;
                                        })
                                        .join(', ') || '—'}
                                    </td>
                                    <td className="px-3 py-2 text-right font-bold">
                                      {formatCurrency(b.total_amount)}
                                    </td>
                                    <td className="px-3 py-2 text-right text-emerald-700">
                                      {formatCurrency(b.paid_amount)}
                                    </td>
                                    <td className="px-3 py-2 text-right font-bold text-red-700">
                                      {rem > 0 ? formatCurrency(rem) : '—'}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-navy-900 mb-2">
                        Payments Made ({supPays.length})
                      </h3>
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-600">
                            <tr>
                              <th className="px-3 py-2">Date</th>
                              <th className="px-3 py-2">Method</th>
                              <th className="px-3 py-2">Reference</th>
                              <th className="px-3 py-2">Description</th>
                              <th className="px-3 py-2 text-right">Amount Paid</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {supPays.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                                  No payments recorded yet.
                                </td>
                              </tr>
                            ) : (
                              supPays.map((p) => (
                                <tr key={p.id}>
                                  <td className="px-3 py-2">{formatDateDisplay(p.payment_date)}</td>
                                  <td className="px-3 py-2 uppercase">{p.payment_method.replace('_', ' ')}</td>
                                  <td className="px-3 py-2">{p.reference_number || '—'}</td>
                                  <td className="px-3 py-2">{p.notes || '—'}</td>
                                  <td className="px-3 py-2 text-right font-bold text-emerald-700">
                                    {formatCurrency(p.amount)}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};

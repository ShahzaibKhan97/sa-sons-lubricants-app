import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, CreditCard, Plus, Search, UserPlus, X } from 'lucide-react';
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
  const { shop } = useAuth();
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
  const [receiveNotes, setReceiveNotes] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Add Customer Modal
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [savingCust, setSavingCust] = useState(false);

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
        const advanceOnBills = custCreditSales.reduce(
          (sum, s) => sum + Number(s.paid_amount || 0),
          0
        );
        const directPayments = payments
          .filter((p) => p.party_id === c.id)
          .reduce((sum, p) => sum + Number(p.amount || 0), 0);

        const ledgerBal = ledgerEntries
          .filter((l) => l.party_id === c.id)
          .reduce((sum, l) => sum + Number(l.debit || 0) - Number(l.credit || 0), 0);

        return {
          customer: c,
          productSummary,
          totalPurchased,
          totalPaid: advanceOnBills + directPayments,
          remainingBalance: Math.max(0, ledgerBal),
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.customer.name.toLowerCase().includes(q) ||
          (row.customer.phone ?? '').toLowerCase().includes(q) ||
          row.productSummary.toLowerCase().includes(q)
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
          (s.customer_name ?? '').toLowerCase().includes(q)
        );
      });
  }, [sales, search]);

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
    setReceiveNotes('');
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

    setSavingPayment(true);
    const { error } = await supabase.from('payments').insert({
      shop_id: shop.id,
      party_id: receiveCustomer.id,
      payment_type: 'received',
      payment_method: 'cash',
      amount: amt,
      payment_date: receiveDate,
      notes: receiveNotes.trim() || `Credit payment from ${receiveCustomer.name}`,
      status: 'active',
    });
    setSavingPayment(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setReceiveCustomer(null);
    setFeedback({
      type: 'success',
      text: `Received ${formatCurrency(amt)} from ${receiveCustomer.name}. Balance & Cash updated (not counted as new sale).`,
    });
    await loadAll();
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
          <h1 className="text-2xl font-bold text-navy-900">Cash &amp; Credit (Udhar)</h1>
          <p className="text-sm text-slate-600">
            Track Cash sales, Customer Credit balances, and receive Udhar payments.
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
            Total Remaining Credit (Udhar)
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
                  <th className="px-4 py-3 text-right">Total Credit</th>
                  <th className="px-4 py-3 text-right">Amount Paid</th>
                  <th className="px-4 py-3 text-right">Remaining Balance</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Loading...
                    </td>
                  </tr>
                ) : customerCreditRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No customers found.
                    </td>
                  </tr>
                ) : (
                  customerCreditRows.map((row) => (
                    <tr key={row.customer.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-bold text-navy-900">{row.customer.name}</div>
                        {row.customer.phone && (
                          <div className="text-xs text-slate-500">{row.customer.phone}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                        {row.productSummary || '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-medium">
                        {formatCurrency(row.totalPurchased)}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                        {formatCurrency(row.totalPaid)}
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold text-amber-700">
                        {formatCurrency(row.remainingBalance)}
                      </td>
                      <td className="px-4 py-3 text-right">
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
                  <th className="px-4 py-3 text-right">Cash Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cashSalesList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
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
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3 text-right">Amount Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      No credit payments received yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateDisplay(p.payment_date)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-navy-900">
                        {partyMap.get(p.party_id)?.name || 'Customer'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{p.notes || '-'}</td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-700">
                        {formatCurrency(p.amount)}
                      </td>
                    </tr>
                  ))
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={receiveNotes}
                  onChange={(e) => setReceiveNotes(e.target.value)}
                  placeholder="e.g., Cash received"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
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
    </div>
  );
};

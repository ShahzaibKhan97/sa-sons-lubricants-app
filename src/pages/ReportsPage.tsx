import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Search } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;
type TxRow = Tables<'business_transactions'>;
type PartyRow = Tables<'parties'>;
type ExpenseRow = Tables<'expenses'>;
type ExpenseCat = Tables<'expense_categories'>;

export const ReportsPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const [reportType, setReportType] = useState<'sales' | 'purchases' | 'stock' | 'parties' | 'expenses'>('sales');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');

  const [txs, setTxs] = useState<TxRow[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [parties, setParties] = useState<PartyRow[]>([]);
  const [ledgerBalances, setLedgerBalances] = useState<Record<string, number>>({});
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expCats, setExpCats] = useState<ExpenseCat[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadAll = async () => {
      if (!shop || !isOwner) return;
      setLoading(true);
      const [txRes, stRes, paRes, leRes, exRes, ecRes] = await Promise.all([
        supabase
          .from('business_transactions')
          .select('*')
          .eq('shop_id', shop.id)
          .eq('status', 'posted')
          .order('transaction_date', { ascending: false }),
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
          .order('name', { ascending: true }),
        supabase
          .from('party_ledger_entries')
          .select('party_id, debit, credit')
          .eq('shop_id', shop.id),
        supabase
          .from('expenses')
          .select('*')
          .eq('shop_id', shop.id)
          .order('expense_date', { ascending: false }),
        supabase
          .from('expense_categories')
          .select('*')
          .eq('shop_id', shop.id),
      ]);

      setTxs(txRes.data ?? []);
      setStock(stRes.data ?? []);
      setParties(paRes.data ?? []);

      const bMap: Record<string, number> = {};
      for (const l of leRes.data ?? []) {
        bMap[l.party_id] = (bMap[l.party_id] ?? 0) + Number(l.debit || 0) - Number(l.credit || 0);
      }
      setLedgerBalances(bMap);
      setExpenses(exRes.data ?? []);
      setExpCats(ecRes.data ?? []);
      setLoading(false);
    };

    void loadAll();
  }, [shop?.id, isOwner]);

  const partyNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of parties) m.set(p.id, p.name);
    return m;
  }, [parties]);

  const expCatMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of expCats) m.set(c.id, c.name);
    return m;
  }, [expCats]);

  const q = search.trim().toLowerCase();

  const filteredSales = useMemo(
    () =>
      txs.filter((t) => {
        if (t.transaction_type !== 'sale') return false;
        if (fromDate && t.transaction_date < fromDate) return false;
        if (toDate && t.transaction_date > toDate) return false;
        if (!q) return true;
        const pName = t.party_id ? partyNameMap.get(t.party_id) ?? '' : t.customer_name ?? '';
        return t.invoice_number.toLowerCase().includes(q) || pName.toLowerCase().includes(q);
      }),
    [txs, fromDate, toDate, q, partyNameMap]
  );

  const filteredPurchases = useMemo(
    () =>
      txs.filter((t) => {
        if (t.transaction_type !== 'purchase') return false;
        if (fromDate && t.transaction_date < fromDate) return false;
        if (toDate && t.transaction_date > toDate) return false;
        if (!q) return true;
        const pName = t.party_id ? partyNameMap.get(t.party_id) ?? '' : '';
        return t.invoice_number.toLowerCase().includes(q) || pName.toLowerCase().includes(q);
      }),
    [txs, fromDate, toDate, q, partyNameMap]
  );

  const filteredStock = useMemo(
    () =>
      stock.filter((s) => {
        if (!q) return true;
        return (
          (s.name ?? '').toLowerCase().includes(q) ||
          (s.category_name ?? '').toLowerCase().includes(q) ||
          (s.brand ?? '').toLowerCase().includes(q)
        );
      }),
    [stock, q]
  );

  const filteredParties = useMemo(
    () =>
      parties.filter((p) => {
        if (!q) return true;
        return p.name.toLowerCase().includes(q) || (p.phone ?? '').toLowerCase().includes(q);
      }),
    [parties, q]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        if (fromDate && e.expense_date < fromDate) return false;
        if (toDate && e.expense_date > toDate) return false;
        if (!q) return true;
        return (
          (expCatMap.get(e.category_id) ?? '').toLowerCase().includes(q) ||
          (e.description ?? '').toLowerCase().includes(q)
        );
      }),
    [expenses, fromDate, toDate, q, expCatMap]
  );

  const reportTitles: Record<typeof reportType, string> = {
    sales: 'POSTED SALES REPORT',
    purchases: 'POSTED PURCHASES REPORT',
    stock: 'STOCK VALUATION & AVAILABILITY REPORT',
    parties: 'PARTY BALANCES REPORT',
    expenses: 'EXPENSE SUMMARY REPORT',
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-gold-600" />
            Business Reports
          </h1>
          <p className="text-sm text-slate-600">
            Live database reports with multi-page printing, PDF, Picture export, and WhatsApp sharing.
          </p>
        </div>
        <DocumentActionsBar
          targetRef={printRef}
          fileName={`SA-Sons-${reportType}-report`}
          whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'}*\n${reportTitles[reportType]}\nGenerated: ${new Date().toLocaleDateString('en-GB')}`}
          recipientName="Owner / Partner"
        />
      </div>

      {/* Controls */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-2">
          {([
            { id: 'sales', label: 'Sales Report' },
            { id: 'purchases', label: 'Purchases Report' },
            { id: 'stock', label: 'Stock Report' },
            { id: 'parties', label: 'Party Balances' },
            { id: 'expenses', label: 'Expense Report' },
          ] as const).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setReportType(r.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                reportType === r.id ? 'bg-navy-900 text-gold-400' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search report..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* PRINTABLE REPORT */}
      <div
        ref={printRef}
        className="printable-doc bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4"
      >
        <BusinessHeader
          shop={shop}
          logoUrl={logoUrl}
          documentTitle={reportTitles[reportType]}
          documentMeta={
            fromDate || toDate
              ? `${fromDate || 'Start'} to ${toDate || 'Present'}`
              : `Generated: ${new Date().toLocaleDateString('en-GB')}`
          }
        />

        {loading ? (
          <p className="text-sm text-slate-500 py-8 text-center">Loading report data...</p>
        ) : reportType === 'sales' || reportType === 'purchases' ? (
          (() => {
            const rows = reportType === 'sales' ? filteredSales : filteredPurchases;
            const totalAmt = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);
            const totalPaid = rows.reduce((s, r) => s + Number(r.paid_amount || 0), 0);
            return (
              <>
                <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  <div>
                    Count: <strong>{rows.length}</strong>
                  </div>
                  <div>
                    Total: <strong>{formatCurrency(totalAmt)}</strong>
                  </div>
                  <div className="text-right">
                    Paid: <strong>{formatCurrency(totalPaid)}</strong>
                  </div>
                </div>
                <table className="w-full text-sm border border-slate-200">
                  <thead className="bg-navy-900 text-white text-xs uppercase">
                    <tr>
                      <th className="py-2 px-3 text-left">Invoice</th>
                      <th className="py-2 px-3 text-left">Date</th>
                      <th className="py-2 px-3 text-left">Party</th>
                      <th className="py-2 px-3 text-right">Total</th>
                      <th className="py-2 px-3 text-right">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 px-3 font-semibold text-navy-900">{r.invoice_number}</td>
                        <td className="py-2 px-3 text-xs">{formatDateDisplay(r.transaction_date)}</td>
                        <td className="py-2 px-3">
                          {(r.party_id ? partyNameMap.get(r.party_id) : r.customer_name) || 'Walk-in Cash'}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">{formatCurrency(r.total_amount)}</td>
                        <td className="py-2 px-3 text-right">{formatCurrency(r.paid_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            );
          })()
        ) : reportType === 'stock' ? (
          <>
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs flex justify-between">
              <span>Products: <strong>{filteredStock.length}</strong></span>
              <span>
                Est. Cost Value:{' '}
                <strong>
                  {formatCurrency(
                    filteredStock.reduce(
                      (s, item) => s + Math.max(0, Number(item.current_stock || 0)) * Number(item.purchase_price || 0),
                      0
                    )
                  )}
                </strong>
              </span>
            </div>
            <table className="w-full text-sm border border-slate-200">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="py-2 px-3 text-left">Product</th>
                  <th className="py-2 px-3 text-left">Category</th>
                  <th className="py-2 px-3 text-right">Stock</th>
                  <th className="py-2 px-3 text-right">Purchase Rate</th>
                  <th className="py-2 px-3 text-right">Sale Rate</th>
                  <th className="py-2 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStock.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 px-3 font-semibold text-navy-900">{s.name}</td>
                    <td className="py-2 px-3 text-xs">{s.category_name || '—'}</td>
                    <td className="py-2 px-3 text-right font-bold">
                      {formatNumber(s.current_stock)} {s.base_unit_short_name || ''}
                    </td>
                    <td className="py-2 px-3 text-right">{formatCurrency(s.purchase_price)}</td>
                    <td className="py-2 px-3 text-right">{formatCurrency(s.sale_price)}</td>
                    <td className="py-2 px-3 text-center text-xs font-bold">
                      {s.is_out_of_stock ? 'OUT OF STOCK' : s.is_low_stock ? 'LOW' : 'OK'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : reportType === 'parties' ? (
          <table className="w-full text-sm border border-slate-200">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-2 px-3 text-left">Party Name</th>
                <th className="py-2 px-3 text-left">Type</th>
                <th className="py-2 px-3 text-left">Phone</th>
                <th className="py-2 px-3 text-right">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredParties.map((p) => {
                const bal = ledgerBalances[p.id] ?? 0;
                return (
                  <tr key={p.id}>
                    <td className="py-2 px-3 font-semibold text-navy-900">{p.name}</td>
                    <td className="py-2 px-3 capitalize text-xs">{p.party_type}</td>
                    <td className="py-2 px-3 text-xs">{p.phone || '—'}</td>
                    <td className="py-2 px-3 text-right font-bold">
                      {formatCurrency(Math.abs(bal))} {bal > 0 ? 'Dr' : bal < 0 ? 'Cr' : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <>
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs flex justify-between">
              <span>Expense Entries: <strong>{filteredExpenses.length}</strong></span>
              <span>
                Total Expenses:{' '}
                <strong className="text-red-700">
                  {formatCurrency(filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0))}
                </strong>
              </span>
            </div>
            <table className="w-full text-sm border border-slate-200">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="py-2 px-3 text-left">Date</th>
                  <th className="py-2 px-3 text-left">Category</th>
                  <th className="py-2 px-3 text-left">Description</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 px-3 text-xs">{formatDateDisplay(e.expense_date)}</td>
                    <td className="py-2 px-3 font-semibold">{expCatMap.get(e.category_id) || '—'}</td>
                    <td className="py-2 px-3 text-xs">{e.description || '—'}</td>
                    <td className="py-2 px-3 text-right font-bold text-red-700">
                      {formatCurrency(e.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
};

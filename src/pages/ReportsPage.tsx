import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Calendar } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { useAuth } from '../context/AuthContext';
import { computeFifoLedger, type FifoSaleItemCost } from '../lib/fifoUtils';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { computeProfitSummary, getItemCostOfGoods, getUnitConversionFactor } from '../lib/profitUtils';
import { parseSalesReturnFromMovement, type SalesReturnRecord } from '../lib/returnsUtils';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type StockRow = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type ExpenseRow = Tables<'expenses'>;
type ExpenseCatRow = Tables<'expense_categories'>;
type PaymentRow = Tables<'payments'>;
type PartyRow = Tables<'parties'>;

type DatePreset = 'today' | 'yesterday' | '7days' | 'month' | '6months' | 'custom';

function offsetDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function offsetMonths(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export const ReportsPage: React.FC = () => {
  const { shop, logoUrl } = useAuth();
  const reportRef = useRef<HTMLDivElement>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [preset, setPreset] = useState<DatePreset>('month');
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [loading, setLoading] = useState(true);

  const [sales, setSales] = useState<TxRow[]>([]);
  const [saleItems, setSaleItems] = useState<TxItemRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expenseCats, setExpenseCats] = useState<ExpenseCatRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [products, setProducts] = useState<StockRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [parties, setParties] = useState<PartyRow[]>([]);
  const [totalOutstandingCredit, setTotalOutstandingCredit] = useState(0);
  const [fifoItemCosts, setFifoItemCosts] = useState<Map<string, FifoSaleItemCost>>(new Map());
  const [allPostedSales, setAllPostedSales] = useState<TxRow[]>([]);
  const [allPostedSaleItems, setAllPostedSaleItems] = useState<TxItemRow[]>([]);
  const [allCustomerPayments, setAllCustomerPayments] = useState<PaymentRow[]>([]);
  const [allSalesReturns, setAllSalesReturns] = useState<SalesReturnRecord[]>([]);

  const applyPreset = (p: DatePreset) => {
    setPreset(p);
    if (p === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (p === 'yesterday') {
      const y = offsetDate(-1);
      setFromDate(y);
      setToDate(y);
    } else if (p === '7days') {
      setFromDate(offsetDate(-6));
      setToDate(today);
    } else if (p === 'month') {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    } else if (p === '6months') {
      setFromDate(offsetMonths(-6));
      setToDate(today);
    }
  };

  const loadReport = async () => {
    if (!shop) return;
    setLoading(true);
    const [
      salesRes,
      expRes,
      expCatRes,
      payRes,
      prodRes,
      unitRes,
      convRes,
      partyRes,
      ledgerRes,
      allTxRes,
      allMovRes,
      allCustPayRes,
    ] = await Promise.all([
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .eq('status', 'posted')
        .gte('transaction_date', fromDate)
        .lte('transaction_date', toDate)
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('expenses')
        .select('*')
        .eq('shop_id', shop.id)
        .gte('expense_date', fromDate)
        .lte('expense_date', toDate)
        .order('expense_date', { ascending: false }),
      supabase.from('expense_categories').select('*').eq('shop_id', shop.id),
      supabase
        .from('payments')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'active')
        .eq('payment_type', 'received')
        .gte('payment_date', fromDate)
        .lte('payment_date', toDate),
      supabase.from('v_product_stock').select('*').eq('shop_id', shop.id),
      supabase.from('units').select('*').eq('shop_id', shop.id),
      supabase.from('product_unit_conversions').select('*').eq('shop_id', shop.id),
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .in('party_type', ['customer', 'both']),
      supabase.from('party_ledger_entries').select('party_id, debit, credit').eq('shop_id', shop.id),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'posted'),
      supabase.from('stock_movements').select('*').eq('shop_id', shop.id),
      supabase
        .from('payments')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'active')
        .eq('payment_type', 'received'),
    ]);

    const allPostedTx = allTxRes.data ?? [];
    let allPostedItems: TxItemRow[] = [];
    if (allPostedTx.length > 0) {
      const { data } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          allPostedTx.map((t) => t.id)
        );
      allPostedItems = data ?? [];
    }
    const fifo = computeFifoLedger({
      products: prodRes.data ?? [],
      units: unitRes.data ?? [],
      conversions: convRes.data ?? [],
      transactions: allPostedTx,
      transactionItems: allPostedItems,
      stockMovements: allMovRes.data ?? [],
    });
    setFifoItemCosts(fifo.itemCostsById);
    setAllPostedSales(allPostedTx.filter((t) => t.transaction_type === 'sale'));
    setAllPostedSaleItems(allPostedItems);
    setAllCustomerPayments(allCustPayRes.data ?? []);
    const parsedRets: SalesReturnRecord[] = [];
    for (const m of allMovRes.data ?? []) {
      const sr = parseSalesReturnFromMovement(m);
      if (sr) parsedRets.push(sr);
    }
    setAllSalesReturns(parsedRets);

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

    const balMap = new Map<string, number>();
    for (const l of ledgerRes.data ?? []) {
      balMap.set(l.party_id, (balMap.get(l.party_id) ?? 0) + Number(l.debit || 0) - Number(l.credit || 0));
    }
    let outCredit = 0;
    for (const p of partyRes.data ?? []) {
      const b = balMap.get(p.id) ?? 0;
      if (b > 0) outCredit += b;
    }

    setSales(sRows);
    setSaleItems(items);
    setExpenses(expRes.data ?? []);
    setExpenseCats(expCatRes.data ?? []);
    setPayments(payRes.data ?? []);
    setProducts(prodRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setParties(partyRes.data ?? []);
    setTotalOutstandingCredit(outCredit);
    setLoading(false);
  };

  useEffect(() => {
    void loadReport();
  }, [shop?.id, fromDate, toDate]);

  const productMap = useMemo(() => {
    const m = new Map<string, StockRow>();
    for (const p of products) if (p.id) m.set(p.id, p);
    return m;
  }, [products]);

  const unitMap = useMemo(() => {
    const m = new Map<string, UnitRow>();
    for (const u of units) m.set(u.id, u);
    return m;
  }, [units]);

  const partyMap = useMemo(() => {
    const m = new Map<string, PartyRow>();
    for (const p of parties) m.set(p.id, p);
    return m;
  }, [parties]);

  const expCatMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of expenseCats) m.set(c.id, c.name);
    return m;
  }, [expenseCats]);

  const itemsByTx = useMemo(() => {
    const m = new Map<string, TxItemRow[]>();
    for (const it of saleItems) {
      const list = m.get(it.transaction_id) ?? [];
      list.push(it);
      m.set(it.transaction_id, list);
    }
    return m;
  }, [saleItems]);

  const rangeSalesReturns = useMemo(
    () => allSalesReturns.filter((r) => r.returnDate >= fromDate && r.returnDate <= toDate),
    [allSalesReturns, fromDate, toDate]
  );

  const summary = useMemo(
    () =>
      computeProfitSummary({
        sales,
        saleItems: allPostedSaleItems.length > 0 ? allPostedSaleItems : saleItems,
        expenses,
        creditPayments: payments,
        products,
        units,
        conversions,
        fifoItemCosts,
        allSales: allPostedSales.length > 0 ? allPostedSales : undefined,
        allCreditPayments: allCustomerPayments.length > 0 ? allCustomerPayments : undefined,
        salesReturns: rangeSalesReturns,
      }),
    [sales, saleItems, expenses, payments, products, units, conversions, fifoItemCosts, allPostedSales, allPostedSaleItems, allCustomerPayments, rangeSalesReturns]
  );

  const productProfitRows = useMemo(() => {
    const map = new Map<
      string,
      {
        productId: string;
        name: string;
        unitShort: string;
        qtyBase: number;
        revenue: number;
        cost: number;
      }
    >();
    const postedIds = new Set(sales.map((s) => s.id));
    for (const it of saleItems) {
      if (!postedIds.has(it.transaction_id)) continue;
      const prod = productMap.get(it.product_id);
      const factor = getUnitConversionFactor(prod, it.unit_id, units, conversions);
      const qtyBase = Number(it.quantity || 0) * factor;
      const rev = Number(it.line_total || 0);
      const cost = getItemCostOfGoods(it, products, units, conversions, fifoItemCosts);
      const prev = map.get(it.product_id) ?? {
        productId: it.product_id,
        name: prod?.name || 'Product',
        unitShort: prod?.base_unit_short_name || '',
        qtyBase: 0,
        revenue: 0,
        cost: 0,
      };
      prev.qtyBase += qtyBase;
      prev.revenue += rev;
      prev.cost += cost;
      map.set(it.product_id, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [sales, saleItems, productMap, products, units, conversions, fifoItemCosts]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Sales History &amp; Profit Reports</h1>
          <p className="text-sm text-slate-600">
            Filter by date range, view Net Profit, and download or share PDF reports.
          </p>
        </div>
        <DocumentActionsBar
          targetRef={reportRef}
          fileName={`Sales-Profit-Report-${fromDate}-to-${toDate}`}
          recipientName="Report"
          whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Sales & Profit Report*\nPeriod: ${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}\nTotal Sales: ${formatCurrency(summary.totalSales)}\nExpenses: ${formatCurrency(summary.expenses)}\nNet Profit: ${formatCurrency(summary.netProfit)}\nCash Received: ${formatCurrency(summary.totalCashReceived)}\nOutstanding Credit: ${formatCurrency(totalOutstandingCredit)}`}
        />
      </div>

      {/* Date Range Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7days', label: 'Last 7 Days' },
              { id: 'month', label: 'This Month' },
              { id: '6months', label: 'Last 6 Months' },
              { id: 'custom', label: 'Custom Range' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                preset === p.id
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <Calendar className="w-4 h-4" />
            <span>From:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPreset('custom');
                setFromDate(e.target.value);
              }}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span>To:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setPreset('custom');
                setToDate(e.target.value);
              }}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>
      </div>

      {/* Printable / Exportable Report Area */}
      <div ref={reportRef} className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-6">
        <BusinessHeader
          shop={shop}
          logoUrl={logoUrl}
          documentTitle="SALES & PROFIT REPORT"
          documentMeta={`Period: ${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}`}
        />

        {/* Profit Summary Cards (Cash-Basis Realized Profit & Full Breakdown) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] uppercase font-semibold text-slate-500">Total Sales</div>
            <div className="text-lg font-bold text-navy-900 mt-1">
              {formatCurrency(summary.totalSales)}
            </div>
            <div className="text-[10px] text-slate-500">
              Cash {formatCurrency(summary.cashSales)} · Credit {formatCurrency(summary.creditSales)}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] uppercase font-semibold text-slate-500">Cash Received</div>
            <div className="text-lg font-bold text-emerald-700 mt-1">
              {formatCurrency(summary.totalCashReceived)}
            </div>
            <div className="text-[10px] text-slate-500">
              Sales {formatCurrency(summary.cashFromSales)} · Credit Pay {formatCurrency(summary.cashFromCreditPayments)}
            </div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
            <div className="text-[11px] uppercase font-semibold text-amber-800">
              Outstanding Credit
            </div>
            <div className="text-lg font-bold text-amber-700 mt-1">
              {formatCurrency(totalOutstandingCredit)}
            </div>
            <div className="text-[10px] text-amber-700">Not counted in realized profit</div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] uppercase font-semibold text-slate-500">
              FIFO Cost (Realized / Total)
            </div>
            <div className="text-lg font-bold text-slate-700 mt-1">
              {formatCurrency(summary.realizedCogs)}
            </div>
            <div className="text-[10px] text-slate-500">
              Total Billed COGS: {formatCurrency(summary.cogs)}
            </div>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            <div className="text-[11px] uppercase font-bold text-emerald-800">
              Net Cash-Basis Profit
            </div>
            <div
              className={`text-lg font-extrabold mt-1 ${
                summary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatCurrency(summary.netProfit)}
            </div>
            <div className="text-[10px] text-slate-600">
              Realized Gross {formatCurrency(summary.realizedGrossProfit)} − Exp {formatCurrency(summary.expenses)}
            </div>
          </div>
        </div>

        {/* Sales Transactions Table */}
        <div>
          <h3 className="text-sm font-bold text-navy-900 mb-2 flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-gold-600" />
            Sales Transactions ({sales.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Bill #</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Products &amp; Quantities</th>
                  <th className="px-3 py-2.5">Description</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">FIFO Cost</th>
                  <th className="px-3 py-2.5 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                      Loading...
                    </td>
                  </tr>
                ) : sales.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                      No sales in this date range.
                    </td>
                  </tr>
                ) : (
                  sales.map((s) => {
                    const txItems = itemsByTx.get(s.id) ?? [];
                    const txCost = txItems.reduce(
                      (sum, it) => sum + getItemCostOfGoods(it, products, units, conversions, fifoItemCosts),
                      0
                    );
                    const txProfit = Number(s.total_amount || 0) - txCost;
                    const cust =
                      (s.party_id ? partyMap.get(s.party_id)?.name : null) ||
                      s.customer_name ||
                      'Walk-in';
                    return (
                      <tr key={s.id}>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                          {formatDateDisplay(s.transaction_date)}
                        </td>
                        <td className="px-3 py-2 font-bold text-navy-900">{s.invoice_number}</td>
                        <td className="px-3 py-2">{cust}</td>
                        <td className="px-3 py-2 text-xs text-slate-700">
                          {txItems
                            .map((it) => {
                              const p = productMap.get(it.product_id);
                              const u = unitMap.get(it.unit_id);
                              return `${p?.name || 'Item'} (${formatNumber(it.quantity)} ${u?.short_name || ''} @ ${formatCurrency(it.line_total)})`;
                            })
                            .join(', ') || '-'}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-700">
                          {s.notes || '—'}
                        </td>
                        <td className="px-3 py-2 uppercase text-xs font-bold">
                          <span
                            className={
                              s.bill_type === 'cash' ? 'text-emerald-700' : 'text-amber-700'
                            }
                          >
                            {s.bill_type}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-navy-900">
                          {formatCurrency(s.total_amount)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600">
                          {formatCurrency(txCost)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-bold ${
                            txProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatCurrency(txProfit)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Product-wise Profit (FIFO) */}
        <div>
          <h3 className="text-sm font-bold text-navy-900 mb-2">
            Product-wise Profit (FIFO)
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Product</th>
                  <th className="px-3 py-2.5 text-right">Qty Sold</th>
                  <th className="px-3 py-2.5 text-right">Sales Revenue</th>
                  <th className="px-3 py-2.5 text-right">FIFO Cost</th>
                  <th className="px-3 py-2.5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {productProfitRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                      No product sales in this date range.
                    </td>
                  </tr>
                ) : (
                  productProfitRows.map((row) => {
                    const gross = row.revenue - row.cost;
                    return (
                      <tr key={row.productId}>
                        <td className="px-3 py-2 font-semibold text-navy-900">{row.name}</td>
                        <td className="px-3 py-2 text-right">
                          {formatNumber(row.qtyBase)} {row.unitShort}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          {formatCurrency(row.revenue)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600">
                          {formatCurrency(row.cost)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-bold ${
                            gross >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatCurrency(gross)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Expenses Table */}
        <div>
          <h3 className="text-sm font-bold text-navy-900 mb-2">
            Expenses ({expenses.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">Description</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                      No expenses in this date range.
                    </td>
                  </tr>
                ) : (
                  expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 text-slate-600">
                        {formatDateDisplay(e.expense_date)}
                      </td>
                      <td className="px-3 py-2 font-semibold">
                        {expCatMap.get(e.category_id) || 'Expense'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{e.description || '-'}</td>
                      <td className="px-3 py-2 text-right font-bold text-red-700">
                        {formatCurrency(e.amount)}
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
  );
};

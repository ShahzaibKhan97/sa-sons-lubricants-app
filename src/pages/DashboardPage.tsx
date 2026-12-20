import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Boxes,
  CreditCard,
  PlusCircle,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { computeFifoLedger, type FifoSaleItemCost } from '../lib/fifoUtils';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { computeProfitSummary } from '../lib/profitUtils';
import { parseSalesReturnFromMovement, type SalesReturnRecord } from '../lib/returnsUtils';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type ExpenseRow = Tables<'expenses'>;
type PaymentRow = Tables<'payments'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;

export const DashboardPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [loading, setLoading] = useState(true);

  const [products, setProducts] = useState<StockRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [monthSales, setMonthSales] = useState<TxRow[]>([]);
  const [monthSaleItems, setMonthSaleItems] = useState<TxItemRow[]>([]);
  const [monthExpenses, setMonthExpenses] = useState<ExpenseRow[]>([]);
  const [monthPayments, setMonthPayments] = useState<PaymentRow[]>([]);
  const [totalRemainingCredit, setTotalRemainingCredit] = useState(0);
  const [allTimeCashReceived, setAllTimeCashReceived] = useState(0);
  const [recentSales, setRecentSales] = useState<TxRow[]>([]);
  const [dueSupplierBillsCount, setDueSupplierBillsCount] = useState(0);
  const [fifoItemCosts, setFifoItemCosts] = useState<Map<string, FifoSaleItemCost>>(new Map());
  const [allPostedSales, setAllPostedSales] = useState<TxRow[]>([]);
  const [allPostedSaleItems, setAllPostedSaleItems] = useState<TxItemRow[]>([]);
  const [allCustomerPayments, setAllCustomerPayments] = useState<PaymentRow[]>([]);
  const [allSalesReturns, setAllSalesReturns] = useState<SalesReturnRecord[]>([]);

  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;

  const loadDashboard = async () => {
    if (!shop) return;
    setLoading(true);

    const [
      stockRes,
      unitRes,
      convRes,
      monthSalesRes,
      monthExpRes,
      monthPayRes,
      allSalesRes,
      allPayRes,
      ledgerRes,
      partiesRes,
      recentRes,
      allMovResEarly,
    ] = await Promise.all([
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase.from('units').select('*').eq('shop_id', shop.id),
      supabase.from('product_unit_conversions').select('*').eq('shop_id', shop.id),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .eq('status', 'posted')
        .gte('transaction_date', monthStart)
        .lte('transaction_date', today),
      supabase
        .from('expenses')
        .select('*')
        .eq('shop_id', shop.id)
        .gte('expense_date', monthStart)
        .lte('expense_date', today),
      supabase
        .from('payments')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'active')
        .eq('payment_type', 'received')
        .gte('payment_date', monthStart)
        .lte('payment_date', today),
      supabase
        .from('business_transactions')
        .select('id, bill_type, total_amount, paid_amount')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .eq('status', 'posted'),
      supabase
        .from('payments')
        .select('amount, transaction_id')
        .eq('shop_id', shop.id)
        .eq('status', 'active')
        .eq('payment_type', 'received'),
      supabase
        .from('party_ledger_entries')
        .select('party_id, debit, credit')
        .eq('shop_id', shop.id),
      supabase
        .from('parties')
        .select('id, party_type')
        .eq('shop_id', shop.id)
        .in('party_type', ['customer', 'both']),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .eq('status', 'posted')
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(6),
      supabase.from('stock_movements').select('*').eq('shop_id', shop.id),
    ]);

    const mSales = monthSalesRes.data ?? [];
    let mItems: TxItemRow[] = [];
    if (mSales.length > 0) {
      const { data: itemRows } = await supabase
        .from('transaction_items')
        .select('*')
        .in(
          'transaction_id',
          mSales.map((s) => s.id)
        );
      mItems = itemRows ?? [];
    }

    // Remaining customer credit from ledger entries
    const partyBalances = new Map<string, number>();
    for (const entry of ledgerRes.data ?? []) {
      partyBalances.set(
        entry.party_id,
        (partyBalances.get(entry.party_id) ?? 0) + Number(entry.debit || 0) - Number(entry.credit || 0)
      );
    }
    let remCredit = 0;
    for (const p of partiesRes.data ?? []) {
      const bal = partyBalances.get(p.id) ?? 0;
      if (bal > 0) remCredit += bal;
    }

    // All-time cash received (avoid double-counting linked payments; deduct cash sales-return refunds)
    const allLinkedByTx = new Map<string, number>();
    for (const p of allPayRes.data ?? []) {
      if (p.transaction_id) {
        allLinkedByTx.set(
          p.transaction_id,
          (allLinkedByTx.get(p.transaction_id) ?? 0) + Number(p.amount || 0)
        );
      }
    }
    const cashFromAllSales = (allSalesRes.data ?? []).reduce((sum, s) => {
      const linked = allLinkedByTx.get(s.id) ?? 0;
      const rawPaid = Number(s.paid_amount || 0);
      if (s.bill_type === 'cash') {
        const effPaid = rawPaid > 0 ? rawPaid : Number(s.total_amount || 0);
        return sum + Math.max(0, effPaid - linked);
      }
      return sum + Math.max(0, rawPaid - linked);
    }, 0);
    const cashFromAllPayments = (allPayRes.data ?? []).reduce(
      (sum, p) => sum + Number(p.amount || 0),
      0
    );
    let allTimeCashRefunds = 0;
    for (const m of allMovResEarly.data ?? []) {
      const sr = parseSalesReturnFromMovement(m);
      if (sr && sr.refundMethod === 'cash') {
        allTimeCashRefunds += Number(sr.refundAmount || 0);
      }
    }

    setProducts(stockRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setMonthSales(mSales);
    setMonthSaleItems(mItems);
    setMonthExpenses(monthExpRes.data ?? []);
    setMonthPayments(monthPayRes.data ?? []);
    setTotalRemainingCredit(remCredit);
    setAllTimeCashReceived(Math.max(0, cashFromAllSales + cashFromAllPayments - allTimeCashRefunds));
    setRecentSales(recentRes.data ?? []);

    if (isOwner) {
      const [allTxRes, allMovRes, allCustPayRes] = await Promise.all([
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
      const allTx = allTxRes.data ?? [];
      let allItems: TxItemRow[] = [];
      if (allTx.length > 0) {
        const { data } = await supabase
          .from('transaction_items')
          .select('*')
          .in(
            'transaction_id',
            allTx.map((t) => t.id)
          );
        allItems = data ?? [];
      }
      const fifo = computeFifoLedger({
        products: stockRes.data ?? [],
        units: unitRes.data ?? [],
        conversions: convRes.data ?? [],
        transactions: allTx,
        transactionItems: allItems,
        stockMovements: allMovRes.data ?? [],
      });
      setFifoItemCosts(fifo.itemCostsById);
      setAllPostedSales(allTx.filter((t) => t.transaction_type === 'sale'));
      setAllPostedSaleItems(allItems);
      setAllCustomerPayments(allCustPayRes.data ?? []);
      const parsedRets: SalesReturnRecord[] = [];
      for (const m of allMovRes.data ?? []) {
        const sr = parseSalesReturnFromMovement(m);
        if (sr) parsedRets.push(sr);
      }
      setAllSalesReturns(parsedRets);

      const weekAhead = (() => {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        return d.toISOString().slice(0, 10);
      })();
      const { data: dueBills } = await supabase
        .from('business_transactions')
        .select('id, total_amount, paid_amount, due_date')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'purchase')
        .eq('status', 'posted')
        .not('due_date', 'is', null)
        .lte('due_date', weekAhead);
      const unpaidDue = (dueBills ?? []).filter(
        (b) => Number(b.total_amount || 0) - Number(b.paid_amount || 0) > 0.01
      );
      setDueSupplierBillsCount(unpaidDue.length);
    }

    setLoading(false);
  };

  useEffect(() => {
    void loadDashboard();
  }, [shop?.id]);

  const todaySummary = useMemo(() => {
    const tSales = monthSales.filter((s) => s.transaction_date === today);
    const tExp = monthExpenses.filter((e) => e.expense_date === today);
    const tPay = monthPayments.filter((p) => p.payment_date === today);
    const tRets = allSalesReturns.filter((r) => r.returnDate === today);
    return computeProfitSummary({
      sales: tSales,
      saleItems: allPostedSaleItems.length > 0 ? allPostedSaleItems : monthSaleItems,
      expenses: tExp,
      creditPayments: tPay,
      products,
      units,
      conversions,
      fifoItemCosts,
      allSales: allPostedSales.length > 0 ? allPostedSales : undefined,
      allCreditPayments: allCustomerPayments.length > 0 ? allCustomerPayments : undefined,
      salesReturns: tRets,
    });
  }, [monthSales, monthSaleItems, monthExpenses, monthPayments, products, units, conversions, today, fifoItemCosts, allPostedSales, allPostedSaleItems, allCustomerPayments, allSalesReturns]);

  const monthSummary = useMemo(() => {
    const mRets = allSalesReturns.filter((r) => r.returnDate >= monthStart && r.returnDate <= today);
    return computeProfitSummary({
      sales: monthSales,
      saleItems: allPostedSaleItems.length > 0 ? allPostedSaleItems : monthSaleItems,
      expenses: monthExpenses,
      creditPayments: monthPayments,
      products,
      units,
      conversions,
      fifoItemCosts,
      allSales: allPostedSales.length > 0 ? allPostedSales : undefined,
      allCreditPayments: allCustomerPayments.length > 0 ? allCustomerPayments : undefined,
      salesReturns: mRets,
    });
  }, [monthSales, monthSaleItems, monthExpenses, monthPayments, products, units, conversions, fifoItemCosts, allPostedSales, allPostedSaleItems, allCustomerPayments, allSalesReturns, monthStart, today]);

  const outOfStockProducts = products.filter((p) => p.is_out_of_stock);
  const lowStockProducts = products.filter((p) => !p.is_out_of_stock && p.is_low_stock);
  const inStockCount = products.filter((p) => !p.is_out_of_stock).length;
  const alertProducts = [...outOfStockProducts, ...lowStockProducts];

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Dashboard</h1>
          <p className="text-sm text-slate-600">
            Daily &amp; monthly overview for {shop?.name || 'S A & Sons Lubricants'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/sales"
            className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2 rounded-lg transition"
          >
            <PlusCircle className="w-4 h-4 text-gold-400" />
            New Sale
          </Link>
          <Link
            to="/expenses"
            className="inline-flex items-center gap-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold px-3.5 py-2 rounded-lg transition"
          >
            <Wallet className="w-4 h-4 text-amber-600" />
            Add Expense
          </Link>
          <Link
            to="/cash-credit"
            className="inline-flex items-center gap-1.5 bg-gold-500 hover:bg-gold-600 text-navy-950 text-sm font-semibold px-3.5 py-2 rounded-lg transition"
          >
            <Banknote className="w-4 h-4" />
            Receive Credit
          </Link>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium px-3 py-2 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Supplier Payment Reminder (Owner) */}
      {isOwner && dueSupplierBillsCount > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Bell className="w-5 h-5 text-amber-700 shrink-0" />
            <div className="text-sm text-amber-900">
              <strong>Supplier Payment Reminder:</strong> You have{' '}
              <strong>{dueSupplierBillsCount}</strong> supplier bill(s) overdue or due within 7 days.
            </div>
          </div>
          <Link
            to="/suppliers"
            className="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shrink-0 text-center"
          >
            View Schedule
          </Link>
        </div>
      )}

      {/* Today's Key Metrics */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
          Today ({formatDateDisplay(today)})
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
              <span>Today&apos;s Total Sales</span>
              <Receipt className="w-4 h-4 text-navy-700" />
            </div>
            <div className="mt-2 text-2xl font-bold text-navy-900">
              {formatCurrency(todaySummary.totalSales)}
            </div>
            <div className="mt-1 text-xs text-slate-500 flex items-center gap-3">
              <span>Cash: <strong className="text-emerald-700">{formatCurrency(todaySummary.cashSales)}</strong></span>
              <span>Credit: <strong className="text-amber-700">{formatCurrency(todaySummary.creditSales)}</strong></span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
              <span>Today&apos;s Expenses</span>
              <TrendingDown className="w-4 h-4 text-red-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-red-700">
              {formatCurrency(todaySummary.expenses)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Deducted from today&apos;s profit
            </div>
          </div>

          {isOwner && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
                <span>Today&apos;s Net Profit</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div
                className={`mt-2 text-2xl font-bold ${
                  todaySummary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatCurrency(todaySummary.netProfit)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Cost: {formatCurrency(todaySummary.cogs)}
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
              <span>Cash &amp; Credit</span>
              <CreditCard className="w-4 h-4 text-gold-600" />
            </div>
            <div className="mt-2 text-lg font-bold text-emerald-700">
              Cash: {formatCurrency(allTimeCashReceived)}
            </div>
            <div className="mt-1 text-sm font-semibold text-amber-700">
              Credit Due: {formatCurrency(totalRemainingCredit)}
            </div>
          </div>
        </div>
      </div>

      {/* Monthly Profit Report Summary (Owner) */}
      {isOwner && (
        <div className="bg-navy-900 text-white rounded-xl p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-white">This Month&apos;s Profit Report</h2>
              <p className="text-xs text-slate-300">
                {formatDateDisplay(monthStart)} to {formatDateDisplay(today)}
              </p>
            </div>
            <Link
              to="/reports"
              className="text-xs font-semibold text-gold-400 hover:text-gold-300"
            >
              Open Full Reports →
            </Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-navy-800/80 rounded-lg p-3">
              <div className="text-[11px] uppercase text-slate-300">Monthly Sales</div>
              <div className="text-lg font-bold text-white mt-1">
                {formatCurrency(monthSummary.totalSales)}
              </div>
            </div>
            <div className="bg-navy-800/80 rounded-lg p-3">
              <div className="text-[11px] uppercase text-slate-300">Product Cost (COGS)</div>
              <div className="text-lg font-bold text-slate-200 mt-1">
                {formatCurrency(monthSummary.cogs)}
              </div>
            </div>
            <div className="bg-navy-800/80 rounded-lg p-3">
              <div className="text-[11px] uppercase text-slate-300">Monthly Expenses</div>
              <div className="text-lg font-bold text-red-300 mt-1">
                {formatCurrency(monthSummary.expenses)}
              </div>
            </div>
            <div className="bg-navy-800/80 rounded-lg p-3">
              <div className="text-[11px] uppercase text-slate-300">Cash Received</div>
              <div className="text-lg font-bold text-emerald-300 mt-1">
                {formatCurrency(monthSummary.totalCashReceived)}
              </div>
            </div>
            <div className="bg-gold-500 text-navy-950 rounded-lg p-3">
              <div className="text-[11px] uppercase font-bold">Monthly Net Profit</div>
              <div className="text-lg font-extrabold mt-1">
                {formatCurrency(monthSummary.netProfit)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stock Overview & Alerts + Recent Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Current Stock Overview & Alerts */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Boxes className="w-4 h-4 text-navy-700" />
              <h2 className="font-bold text-navy-900">Stock Overview &amp; Alerts</h2>
            </div>
            <Link to="/demand" className="text-xs font-semibold text-navy-700 hover:text-gold-600">
              View Demand ({alertProducts.length}) →
            </Link>
          </div>
          <div className="p-4 grid grid-cols-3 gap-3 border-b border-slate-100 bg-slate-50/70">
            <div className="text-center">
              <div className="text-xl font-bold text-emerald-700">{inStockCount}</div>
              <div className="text-xs text-slate-600">In Stock</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-bold text-amber-600">{lowStockProducts.length}</div>
              <div className="text-xs text-slate-600">Low Stock</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-bold text-red-600">{outOfStockProducts.length}</div>
              <div className="text-xs text-slate-600">Out of Stock</div>
            </div>
          </div>
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
            {alertProducts.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                All products are well stocked!
              </div>
            ) : (
              alertProducts.map((item) => (
                <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-navy-900 truncate">{item.name}</div>
                    <div className="text-xs text-slate-500">
                      Alert at: {formatNumber(item.minimum_stock)} {item.base_unit_short_name || item.base_unit_name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        item.is_out_of_stock
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3" />
                      {item.is_out_of_stock
                        ? 'OUT OF STOCK'
                        : `${formatNumber(item.current_stock)} ${item.base_unit_short_name || ''} LEFT`}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Sales */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-bold text-navy-900">Recent Sales</h2>
            <Link to="/sales" className="text-xs font-semibold text-navy-700 hover:text-gold-600">
              All Sales →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {recentSales.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">No sales recorded yet.</div>
            ) : (
              recentSales.map((s) => (
                <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-navy-900 truncate">
                      {s.invoice_number} — {s.customer_name || 'Walk-in Customer'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatDateDisplay(s.transaction_date)} ·{' '}
                      <span
                        className={`font-semibold uppercase ${
                          s.bill_type === 'cash' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {s.bill_type}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-navy-900">
                      {formatCurrency(s.total_amount)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

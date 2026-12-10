import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  CreditCard,
  Package,
  PlusCircle,
  Receipt,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;
type TxRow = Tables<'business_transactions'>;
type PaymentRow = Tables<'payments'>;

export const DashboardPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<StockRow[]>([]);
  const [recentSales, setRecentSales] = useState<TxRow[]>([]);
  const [recentPurchases, setRecentPurchases] = useState<TxRow[]>([]);
  const [recentPayments, setRecentPayments] = useState<PaymentRow[]>([]);
  const [customerReceivable, setCustomerReceivable] = useState(0);
  const [supplierPayable, setSupplierPayable] = useState(0);
  const [todaySalesTotal, setTodaySalesTotal] = useState(0);

  const loadDashboard = async () => {
    if (!shop) return;
    setLoading(true);
    const today = new Date().toISOString().slice(0, 10);

    const [stockRes, salesRes, todaySalesRes] = await Promise.all([
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .order('created_at', { ascending: false })
        .limit(6),
      supabase
        .from('business_transactions')
        .select('total_amount')
        .eq('shop_id', shop.id)
        .eq('transaction_type', 'sale')
        .eq('status', 'posted')
        .eq('transaction_date', today),
    ]);

    setProducts(stockRes.data ?? []);
    setRecentSales(salesRes.data ?? []);
    const todaySum = (todaySalesRes.data ?? []).reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
    setTodaySalesTotal(todaySum);

    if (isOwner) {
      const [purchasesRes, paymentsRes, ledgerRes, partiesRes] = await Promise.all([
        supabase
          .from('business_transactions')
          .select('*')
          .eq('shop_id', shop.id)
          .eq('transaction_type', 'purchase')
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('payments')
          .select('*')
          .eq('shop_id', shop.id)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('party_ledger_entries')
          .select('party_id, debit, credit')
          .eq('shop_id', shop.id),
        supabase
          .from('parties')
          .select('id, party_type')
          .eq('shop_id', shop.id),
      ]);

      setRecentPurchases(purchasesRes.data ?? []);
      setRecentPayments(paymentsRes.data ?? []);

      // Compute exact customer receivable & supplier payable from actual ledger entries
      const partyBalanceMap = new Map<string, number>();
      for (const entry of ledgerRes.data ?? []) {
        const prev = partyBalanceMap.get(entry.party_id) ?? 0;
        partyBalanceMap.set(entry.party_id, prev + Number(entry.debit || 0) - Number(entry.credit || 0));
      }

      let receivable = 0;
      let payable = 0;
      for (const p of partiesRes.data ?? []) {
        const net = partyBalanceMap.get(p.id) ?? 0;
        if (net > 0 && (p.party_type === 'customer' || p.party_type === 'both')) {
          receivable += net;
        } else if (net < 0 && (p.party_type === 'supplier' || p.party_type === 'both')) {
          payable += Math.abs(net);
        }
      }
      setCustomerReceivable(receivable);
      setSupplierPayable(payable);
    }

    setLoading(false);
  };

  useEffect(() => {
    void loadDashboard();
  }, [shop?.id, isOwner]);

  const outOfStockProducts = products.filter((p) => p.is_out_of_stock);
  const lowStockProducts = products.filter((p) => !p.is_out_of_stock && p.is_low_stock);
  const inStockCount = products.filter((p) => !p.is_out_of_stock).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Business Dashboard</h1>
          <p className="text-sm text-slate-600">
            Live operational summary for {shop?.name || 'S A & Sons Lubricants'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/sales"
            className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-xs sm:text-sm font-semibold px-3.5 py-2 rounded-lg transition"
          >
            <PlusCircle className="w-4 h-4 text-gold-400" />
            New Sale Bill
          </Link>
          {isOwner && (
            <Link
              to="/purchases"
              className="inline-flex items-center gap-1.5 bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs sm:text-sm font-semibold px-3.5 py-2 rounded-lg transition"
            >
              <ShoppingCart className="w-4 h-4" />
              New Purchase
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium px-3 py-2 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Cards (100% live DB records) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Total Products</span>
            <Package className="w-4 h-4 text-navy-800" />
          </div>
          <div className="text-2xl font-extrabold text-navy-900 mt-1">{products.length}</div>
          <div className="text-xs text-emerald-700 mt-1">{inStockCount} available in stock</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Low / Out of Stock</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-extrabold text-navy-900 mt-1">
            {outOfStockProducts.length + lowStockProducts.length}
          </div>
          <div className="text-xs mt-1 flex gap-2">
            <span className="text-red-600 font-semibold">{outOfStockProducts.length} OUT OF STOCK</span>
            <span className="text-amber-600">{lowStockProducts.length} Low</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Today&apos;s Posted Sales</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-navy-900 mt-1">
            {formatCurrency(todaySalesTotal)}
          </div>
          <div className="text-xs text-slate-500 mt-1">From posted bills today</div>
        </div>

        {isOwner ? (
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Party Balances</span>
              <CreditCard className="w-4 h-4 text-gold-600" />
            </div>
            <div className="mt-1 space-y-0.5">
              <div className="text-sm font-bold text-emerald-700 flex items-center gap-1">
                <ArrowDownLeft className="w-3.5 h-3.5" />
                Receivable: {formatCurrency(customerReceivable)}
              </div>
              <div className="text-sm font-bold text-red-700 flex items-center gap-1">
                <ArrowUpRight className="w-3.5 h-3.5" />
                Payable: {formatCurrency(supplierPayable)}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Stock Status</span>
              <Boxes className="w-4 h-4 text-navy-800" />
            </div>
            <div className="text-2xl font-extrabold text-emerald-700 mt-1">{inStockCount}</div>
            <div className="text-xs text-slate-500 mt-1">Products ready for sale</div>
          </div>
        )}
      </div>

      {/* Stock Alerts & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Out-of-Stock & Low-Stock Alerts */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Inventory Alerts
            </h2>
            <Link to="/inventory" className="text-xs font-semibold text-navy-800 hover:underline">
              View Inventory
            </Link>
          </div>
          {outOfStockProducts.length === 0 && lowStockProducts.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              {products.length === 0
                ? 'No products added yet. Add products under Products & Units.'
                : 'All active products are sufficiently stocked.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {[...outOfStockProducts, ...lowStockProducts].slice(0, 10).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{item.name}</div>
                    <div className="text-xs text-slate-500">
                      Min: {formatNumber(item.minimum_stock)} {item.base_unit_short_name || item.base_unit_name || ''}
                    </div>
                  </div>
                  {item.is_out_of_stock ? (
                    <span className="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">
                      OUT OF STOCK
                    </span>
                  ) : (
                    <span className="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                      Low: {formatNumber(item.current_stock)} {item.base_unit_short_name || ''}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Sales */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-gold-600" />
              Recent Sales
            </h2>
            <Link to="/sales" className="text-xs font-semibold text-navy-800 hover:underline">
              All Sales
            </Link>
          </div>
          {recentSales.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No sales bills recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentSales.map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-navy-900">{tx.invoice_number}</div>
                    <div className="text-xs text-slate-500">
                      {formatDateDisplay(tx.transaction_date)} · {tx.bill_type.toUpperCase()} · {tx.status}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-slate-900">{formatCurrency(tx.total_amount)}</div>
                    <div className="text-xs text-slate-500">Paid: {formatCurrency(tx.paid_amount)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Owner-Only Recent Purchases & Payments */}
      {isOwner && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-navy-900">Recent Purchases</h2>
              <Link to="/purchases" className="text-xs font-semibold text-navy-800 hover:underline">
                All Purchases
              </Link>
            </div>
            {recentPurchases.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No purchases recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentPurchases.map((tx) => (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-navy-900">{tx.invoice_number}</div>
                      <div className="text-xs text-slate-500">
                        {formatDateDisplay(tx.transaction_date)} · {tx.status}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-slate-900">{formatCurrency(tx.total_amount)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-navy-900">Recent Payments &amp; Receipts</h2>
              <Link to="/payments" className="text-xs font-semibold text-navy-800 hover:underline">
                All Payments
              </Link>
            </div>
            {recentPayments.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No payments or receipts recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentPayments.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-slate-800 capitalize">
                        {p.payment_type === 'received' ? 'Receipt' : 'Payment'} ({p.payment_method.replace('_', ' ')})
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatDateDisplay(p.payment_date)} {p.reference_number ? `· Ref: ${p.reference_number}` : ''}
                      </div>
                    </div>
                    <div
                      className={`text-sm font-bold ${
                        p.payment_type === 'received' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {p.payment_type === 'received' ? '+' : '-'}
                      {formatCurrency(p.amount)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

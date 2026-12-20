import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, PackagePlus, Save, Search } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type StockRow = Tables<'v_product_stock'>;

interface DemandItem {
  stock: StockRow;
  demandQty: string;
}

export const DemandPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<DemandItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadDemand = async () => {
    if (!shop) return;
    setLoading(true);
    const [stockRes, prodRes] = await Promise.all([
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase.from('products').select('id, demand_qty').eq('shop_id', shop.id),
    ]);

    const demandMap = new Map<string, number>();
    for (const p of prodRes.data ?? []) {
      demandMap.set(p.id, Number(p.demand_qty || 0));
    }

    const alerts = (stockRes.data ?? [])
      .filter((s) => s.is_out_of_stock || s.is_low_stock)
      .map((s) => ({
        stock: s,
        demandQty: String(s.id ? demandMap.get(s.id) ?? 0 : 0),
      }));

    setItems(alerts);
    setLoading(false);
  };

  useEffect(() => {
    void loadDemand();
  }, [shop?.id]);

  const handleSaveQty = async (productId: string, qtyStr: string) => {
    const qty = Math.max(0, Number(qtyStr || 0));
    setSavingId(productId);
    const { error } = await supabase
      .from('products')
      .update({ demand_qty: qty })
      .eq('id', productId);
    setSavingId(null);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }
    setFeedback({ type: 'success', text: 'Purchase demand quantity saved.' });
  };

  const handleMarkPurchased = async (item: DemandItem) => {
    if (!shop || !item.stock.id) return;
    const qty = Number(item.demandQty || 0);
    if (qty <= 0) {
      setFeedback({ type: 'error', text: 'Enter a quantity > 0 before adding to stock.' });
      return;
    }

    setSavingId(item.stock.id);
    const { error: movErr } = await supabase.from('stock_movements').insert({
      shop_id: shop.id,
      product_id: item.stock.id,
      movement_type: 'purchase',
      quantity_change: qty,
      notes: 'Restocked from Demand list',
    });

    if (movErr) {
      setSavingId(null);
      setFeedback({ type: 'error', text: movErr.message });
      return;
    }

    await supabase.from('products').update({ demand_qty: 0 }).eq('id', item.stock.id);
    setSavingId(null);
    setFeedback({
      type: 'success',
      text: `Added ${formatNumber(qty)} ${item.stock.base_unit_short_name} to "${item.stock.name}" stock.`,
    });
    await loadDemand();
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => (it.stock.name ?? '').toLowerCase().includes(q));
  }, [items, search]);

  const whatsAppSummary = filteredItems
    .map(
      (it) =>
        `• ${it.stock.name}: Need ${it.demandQty || '0'} ${it.stock.base_unit_short_name} (Left: ${formatNumber(it.stock.current_stock)})`
    )
    .join('\n');

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Demand &amp; Restock Alerts</h1>
          <p className="text-sm text-slate-600">
            Products at zero or low stock appear here automatically. Set how much to purchase.
          </p>
        </div>
        {items.length > 0 && (
          <DocumentActionsBar
            targetRef={printRef}
            fileName={`Demand-List-${new Date().toISOString().slice(0, 10)}`}
            recipientName="Supplier"
            whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Purchase Demand*\n${whatsAppSummary}`}
          />
        )}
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

      <div className="bg-white rounded-xl border border-slate-200 p-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search demand products..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
      </div>

      <div ref={printRef} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="print-only p-5 border-b border-slate-200">
          <BusinessHeader
            shop={shop}
            logoUrl={logoUrl}
            documentTitle="PURCHASE DEMAND LIST"
            documentMeta={`Date: ${new Date().toISOString().slice(0, 10)}`}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Current Stock</th>
                <th className="px-4 py-3 text-right">Alert Level</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Purchase Rate</th>
                <th className="px-4 py-3">Qty to Purchase</th>
                {isOwner && <th className="no-print px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Checking stock levels...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center">
                    <div className="flex flex-col items-center gap-2 text-emerald-700">
                      <CheckCircle2 className="w-8 h-8" />
                      <div className="font-bold">All products are well stocked!</div>
                      <div className="text-xs text-slate-500">
                        No items are currently at or below their minimum stock alert level.
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const pid = item.stock.id ?? '';
                  return (
                    <tr key={pid} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-navy-900">{item.stock.name}</td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {formatNumber(item.stock.current_stock)} {item.stock.base_unit_short_name}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">
                        {formatNumber(item.stock.minimum_stock)} {item.stock.base_unit_short_name}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            item.stock.is_out_of_stock
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <AlertTriangle className="w-3 h-3" />
                          {item.stock.is_out_of_stock ? 'OUT OF STOCK' : 'LOW STOCK'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700">
                        {formatCurrency(item.stock.purchase_price)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={item.demandQty}
                            onChange={(e) => {
                              const val = e.target.value;
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.stock.id === pid ? { ...x, demandQty: val } : x
                                )
                              );
                            }}
                            className="no-print w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm font-bold text-navy-900"
                          />
                          <span className="print-only font-bold text-navy-900">
                            {formatNumber(Number(item.demandQty || 0))}
                          </span>
                          <span className="text-xs text-slate-500">
                            {item.stock.base_unit_short_name}
                          </span>
                        </div>
                      </td>
                      {isOwner && (
                        <td className="no-print px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={savingId === pid}
                            onClick={() => void handleSaveQty(pid, item.demandQty)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={savingId === pid}
                            onClick={() => void handleMarkPurchased(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            <PackagePlus className="w-3.5 h-3.5" />
                            Add to Stock
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

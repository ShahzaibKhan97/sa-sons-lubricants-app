import React, { useEffect, useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type EditHistoryRow = Tables<'record_edit_history'>;

export const AuditHistoryPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [rows, setRows] = useState<EditHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableFilter, setTableFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const load = async () => {
      if (!shop || !isOwner) return;
      setLoading(true);
      const { data } = await supabase
        .from('record_edit_history')
        .select('*')
        .eq('shop_id', shop.id)
        .order('changed_at', { ascending: false })
        .limit(200);
      setRows(data ?? []);
      setLoading(false);
    };
    void load();
  }, [shop?.id, isOwner]);

  const tables = useMemo(() => Array.from(new Set(rows.map((r) => r.table_name))).sort(), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (tableFilter !== 'all' && r.table_name !== tableFilter) return false;
      if (!q) return true;
      return (
        r.table_name.toLowerCase().includes(q) ||
        r.record_id.toLowerCase().includes(q) ||
        JSON.stringify(r.new_values).toLowerCase().includes(q) ||
        JSON.stringify(r.old_values).toLowerCase().includes(q)
      );
    });
  }, [rows, tableFilter, search]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
          <History className="w-6 h-6 text-gold-600" />
          Edit &amp; Audit History
        </h1>
        <p className="text-sm text-slate-600">
          Owner-only immutable audit log captured automatically by database triggers.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by table, record ID, or changed values..."
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
          />
        </div>
        <select
          value={tableFilter}
          onChange={(e) => setTableFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
        >
          <option value="all">All Tables</option>
          {tables.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-3">
        {loading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
            Loading audit logs...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
            No audit history entries found.
          </div>
        ) : (
          filtered.map((row) => (
            <div key={row.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-navy-900 text-gold-400 font-bold">
                    {row.table_name}
                  </span>
                  <span className="font-mono text-slate-500">{row.record_id}</span>
                </div>
                <span className="text-slate-500">
                  {new Date(row.changed_at).toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="bg-red-50/70 border border-red-200 rounded p-2 overflow-x-auto max-h-36">
                  <div className="font-sans font-bold text-red-800 mb-1">Old Values</div>
                  <pre className="whitespace-pre-wrap break-all">{JSON.stringify(row.old_values, null, 2)}</pre>
                </div>
                <div className="bg-emerald-50/70 border border-emerald-200 rounded p-2 overflow-x-auto max-h-36">
                  <div className="font-sans font-bold text-emerald-800 mb-1">New Values</div>
                  <pre className="whitespace-pre-wrap break-all">{JSON.stringify(row.new_values, null, 2)}</pre>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

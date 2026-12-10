import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, Plus, Search, X } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PartyRow = Tables<'parties'>;
type LedgerRow = Tables<'party_ledger_entries'>;

export const LedgersPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const [searchParams] = useSearchParams();
  const printRef = useRef<HTMLDivElement>(null);

  const [ledgerMode, setLedgerMode] = useState<'customer' | 'supplier'>(() =>
    searchParams.get('type') === 'supplier' ? 'supplier' : 'customer'
  );
  const [parties, setParties] = useState<PartyRow[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState<string>(() => searchParams.get('party') || '');
  const [entries, setEntries] = useState<LedgerRow[]>([]);
  const [txInvoiceMap, setTxInvoiceMap] = useState<Record<string, string>>({});
  const [payRefMap, setPayRefMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);

  // Manual adjustment modal
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjDirection, setAdjDirection] = useState<'debit' | 'credit'>('credit');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjDate, setAdjDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [adjDesc, setAdjDesc] = useState('');
  const [savingAdj, setSavingAdj] = useState(false);

  const loadParties = async () => {
    if (!shop || !isOwner) return;
    const { data } = await supabase
      .from('parties')
      .select('*')
      .eq('shop_id', shop.id)
      .order('name', { ascending: true });
    setParties(data ?? []);
  };

  useEffect(() => {
    void loadParties();
  }, [shop?.id, isOwner]);

  const modeParties = useMemo(() => {
    const allowed = ledgerMode === 'customer' ? ['customer', 'both'] : ['supplier', 'both'];
    return parties.filter((p) => allowed.includes(p.party_type));
  }, [parties, ledgerMode]);

  useEffect(() => {
    if (modeParties.length > 0 && !modeParties.some((p) => p.id === selectedPartyId)) {
      setSelectedPartyId(modeParties[0].id);
    }
  }, [modeParties, selectedPartyId]);

  const loadLedger = async () => {
    if (!shop || !selectedPartyId || !isOwner) {
      setEntries([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const [ledgerRes, txRes, payRes] = await Promise.all([
      supabase
        .from('party_ledger_entries')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('party_id', selectedPartyId)
        .order('entry_date', { ascending: true })
        .order('entry_time', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('business_transactions')
        .select('id, invoice_number')
        .eq('shop_id', shop.id)
        .eq('party_id', selectedPartyId),
      supabase
        .from('payments')
        .select('id, reference_number, payment_method')
        .eq('shop_id', shop.id)
        .eq('party_id', selectedPartyId),
    ]);

    setEntries(ledgerRes.data ?? []);
    const tMap: Record<string, string> = {};
    for (const t of txRes.data ?? []) tMap[t.id] = t.invoice_number;
    setTxInvoiceMap(tMap);

    const pMap: Record<string, string> = {};
    for (const p of payRes.data ?? []) pMap[p.id] = p.reference_number || p.payment_method;
    setPayRefMap(pMap);

    setLoading(false);
  };

  useEffect(() => {
    void loadLedger();
  }, [shop?.id, selectedPartyId, isOwner]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) ?? null,
    [parties, selectedPartyId]
  );

  // Compute running balance chronologically over ALL party entries, then apply display filters
  const computedRows = useMemo(() => {
    let running = 0;
    const withBalance = entries.map((e) => {
      running += Number(e.debit || 0) - Number(e.credit || 0);
      const ref =
        (e.transaction_id ? txInvoiceMap[e.transaction_id] : null) ||
        (e.payment_id ? payRefMap[e.payment_id] : null) ||
        '—';
      return {
        ...e,
        reference: ref,
        runningBalance: running,
      };
    });

    const q = search.trim().toLowerCase();
    return withBalance.filter((r) => {
      if (fromDate && r.entry_date < fromDate) return false;
      if (toDate && r.entry_date > toDate) return false;
      if (!q) return true;
      return (
        r.entry_type.toLowerCase().includes(q) ||
        r.reference.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [entries, txInvoiceMap, payRefMap, search, fromDate, toDate]);

  const totalDebit = useMemo(
    () => computedRows.reduce((s, r) => s + Number(r.debit || 0), 0),
    [computedRows]
  );
  const totalCredit = useMemo(
    () => computedRows.reduce((s, r) => s + Number(r.credit || 0), 0),
    [computedRows]
  );
  const closingBalance = useMemo(() => {
    if (entries.length === 0) return 0;
    return entries.reduce((s, e) => s + Number(e.debit || 0) - Number(e.credit || 0), 0);
  }, [entries]);

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !selectedPartyId) return;
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;

    setSavingAdj(true);
    const { error } = await supabase.from('party_ledger_entries').insert({
      shop_id: shop.id,
      party_id: selectedPartyId,
      entry_type: 'adjustment',
      debit: adjDirection === 'debit' ? amt : 0,
      credit: adjDirection === 'credit' ? amt : 0,
      entry_date: adjDate,
      description: adjDesc.trim() || 'Manual ledger adjustment',
    });
    setSavingAdj(false);
    if (!error) {
      setAdjOpen(false);
      setAdjAmount('');
      setAdjDesc('');
      await loadLedger();
    }
  };

  const whatsAppStatement = useMemo(() => {
    if (!selectedParty) return '';
    return [
      `*${shop?.name || 'S A & Sons Lubricants'}*`,
      `${ledgerMode === 'customer' ? 'Customer' : 'Supplier'} Statement: *${selectedParty.name}*`,
      `Total Debit: ${formatCurrency(totalDebit)}`,
      `Total Credit: ${formatCurrency(totalCredit)}`,
      `Closing Balance: *${formatCurrency(Math.abs(closingBalance))}* (${
        closingBalance > 0 ? 'Receivable Dr' : closingBalance < 0 ? 'Payable Cr' : 'Settled'
      })`,
    ].join('\n');
  }, [selectedParty, shop?.name, ledgerMode, totalDebit, totalCredit, closingBalance]);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-gold-600" />
            Customer &amp; Supplier Ledgers
          </h1>
          <p className="text-sm text-slate-600">
            Independent statements computed directly from posted invoices, payments, opening balances, and adjustments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedParty && (
            <>
              <DocumentActionsBar
                targetRef={printRef}
                fileName={`Ledger-${selectedParty.name.replace(/\s+/g, '-')}`}
                whatsAppMessage={whatsAppStatement}
                recipientName={selectedParty.name}
                recipientPhone={selectedParty.whatsapp_number || selectedParty.phone}
              />
              <button
                type="button"
                onClick={() => setAdjOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gold-500 text-navy-950 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Adjustment
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Switch + Party Picker + Filters */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setLedgerMode('customer')}
            className={`px-4 py-2 rounded-lg text-xs font-bold uppercase cursor-pointer ${
              ledgerMode === 'customer'
                ? 'bg-navy-900 text-gold-400'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Customer Statements
          </button>
          <button
            type="button"
            onClick={() => setLedgerMode('supplier')}
            className={`px-4 py-2 rounded-lg text-xs font-bold uppercase cursor-pointer ${
              ledgerMode === 'supplier'
                ? 'bg-navy-900 text-gold-400'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Supplier Statements
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={selectedPartyId}
            onChange={(e) => setSelectedPartyId(e.target.value)}
            className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
          >
            {modeParties.length === 0 && <option value="">No {ledgerMode}s found</option>}
            {modeParties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.phone ? `(${p.phone})` : ''}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ledger by reference, type, or description..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
      </div>

      {/* PRINTABLE LEDGER STATEMENT */}
      <div
        ref={printRef}
        className="printable-doc bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4"
      >
        <BusinessHeader
          shop={shop}
          logoUrl={logoUrl}
          documentTitle={`${ledgerMode.toUpperCase()} LEDGER STATEMENT`}
          documentMeta={selectedParty ? `Party: ${selectedParty.name}` : undefined}
        />

        {selectedParty && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-xs">
            <div>
              <div className="text-slate-500 uppercase font-semibold">Party Details</div>
              <div className="text-sm font-bold text-navy-900">{selectedParty.name}</div>
              {selectedParty.phone && <div>Tel: {selectedParty.phone}</div>}
              {selectedParty.address && <div>{selectedParty.address}</div>}
            </div>
            <div>
              <div className="text-slate-500 uppercase font-semibold">Period Totals</div>
              <div>Total Debit: <strong>{formatCurrency(totalDebit)}</strong></div>
              <div>Total Credit: <strong>{formatCurrency(totalCredit)}</strong></div>
            </div>
            <div className="sm:text-right">
              <div className="text-slate-500 uppercase font-semibold">Current Net Balance</div>
              <div
                className={`text-lg font-extrabold ${
                  closingBalance > 0
                    ? 'text-emerald-700'
                    : closingBalance < 0
                    ? 'text-red-700'
                    : 'text-slate-700'
                }`}
              >
                {formatCurrency(Math.abs(closingBalance))}{' '}
                <span className="text-xs font-semibold">
                  {closingBalance > 0 ? 'Dr' : closingBalance < 0 ? 'Cr' : ''}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-2.5 px-3 text-left">Date / Time</th>
                <th className="py-2.5 px-3 text-left">Type</th>
                <th className="py-2.5 px-3 text-left">Ref / Bill #</th>
                <th className="py-2.5 px-3 text-left">Description</th>
                <th className="py-2.5 px-3 text-right">Debit</th>
                <th className="py-2.5 px-3 text-right">Credit</th>
                <th className="py-2.5 px-3 text-right">Running Bal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Loading ledger...
                  </td>
                </tr>
              ) : computedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No ledger entries for this party.
                  </td>
                </tr>
              ) : (
                computedRows.map((row) => (
                  <tr key={row.id} className={row.reversal_of_id || row.reversed_by_id ? 'bg-amber-50/40' : ''}>
                    <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap">
                      {formatDateDisplay(row.entry_date)}{' '}
                      <span className="text-slate-400">{(row.entry_time || '').slice(0, 5)}</span>
                    </td>
                    <td className="py-2.5 px-3 capitalize text-xs font-semibold text-navy-900">
                      {row.entry_type.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 px-3 text-xs font-mono text-slate-700">{row.reference}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{row.description || '—'}</td>
                    <td className="py-2.5 px-3 text-right font-medium text-slate-800">
                      {Number(row.debit) > 0 ? formatCurrency(row.debit) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-emerald-700">
                      {Number(row.credit) > 0 ? formatCurrency(row.credit) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-navy-900 whitespace-nowrap">
                      {formatCurrency(Math.abs(row.runningBalance))}{' '}
                      <span className="text-[10px] text-slate-500">
                        {row.runningBalance > 0 ? 'Dr' : row.runningBalance < 0 ? 'Cr' : ''}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADJUSTMENT MODAL */}
      {adjOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-bold">Ledger Adjustment: {selectedParty?.name}</h3>
              <button
                type="button"
                onClick={() => setAdjOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAdjustment} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Direction</label>
                <select
                  value={adjDirection}
                  onChange={(e) => setAdjDirection(e.target.value as 'debit' | 'credit')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="credit">Credit (Reduces Receivable / Increases Payable)</option>
                  <option value="debit">Debit (Increases Receivable / Reduces Payable)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount *</label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="any"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={adjDate}
                  onChange={(e) => setAdjDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description *</label>
                <input
                  type="text"
                  required
                  value={adjDesc}
                  onChange={(e) => setAdjDesc(e.target.value)}
                  placeholder="e.g., Discount settled / rounding off"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdj}
                  className="px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingAdj ? 'Saving...' : 'Save Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

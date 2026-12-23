import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Paperclip, Plus, Trash2, Wallet, X } from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type CashEntry = Tables<'v_cash_book_entries'>;
type ExpenseRow = Tables<'expenses'>;
type ExpenseCategory = Tables<'expense_categories'>;

export const CashBookPage: React.FC = () => {
  const { shop, logoUrl, user, isOwner } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<'cashbook' | 'expenses'>('cashbook');
  const [cashEntries, setCashEntries] = useState<CashEntry[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expenseCats, setExpenseCats] = useState<ExpenseCategory[]>([]);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add Expense Modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expCatId, setExpCatId] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expTime, setExpTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [expMethod, setExpMethod] = useState<'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'>('cash');
  const [expRef, setExpRef] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [savingExp, setSavingExp] = useState(false);

  // New Expense Category
  const [newExpCatName, setNewExpCatName] = useState('');

  // Attachment Modal for an expense
  const [attExpense, setAttExpense] = useState<ExpenseRow | null>(null);

  // Cash Adjustment Modal
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjDir, setAdjDir] = useState<'in' | 'out'>('in');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjDate, setAdjDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [adjDesc, setAdjDesc] = useState('');

  const loadAll = async () => {
    if (!shop || !isOwner) return;
    setLoading(true);
    const [cashRes, expRes, catRes] = await Promise.all([
      supabase
        .from('v_cash_book_entries')
        .select('*')
        .eq('shop_id', shop.id)
        .order('entry_date', { ascending: true })
        .order('entry_time', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('expenses')
        .select('*')
        .eq('shop_id', shop.id)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('expense_categories')
        .select('*')
        .eq('shop_id', shop.id)
        .order('name', { ascending: true }),
    ]);

    setCashEntries(cashRes.data ?? []);
    setExpenses(expRes.data ?? []);
    setExpenseCats(catRes.data ?? []);
    if (!expCatId && catRes.data?.[0]) {
      setExpCatId(catRes.data[0].id);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id, isOwner]);

  const catMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of expenseCats) m.set(c.id, c.name);
    return m;
  }, [expenseCats]);

  const filteredCashEntries = useMemo(() => {
    let running = 0;
    const withBal = cashEntries.map((c) => {
      running += Number(c.cash_in || 0) - Number(c.cash_out || 0);
      return { ...c, runningBalance: running };
    });
    return withBal.filter((c) => {
      if (fromDate && (c.entry_date ?? '') < fromDate) return false;
      if (toDate && (c.entry_date ?? '') > toDate) return false;
      return true;
    });
  }, [cashEntries, fromDate, toDate]);

  const totalCashIn = useMemo(
    () => filteredCashEntries.reduce((s, r) => s + Number(r.cash_in || 0), 0),
    [filteredCashEntries]
  );
  const totalCashOut = useMemo(
    () => filteredCashEntries.reduce((s, r) => s + Number(r.cash_out || 0), 0),
    [filteredCashEntries]
  );

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (fromDate && e.expense_date < fromDate) return false;
      if (toDate && e.expense_date > toDate) return false;
      return true;
    });
  }, [expenses, fromDate, toDate]);

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !expCatId) return;
    const amt = Number(expAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;

    setSavingExp(true);
    const timeVal = expTime.length === 5 ? `${expTime}:00` : expTime;

    const { data: created, error } = await supabase
      .from('expenses')
      .insert({
        shop_id: shop.id,
        category_id: expCatId,
        amount: amt,
        expense_date: expDate,
        expense_time: timeVal,
        payment_method: expMethod,
        reference_number: expRef.trim() || null,
        description: expDesc.trim() || null,
        created_by: user?.id ?? null,
      })
      .select('*')
      .single();

    setSavingExp(false);
    if (error || !created) {
      setFeedback({ type: 'error', text: error?.message ?? 'Failed to add expense.' });
    } else {
      setExpModalOpen(false);
      setExpAmount('');
      setExpRef('');
      setExpDesc('');
      setFeedback({ type: 'success', text: 'Expense recorded in Cash Book.' });
      await loadAll();
    }
  };

  const handleDeleteExpense = async (exp: ExpenseRow) => {
    if (!window.confirm(`Delete expense of ${formatCurrency(exp.amount)}?`)) return;
    const { error } = await supabase.from('expenses').delete().eq('id', exp.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      await loadAll();
    }
  };

  const handleAddExpCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !newExpCatName.trim()) return;
    const { error } = await supabase.from('expense_categories').insert({
      shop_id: shop.id,
      name: newExpCatName.trim(),
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setNewExpCatName('');
      await loadAll();
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || amt <= 0 || !adjDesc.trim()) return;

    const { error } = await supabase.from('cash_book_adjustments').insert({
      shop_id: shop.id,
      entry_direction: adjDir,
      amount: amt,
      entry_date: adjDate,
      description: adjDesc.trim(),
      created_by: user?.id ?? null,
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setAdjOpen(false);
      setAdjAmount('');
      setAdjDesc('');
      await loadAll();
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Wallet className="w-6 h-6 text-gold-600" />
            Cash Book &amp; Expenses
          </h1>
          <p className="text-sm text-slate-600">
            Unified cash inflows, supplier payments, shop expenses, and receipt attachments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DocumentActionsBar
            targetRef={printRef}
            fileName={`SA-Sons-${tab === 'cashbook' ? 'Cash-Book' : 'Expenses'}`}
            whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'}*\nCash Book Summary\nTotal Cash In: ${formatCurrency(totalCashIn)}\nTotal Cash Out: ${formatCurrency(totalCashOut)}\nNet Cash: *${formatCurrency(totalCashIn - totalCashOut)}*`}
            recipientName="Owner / Partner"
          />
          <button
            type="button"
            onClick={() => setAdjOpen(true)}
            className="inline-flex items-center gap-1.5 bg-white border border-slate-300 text-navy-900 text-xs sm:text-sm font-semibold px-3 py-2 rounded-lg cursor-pointer"
          >
            Cash In/Out
          </button>
          <button
            type="button"
            onClick={() => setExpModalOpen(true)}
            className="inline-flex items-center gap-1.5 bg-navy-900 text-white text-xs sm:text-sm font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            Add Expense
          </button>
        </div>
      </div>

      {/* Tabs & Date Filters */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('cashbook')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
              tab === 'cashbook' ? 'bg-navy-900 text-gold-400' : 'bg-white border border-slate-300 text-slate-700'
            }`}
          >
            Cash Book
          </button>
          <button
            type="button"
            onClick={() => setTab('expenses')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
              tab === 'expenses' ? 'bg-navy-900 text-gold-400' : 'bg-white border border-slate-300 text-slate-700'
            }`}
          >
            Expenses ({expenses.length})
          </button>
        </div>

        <div className="flex gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`no-print rounded-xl px-4 py-3 text-sm border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Printable Document */}
      <div
        ref={printRef}
        className="printable-doc bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4"
      >
        <BusinessHeader
          shop={shop}
          logoUrl={logoUrl}
          documentTitle={tab === 'cashbook' ? 'CASH BOOK' : 'EXPENSE REGISTER'}
          documentMeta={
            fromDate || toDate
              ? `${fromDate || 'Start'} to ${toDate || 'Present'}`
              : `As of ${new Date().toLocaleDateString('en-GB')}`
          }
        />

        {tab === 'cashbook' ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm bg-slate-50 p-3.5 rounded-lg border border-slate-200">
              <div>
                <span className="text-xs text-slate-500 block">Total Cash In</span>
                <strong className="text-emerald-700 text-base">{formatCurrency(totalCashIn)}</strong>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Total Cash Out</span>
                <strong className="text-red-700 text-base">{formatCurrency(totalCashOut)}</strong>
              </div>
              <div className="sm:text-right">
                <span className="text-xs text-slate-500 block">Net Cash Position</span>
                <strong className="text-navy-900 text-base">
                  {formatCurrency(totalCashIn - totalCashOut)}
                </strong>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Date / Time</th>
                    <th className="py-2.5 px-3 text-left">Source</th>
                    <th className="py-2.5 px-3 text-left">Description</th>
                    <th className="py-2.5 px-3 text-right">Cash In</th>
                    <th className="py-2.5 px-3 text-right">Cash Out</th>
                    <th className="py-2.5 px-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Loading cash book...
                      </td>
                    </tr>
                  ) : filteredCashEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No cash book entries yet.
                      </td>
                    </tr>
                  ) : (
                    filteredCashEntries.map((row, idx) => (
                      <tr key={`${row.source_id}-${idx}`}>
                        <td className="py-2 px-3 text-xs text-slate-600 whitespace-nowrap">
                          {formatDateDisplay(row.entry_date)} {(row.entry_time || '').slice(0, 5)}
                        </td>
                        <td className="py-2 px-3 text-xs font-semibold capitalize text-navy-900">
                          {(row.source_type || '').replace('_', ' ')}
                        </td>
                        <td className="py-2 px-3 text-xs text-slate-700">
                          {row.description || '—'}
                          {row.reference_number ? ` (${row.reference_number})` : ''}
                        </td>
                        <td className="py-2 px-3 text-right text-emerald-700 font-semibold">
                          {Number(row.cash_in) > 0 ? formatCurrency(row.cash_in) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-red-700 font-semibold">
                          {Number(row.cash_out) > 0 ? formatCurrency(row.cash_out) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-navy-900">
                          {formatCurrency(row.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleAddExpCategory} className="no-print flex gap-2">
              <input
                type="text"
                value={newExpCatName}
                onChange={(e) => setNewExpCatName(e.target.value)}
                placeholder="Add new expense category..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
              >
                Add Category
              </button>
            </form>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Date</th>
                    <th className="py-2.5 px-3 text-left">Category</th>
                    <th className="py-2.5 px-3 text-left">Description</th>
                    <th className="py-2.5 px-3 text-left">Method</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="no-print py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No expenses recorded.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => (
                      <tr key={exp.id}>
                        <td className="py-2.5 px-3 text-xs text-slate-700">
                          {formatDateDisplay(exp.expense_date)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-navy-900">
                          {catMap.get(exp.category_id) || 'Expense'}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {exp.description || '—'}
                          {exp.reference_number ? ` (Ref: ${exp.reference_number})` : ''}
                        </td>
                        <td className="py-2.5 px-3 text-xs capitalize text-slate-600">
                          {exp.payment_method.replace('_', ' ')}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-red-700">
                          {formatCurrency(exp.amount)}
                        </td>
                        <td className="no-print py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setAttExpense(exp)}
                            className="text-navy-800 hover:text-navy-950 cursor-pointer"
                            title="Receipt attachments"
                          >
                            <Paperclip className="w-4 h-4 inline" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteExpense(exp)}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                            title="Delete expense"
                          >
                            <Trash2 className="w-4 h-4 inline" />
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
      </div>

      {/* ADD EXPENSE MODAL */}
      {expModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-visible my-auto">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between rounded-t-2xl">
              <h3 className="font-bold">Record Shop Expense</h3>
              <button
                type="button"
                onClick={() => setExpModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveExpense} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
                <SearchableSelect
                  required
                  value={expCatId}
                  onChange={setExpCatId}
                  placeholder="Select Category..."
                  emptyText="No expense categories found."
                  options={expenseCats.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Amount *</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as typeof expMethod)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="jazzcash">JazzCash</option>
                    <option value="easypaisa">Easypaisa</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Time</label>
                  <input
                    type="time"
                    required
                    value={expTime}
                    onChange={(e) => setExpTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reference #</label>
                <input
                  type="text"
                  value={expRef}
                  onChange={(e) => setExpRef(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Expense details"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExpModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExp}
                  className="px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingExp ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CASH ADJUSTMENT MODAL */}
      {adjOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-bold">Cash Book Entry (Opening / Owner Cash)</h3>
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
                  value={adjDir}
                  onChange={(e) => setAdjDir(e.target.value as 'in' | 'out')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="in">Cash In (Opening Cash / Capital Deposit)</option>
                  <option value="out">Cash Out (Owner Drawing / Bank Deposit)</option>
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
                  placeholder="e.g., Opening cash in drawer"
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
                  className="px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EXPENSE ATTACHMENT MODAL */}
      {attExpense && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">
                Expense Attachments ({formatCurrency(attExpense.amount)})
              </h3>
              <button
                type="button"
                onClick={() => setAttExpense(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5">
              <AttachmentManager
                recordType="expense"
                recordId={attExpense.id}
                attachmentType="expense_receipt"
                folder="expenses"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

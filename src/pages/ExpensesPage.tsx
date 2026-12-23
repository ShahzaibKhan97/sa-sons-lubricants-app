import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Paperclip, Plus, Trash2, Wallet, X } from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { PendingFilePicker, uploadPendingAttachmentsDetailed } from '../components/PendingFilePicker';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type ExpenseRow = Tables<'expenses'>;
type CategoryRow = Tables<'expense_categories'>;

export const ExpensesPage: React.FC = () => {
  const { shop, logoUrl, user } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [dateFilter, setDateFilter] = useState<'today' | 'month' | 'all'>('month');
  const [modalOpen, setModalOpen] = useState(false);
  const [receiptExpense, setReceiptExpense] = useState<ExpenseRow | null>(null);

  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [expRes, catRes] = await Promise.all([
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
    setExpenses(expRes.data ?? []);
    let cats = catRes.data ?? [];
    if (catRes.error) {
      setFeedback({ type: 'error', text: `Could not load expense categories: ${catRes.error.message}` });
    } else if (cats.length === 0) {
      const defaults = ['Food', 'Tea', 'Petrol', 'Transportation', 'Shop Expenses', 'Other'];
      const { error: seedErr } = await supabase
        .from('expense_categories')
        .insert(defaults.map((name) => ({ shop_id: shop.id, name })));
      if (!seedErr) {
        const { data: seeded } = await supabase
          .from('expense_categories')
          .select('*')
          .eq('shop_id', shop.id)
          .order('name', { ascending: true });
        cats = seeded ?? cats;
      } else {
        setFeedback({ type: 'error', text: `No expense categories found: ${seedErr.message}` });
      }
    }
    setCategories(cats);
    if (!categoryId && cats.length > 0) {
      setCategoryId(cats[0].id);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id]);

  const catMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of categories) m.set(c.id, c.name);
    return m;
  }, [categories]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (dateFilter === 'today') return e.expense_date === today;
      if (dateFilter === 'month') return e.expense_date >= monthStart && e.expense_date <= today;
      return true;
    });
  }, [expenses, dateFilter, today, monthStart]);

  const todayTotal = useMemo(
    () =>
      expenses
        .filter((e) => e.expense_date === today)
        .reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [expenses, today]
  );

  const monthTotal = useMemo(
    () =>
      expenses
        .filter((e) => e.expense_date >= monthStart && e.expense_date <= today)
        .reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [expenses, today, monthStart]
  );

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    const amt = Number(amount || 0);
    if (!categoryId || !Number.isFinite(amt) || amt <= 0) {
      setFeedback({ type: 'error', text: 'Select a category and enter an amount > 0.' });
      return;
    }

    setSaving(true);
    const { data: createdExp, error } = await supabase
      .from('expenses')
      .insert({
        shop_id: shop.id,
        category_id: categoryId,
        amount: amt,
        description: description.trim() || null,
        expense_date: expenseDate,
        payment_method: 'cash',
      })
      .select()
      .single();
    setSaving(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    let uploadWarning: string | null = null;
    const hadFiles = pendingFiles.length > 0;
    if (createdExp && hadFiles) {
      const upRes = await uploadPendingAttachmentsDetailed({
        shopId: shop.id,
        userId: user?.id ?? null,
        files: pendingFiles,
        recordType: 'expense',
        recordId: createdExp.id,
        attachmentType: 'expense_receipt',
        folder: 'expenses',
      });
      if (upRes.failed.length > 0) {
        uploadWarning = `Expense saved, but ${upRes.failed.length} receipt(s) failed (${upRes.failed.map((f) => `${f.fileName}: ${f.error}`).join('; ')}). Retry inside the receipt popup below.`;
        setPendingFiles(upRes.failedFiles);
      } else {
        setPendingFiles([]);
      }
    }

    setAmount('');
    setDescription('');
    setModalOpen(false);
    if (uploadWarning) {
      setFeedback({ type: 'error', text: uploadWarning });
    } else {
      setFeedback({
        type: 'success',
        text: `Expense added and deducted from net profit.${hadFiles ? ' Receipt uploaded permanently.' : ''}`,
      });
    }
    await loadAll();
    if (createdExp && (uploadWarning || !hadFiles)) {
      setReceiptExpense(createdExp);
    }
  };

  const handleDelete = async (exp: ExpenseRow) => {
    if (!window.confirm(`Delete expense of ${formatCurrency(exp.amount)}?`)) return;
    const { error } = await supabase.from('expenses').delete().eq('id', exp.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }
    await loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Daily Expenses</h1>
          <p className="text-sm text-slate-600">
            Record Food, Tea, Petrol, Transport, and Shop expenses (auto-deducted from Net Profit).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DocumentActionsBar
            targetRef={printRef}
            fileName={`Expenses-${dateFilter}-${today}`}
            recipientName="Expense Report"
            whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Expenses (${dateFilter})*\nToday: ${formatCurrency(todayTotal)}\nThis Month: ${formatCurrency(monthTotal)}`}
          />
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            Add Expense
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">Today&apos;s Expenses</div>
          <div className="text-2xl font-bold text-red-700 mt-1">{formatCurrency(todayTotal)}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">
            This Month&apos;s Expenses
          </div>
          <div className="text-2xl font-bold text-navy-900 mt-1">{formatCurrency(monthTotal)}</div>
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

      {/* Filter */}
      <div className="flex gap-2">
        {(
          [
            { id: 'today', label: 'Today' },
            { id: 'month', label: 'This Month' },
            { id: 'all', label: 'All Time' },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setDateFilter(f.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              dateFilter === f.id
                ? 'bg-navy-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Table */}
      <div ref={printRef} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="print-only p-5 border-b border-slate-200">
          <BusinessHeader
            shop={shop}
            logoUrl={logoUrl}
            documentTitle="EXPENSES REPORT"
            documentMeta={`Filter: ${dateFilter.toUpperCase()} · ${formatDateDisplay(today)}`}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="no-print px-4 py-3 text-right">Receipt / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Loading expenses...
                  </td>
                </tr>
              ) : filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No expenses recorded for this period.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-600">
                      {formatDateDisplay(e.expense_date)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-navy-900">
                      {catMap.get(e.category_id) || 'Expense'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{e.description || '-'}</td>
                    <td className="px-4 py-3 text-right font-bold text-red-700">
                      {formatCurrency(e.amount)}
                    </td>
                    <td className="no-print px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setReceiptExpense(e)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-navy-900 text-xs font-semibold cursor-pointer"
                        title="Upload / View Receipt"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(e)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-visible my-auto">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between rounded-t-2xl">
              <div className="flex items-center gap-2 font-bold">
                <Wallet className="w-4 h-4 text-gold-400" />
                <span>Add Daily Expense</span>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveExpense(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Category *
                </label>
                <SearchableSelect
                  required
                  value={categoryId}
                  onChange={setCategoryId}
                  placeholder="Select Category..."
                  emptyText="No expense categories found."
                  options={categories.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Amount (Rs) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g., 150"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g., Tea for customer / Petrol"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <PendingFilePicker
                files={pendingFiles}
                onChange={setPendingFiles}
                label="Upload Expense Receipt / Photo / PDF (Optional)"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Expense Receipt Attachment Modal */}
      {receiptExpense && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">
                Expense Receipt — {catMap.get(receiptExpense.category_id) || 'Expense'} ({formatCurrency(receiptExpense.amount)})
              </div>
              <button
                type="button"
                onClick={() => setReceiptExpense(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="text-xs text-slate-600">
                Date: <strong>{formatDateDisplay(receiptExpense.expense_date)}</strong>
                {receiptExpense.description ? ` · ${receiptExpense.description}` : ''}
              </div>
              <AttachmentManager
                recordType="expense"
                recordId={receiptExpense.id}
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

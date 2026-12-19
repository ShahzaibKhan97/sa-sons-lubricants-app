import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Wallet, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type ExpenseRow = Tables<'expenses'>;
type CategoryRow = Tables<'expense_categories'>;

export const ExpensesPage: React.FC = () => {
  const { shop } = useAuth();
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [dateFilter, setDateFilter] = useState<'today' | 'month' | 'all'>('month');
  const [modalOpen, setModalOpen] = useState(false);

  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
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
    const cats = catRes.data ?? [];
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
    const { error } = await supabase.from('expenses').insert({
      shop_id: shop.id,
      category_id: categoryId,
      amount: amt,
      description: description.trim() || null,
      expense_date: expenseDate,
      payment_method: 'cash',
    });
    setSaving(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setAmount('');
    setDescription('');
    setModalOpen(false);
    setFeedback({ type: 'success', text: 'Expense added and deducted from net profit.' });
    await loadAll();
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
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4 text-gold-400" />
          Add Expense
        </button>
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
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Action</th>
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
                    <td className="px-4 py-3 text-right">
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex items-center justify-between">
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
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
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
    </div>
  );
};

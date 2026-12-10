import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Edit3, Phone, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PartyRow = Tables<'parties'>;

interface PartiesPageProps {
  mode: 'customer' | 'supplier';
}

export const PartiesPage: React.FC<PartiesPageProps> = ({ mode }) => {
  const { shop, isOwner } = useAuth();
  const [parties, setParties] = useState<PartyRow[]>([]);
  const [balanceMap, setBalanceMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PartyRow | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [address, setAddress] = useState('');
  const [partyType, setPartyType] = useState<'customer' | 'supplier' | 'both'>(mode);
  const [openingBalance, setOpeningBalance] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    if (!shop) return;
    setLoading(true);
    const allowedTypes = mode === 'customer' ? ['customer', 'both'] : ['supplier', 'both'];

    const { data } = await supabase
      .from('parties')
      .select('*')
      .eq('shop_id', shop.id)
      .in('party_type', allowedTypes)
      .order('name', { ascending: true });

    setParties(data ?? []);

    if (isOwner) {
      const { data: ledgerData } = await supabase
        .from('party_ledger_entries')
        .select('party_id, debit, credit')
        .eq('shop_id', shop.id);

      const nextBal: Record<string, number> = {};
      for (const row of ledgerData ?? []) {
        nextBal[row.party_id] = (nextBal[row.party_id] ?? 0) + Number(row.debit || 0) - Number(row.credit || 0);
      }
      setBalanceMap(nextBal);
    }

    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, [shop?.id, mode, isOwner]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return parties;
    return parties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.phone ?? '').toLowerCase().includes(q) ||
        (p.whatsapp_number ?? '').toLowerCase().includes(q) ||
        (p.address ?? '').toLowerCase().includes(q)
    );
  }, [parties, search]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setWhatsapp('');
    setAddress('');
    setPartyType(mode);
    setOpeningBalance('0');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (p: PartyRow) => {
    setEditing(p);
    setName(p.name);
    setPhone(p.phone ?? '');
    setWhatsapp(p.whatsapp_number ?? '');
    setAddress(p.address ?? '');
    setPartyType((p.party_type as 'customer' | 'supplier' | 'both') || mode);
    setOpeningBalance(String(p.opening_balance ?? 0));
    setNotes(p.notes ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !name.trim()) return;
    setSaving(true);
    setFeedback(null);

    const payload = {
      shop_id: shop.id,
      name: name.trim(),
      phone: phone.trim() || null,
      whatsapp_number: whatsapp.trim() || null,
      address: address.trim() || null,
      party_type: isOwner ? partyType : 'customer',
      opening_balance: isOwner ? Number(openingBalance || 0) : 0,
      notes: notes.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { error } = editing
      ? await supabase.from('parties').update(payload).eq('id', editing.id)
      : await supabase.from('parties').insert(payload);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setModalOpen(false);
      setFeedback({
        type: 'success',
        text: editing ? 'Party updated.' : `${mode === 'customer' ? 'Customer' : 'Supplier'} added.`,
      });
      await loadData();
    }
    setSaving(false);
  };

  const handleDelete = async (p: PartyRow) => {
    if (!isOwner) return;
    if (!window.confirm(`Delete "${p.name}"? Parties with transactions/ledger entries cannot be deleted.`)) return;
    const { error } = await supabase.from('parties').delete().eq('id', p.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      await loadData();
    }
  };

  const title = mode === 'customer' ? 'Customer Management' : 'Supplier Management';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-gold-600" />
            {title}
          </h1>
          <p className="text-sm text-slate-600">
            Manage {mode} records, phone &amp; WhatsApp contacts, opening balances, and ledger history.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4 text-gold-400" />
          Add {mode === 'customer' ? 'Customer' : 'Supplier'}
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${mode}s by name, phone, WhatsApp, or address...`}
          className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
        />
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-3 px-4 text-left">Name</th>
                <th className="py-3 px-3 text-left">Phone / WhatsApp</th>
                <th className="py-3 px-3 text-left">Address</th>
                {isOwner && <th className="py-3 px-3 text-right">Current Balance</th>}
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={isOwner ? 5 : 4} className="py-8 text-center text-slate-500">
                    Loading...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={isOwner ? 5 : 4} className="py-8 text-center text-slate-500">
                    No {mode}s found.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const bal = balanceMap[p.id] ?? 0;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-navy-900">{p.name}</div>
                        {p.party_type === 'both' && (
                          <span className="text-[10px] uppercase font-bold text-gold-600">
                            Customer &amp; Supplier
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 space-y-0.5">
                        {p.phone && (
                          <div className="flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {p.phone}
                          </div>
                        )}
                        {p.whatsapp_number && (
                          <div className="text-emerald-700 font-medium">
                            WA: {p.whatsapp_number}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">{p.address || '—'}</td>
                      {isOwner && (
                        <td className="py-3 px-3 text-right font-bold">
                          <span className={bal > 0 ? 'text-emerald-700' : bal < 0 ? 'text-red-700' : 'text-slate-600'}>
                            {formatCurrency(Math.abs(bal))}
                          </span>
                          <span className="block text-[10px] font-medium text-slate-500">
                            {bal > 0 ? 'Receivable (Dr)' : bal < 0 ? 'Payable (Cr)' : 'Settled'}
                          </span>
                        </td>
                      )}
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {isOwner && (
                          <>
                            <Link
                              to={`/ledgers?party=${p.id}&type=${mode}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:underline"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              Ledger
                            </Link>
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              className="text-gold-600 hover:text-navy-900 cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4 inline" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(p)}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4 inline" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h2 className="font-bold text-lg">
                {editing ? `Edit ${editing.name}` : `Add ${mode === 'customer' ? 'Customer' : 'Supplier'}`}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0300-0000000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Number</label>
                  <input
                    type="text"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="0300-0000000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              {isOwner && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Party Type</label>
                    <select
                      value={partyType}
                      onChange={(e) => setPartyType(e.target.value as typeof partyType)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="customer">Customer</option>
                      <option value="supplier">Supplier</option>
                      <option value="both">Both (Customer &amp; Supplier)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Opening Balance (+ Dr / - Cr)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={openingBalance}
                      onChange={(e) => setOpeningBalance(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

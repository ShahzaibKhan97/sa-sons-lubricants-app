import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, CreditCard, Eye, Plus, Search, X } from 'lucide-react';
import { AttachmentManager } from '../components/AttachmentManager';
import { BusinessHeader } from '../components/BusinessHeader';
import { DocumentActionsBar } from '../components/DocumentActionsBar';
import { SearchableSelect } from '../components/SearchableSelect';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type PaymentRow = Tables<'payments'>;
type PartyRow = Tables<'parties'>;
type TxRow = Tables<'business_transactions'>;

export const PaymentsPage: React.FC = () => {
  const { shop, logoUrl, isOwner } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [parties, setParties] = useState<PartyRow[]>([]);
  const [invoices, setInvoices] = useState<TxRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'received' | 'paid'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create modal
  const [modalOpen, setModalOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<'received' | 'paid'>('received');
  const [partyId, setPartyId] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'other'>('cash');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentTime, setPaymentTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [refNumber, setRefNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // View receipt modal
  const [viewPayment, setViewPayment] = useState<PaymentRow | null>(null);

  const loadAll = async () => {
    if (!shop || !isOwner) return;
    setLoading(true);
    const [payRes, partyRes, txRes] = await Promise.all([
      supabase
        .from('payments')
        .select('*')
        .eq('shop_id', shop.id)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('parties')
        .select('*')
        .eq('shop_id', shop.id)
        .order('name', { ascending: true }),
      supabase
        .from('business_transactions')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('status', 'posted')
        .not('party_id', 'is', null)
        .order('transaction_date', { ascending: false }),
    ]);

    setPayments(payRes.data ?? []);
    setParties(partyRes.data ?? []);
    setInvoices(txRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id, isOwner]);

  const partyMap = useMemo(() => {
    const m = new Map<string, PartyRow>();
    for (const p of parties) m.set(p.id, p);
    return m;
  }, [parties]);

  const txMap = useMemo(() => {
    const m = new Map<string, TxRow>();
    for (const t of invoices) m.set(t.id, t);
    return m;
  }, [invoices]);

  const eligibleParties = useMemo(() => {
    const allowed = paymentType === 'received' ? ['customer', 'both'] : ['supplier', 'both'];
    return parties.filter((p) => allowed.includes(p.party_type));
  }, [parties, paymentType]);

  const partyOpenInvoices = useMemo(() => {
    const targetTxType = paymentType === 'received' ? 'sale' : 'purchase';
    return invoices.filter(
      (inv) =>
        inv.party_id === partyId &&
        inv.transaction_type === targetTxType &&
        Number(inv.total_amount) > Number(inv.paid_amount)
    );
  }, [invoices, partyId, paymentType]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (typeFilter !== 'all' && p.payment_type !== typeFilter) return false;
      if (!q) return true;
      const partyName = partyMap.get(p.party_id)?.name ?? '';
      const invNum = p.transaction_id ? txMap.get(p.transaction_id)?.invoice_number ?? '' : '';
      return (
        partyName.toLowerCase().includes(q) ||
        invNum.toLowerCase().includes(q) ||
        (p.reference_number ?? '').toLowerCase().includes(q) ||
        (p.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [payments, typeFilter, search, partyMap, txMap]);

  const openNewPayment = (type: 'received' | 'paid') => {
    setPaymentType(type);
    const list = parties.filter((p) =>
      (type === 'received' ? ['customer', 'both'] : ['supplier', 'both']).includes(p.party_type)
    );
    setPartyId(list[0]?.id ?? '');
    setTransactionId('');
    setPaymentMethod('cash');
    setAmount('');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setPaymentTime(new Date().toTimeString().slice(0, 5));
    setRefNumber('');
    setNotes('');
    setFeedback(null);
    setModalOpen(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !partyId) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFeedback({ type: 'error', text: 'Enter a valid amount greater than 0.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    const timeVal = paymentTime.length === 5 ? `${paymentTime}:00` : paymentTime;

    const { data: created, error } = await supabase
      .from('payments')
      .insert({
        shop_id: shop.id,
        party_id: partyId,
        transaction_id: transactionId || null,
        payment_type: paymentType,
        payment_method: paymentMethod,
        amount: amt,
        payment_date: paymentDate,
        payment_time: timeVal,
        reference_number: refNumber.trim() || null,
        notes: notes.trim() || null,
      })
      .select('*')
      .single();

    setSaving(false);
    if (error || !created) {
      setFeedback({ type: 'error', text: error?.message ?? 'Failed to record payment.' });
      return;
    }

    setModalOpen(false);
    setFeedback({
      type: 'success',
      text: `${paymentType === 'received' ? 'Receipt' : 'Payment'} of ${formatCurrency(amt)} recorded and ledger updated.`,
    });
    await loadAll();
    setViewPayment(created);
  };

  const handleVoidPayment = async (p: PaymentRow) => {
    const reason = window.prompt('Enter reason to void this payment (ledger and invoice paid amount will reverse):');
    if (!reason || !reason.trim()) return;

    const { error } = await supabase
      .from('payments')
      .update({
        status: 'void',
        void_reason: reason.trim(),
      })
      .eq('id', p.id);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({ type: 'success', text: 'Payment voided and reversed in party ledger.' });
      await loadAll();
    }
  };

  const viewParty = viewPayment ? partyMap.get(viewPayment.party_id) : null;
  const viewLinkedTx = viewPayment?.transaction_id ? txMap.get(viewPayment.transaction_id) : null;

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-gold-600" />
            Payments &amp; Receipts
          </h1>
          <p className="text-sm text-slate-600">
            Receive customer payments, pay suppliers, handle partial settlements, and print receipts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openNewPayment('received')}
            className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            Receive Payment
          </button>
          <button
            type="button"
            onClick={() => openNewPayment('paid')}
            className="inline-flex items-center gap-1.5 bg-gold-500 hover:bg-gold-600 text-navy-950 text-sm font-semibold px-4 py-2 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Pay Supplier
          </button>
        </div>
      </div>

      <div className="no-print flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by party name, bill #, reference #, or notes..."
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
        >
          <option value="all">All Types</option>
          <option value="received">Customer Receipts</option>
          <option value="paid">Supplier Payments</option>
        </select>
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

      <div className="no-print bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="py-3 px-4 text-left">Date / Time</th>
                <th className="py-3 px-3 text-left">Type</th>
                <th className="py-3 px-3 text-left">Party</th>
                <th className="py-3 px-3 text-left">Method / Ref</th>
                <th className="py-3 px-3 text-left">Bill</th>
                <th className="py-3 px-3 text-right">Amount</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Loading payments...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No payment records found.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const party = partyMap.get(p.party_id);
                  const tx = p.transaction_id ? txMap.get(p.transaction_id) : null;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {formatDateDisplay(p.payment_date)} {(p.payment_time || '').slice(0, 5)}
                      </td>
                      <td className="py-3 px-3 text-xs font-bold uppercase">
                        <span className={p.payment_type === 'received' ? 'text-emerald-700' : 'text-red-700'}>
                          {p.payment_type === 'received' ? 'Receipt' : 'Payment'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-medium text-navy-900">{party?.name ?? '—'}</td>
                      <td className="py-3 px-3 text-xs text-slate-600 capitalize">
                        {p.payment_method.replace('_', ' ')}
                        {p.reference_number ? ` · ${p.reference_number}` : ''}
                      </td>
                      <td className="py-3 px-3 text-xs font-mono text-slate-600">
                        {tx?.invoice_number ?? 'On Account'}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-navy-900">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                            p.status === 'active'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setViewPayment(p)}
                          className="text-navy-800 hover:text-navy-950 cursor-pointer"
                          title="View / Print Receipt & Attachments"
                        >
                          <Eye className="w-4 h-4 inline" />
                        </button>
                        {p.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void handleVoidPayment(p)}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                            title="Void payment"
                          >
                            <Ban className="w-4 h-4 inline" />
                          </button>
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

      {/* NEW PAYMENT MODAL */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h2 className="font-bold text-lg">
                {paymentType === 'received' ? 'Receive Customer Payment' : 'Make Supplier Payment'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {paymentType === 'received' ? 'Customer *' : 'Supplier *'}
                </label>
                <SearchableSelect
                  required
                  value={partyId}
                  onChange={(val) => {
                    setPartyId(val);
                    setTransactionId('');
                  }}
                  options={eligibleParties.map((p) => ({
                    value: p.id,
                    label: p.name,
                    subLabel: p.phone || undefined,
                  }))}
                  placeholder={paymentType === 'received' ? 'Search customer...' : 'Search supplier...'}
                  emptyText="No eligible parties found"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Link to Outstanding Bill (Optional — leave blank for on-account)
                </label>
                <select
                  value={transactionId}
                  onChange={(e) => {
                    const tid = e.target.value;
                    setTransactionId(tid);
                    const inv = invoices.find((i) => i.id === tid);
                    if (inv) {
                      const due = Math.max(0, Number(inv.total_amount) - Number(inv.paid_amount));
                      setAmount(String(due));
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">On Account / General Payment</option>
                  {partyOpenInvoices.map((inv) => {
                    const due = Math.max(0, Number(inv.total_amount) - Number(inv.paid_amount));
                    return (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoice_number} ({formatDateDisplay(inv.transaction_date)}) — Due: {formatCurrency(due)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Amount *</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Method *</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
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
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Time</label>
                  <input
                    type="time"
                    required
                    value={paymentTime}
                    onChange={(e) => setPaymentTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reference Number (Cheque / Bank / TID)
                </label>
                <input
                  type="text"
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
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
                  {saving ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW RECEIPT MODAL */}
      {viewPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="no-print px-5 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm">
                {viewPayment.payment_type === 'received' ? 'Payment Receipt' : 'Payment Voucher'}
              </div>
              <div className="flex items-center gap-2">
                <DocumentActionsBar
                  targetRef={printRef}
                  fileName={`Receipt-${viewPayment.payment_date}-${viewPayment.id.slice(0, 6)}`}
                  whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'}*\n${
                    viewPayment.payment_type === 'received' ? 'Payment Receipt' : 'Payment Voucher'
                  }\nParty: ${viewParty?.name || 'Party'}\nDate: ${formatDateDisplay(viewPayment.payment_date)}\nAmount: *${formatCurrency(viewPayment.amount)}*\nMethod: ${viewPayment.payment_method.replace('_', ' ')}`}
                  recipientName={viewParty?.name}
                  recipientPhone={viewParty?.whatsapp_number || viewParty?.phone}
                />
                <button
                  type="button"
                  onClick={() => setViewPayment(null)}
                  className="text-slate-300 hover:text-white ml-2 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
              <div ref={printRef} className="printable-doc p-5 border border-slate-200 rounded-xl space-y-4">
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle={
                    viewPayment.payment_type === 'received' ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER'
                  }
                  documentMeta={`Date: ${formatDateDisplay(viewPayment.payment_date)} ${(viewPayment.payment_time || '').slice(0, 5)}`}
                />

                <div className="grid grid-cols-2 gap-4 text-sm bg-slate-50 p-4 rounded-lg border border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500 uppercase font-semibold">Party</div>
                    <div className="font-bold text-navy-900 text-base">{viewParty?.name ?? '—'}</div>
                    {viewParty?.phone && <div className="text-xs text-slate-600">{viewParty.phone}</div>}
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500 uppercase font-semibold">Amount</div>
                    <div className="text-xl font-extrabold text-navy-900">
                      {formatCurrency(viewPayment.amount)}
                    </div>
                    <div className="text-xs uppercase font-bold text-slate-600">
                      {viewPayment.status}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs border-t border-slate-200 pt-3">
                  <div>
                    <span className="text-slate-500">Method: </span>
                    <strong className="capitalize">{viewPayment.payment_method.replace('_', ' ')}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Reference: </span>
                    <strong>{viewPayment.reference_number || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Linked Bill: </span>
                    <strong>{viewLinkedTx?.invoice_number || 'On Account'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Notes: </span>
                    <strong>{viewPayment.notes || '—'}</strong>
                  </div>
                </div>

                {viewPayment.status === 'void' && viewPayment.void_reason && (
                  <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-2.5 rounded">
                    <strong>Voided:</strong> {viewPayment.void_reason}
                  </div>
                )}
              </div>

              <AttachmentManager
                recordType="payment"
                recordId={viewPayment.id}
                attachmentType="payment_receipt"
                folder="payments"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

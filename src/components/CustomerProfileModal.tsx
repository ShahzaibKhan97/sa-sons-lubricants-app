import React, { useMemo, useRef, useState } from 'react';
import { Calendar, Eye, FileText, Phone, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateDisplay, formatNumber } from '../lib/format';
import { getCustomerBillBalanceBreakdown } from '../lib/ledgerUtils';
import type { Tables } from '../types/database';
import { BusinessHeader } from './BusinessHeader';
import { DocumentActionsBar } from './DocumentActionsBar';

type PartyRow = Tables<'parties'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type PaymentRow = Tables<'payments'>;
type LedgerRow = Tables<'party_ledger_entries'>;
type ProductRow = Tables<'products'>;
type UnitRow = Tables<'units'>;

interface CustomerProfileModalProps {
  customer: PartyRow;
  sales: TxRow[];
  saleItems: TxItemRow[];
  payments: PaymentRow[];
  ledgerEntries: LedgerRow[];
  products: ProductRow[];
  units: UnitRow[];
  onClose: () => void;
  onReceivePayment: (customer: PartyRow, balance: number) => void;
}

type DatePreset = 'all' | 'today' | 'yesterday' | '7days' | 'month' | '6months' | 'custom';

function offsetDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function offsetMonths(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  customer,
  sales,
  saleItems,
  payments,
  ledgerEntries,
  products,
  units,
  onClose,
  onReceivePayment,
}) => {
  const { shop, logoUrl } = useAuth();
  const statementRef = useRef<HTMLDivElement>(null);
  const billPrintRef = useRef<HTMLDivElement>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [preset, setPreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState('2020-01-01');
  const [toDate, setToDate] = useState(today);
  const [statementOpen, setStatementOpen] = useState(false);
  const [viewBill, setViewBill] = useState<TxRow | null>(null);

  const productMap = useMemo(() => {
    const m = new Map<string, ProductRow>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const unitMap = useMemo(() => {
    const m = new Map<string, UnitRow>();
    for (const u of units) m.set(u.id, u);
    return m;
  }, [units]);

  const itemsByTx = useMemo(() => {
    const m = new Map<string, TxItemRow[]>();
    for (const it of saleItems) {
      const list = m.get(it.transaction_id) ?? [];
      list.push(it);
      m.set(it.transaction_id, list);
    }
    return m;
  }, [saleItems]);

  const applyPreset = (p: DatePreset) => {
    setPreset(p);
    if (p === 'all') {
      setFromDate('2020-01-01');
      setToDate(today);
    } else if (p === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (p === 'yesterday') {
      const y = offsetDate(-1);
      setFromDate(y);
      setToDate(y);
    } else if (p === '7days') {
      setFromDate(offsetDate(-6));
      setToDate(today);
    } else if (p === 'month') {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    } else if (p === '6months') {
      setFromDate(offsetMonths(-6));
      setToDate(today);
    }
  };

  // Isolate ONLY this customer's records
  const customerSales = useMemo(
    () =>
      sales
        .filter((s) => s.party_id === customer.id && s.status === 'posted')
        .sort((a, b) => {
          const d = b.transaction_date.localeCompare(a.transaction_date);
          return d !== 0 ? d : b.created_at.localeCompare(a.created_at);
        }),
    [sales, customer.id]
  );

  const customerPayments = useMemo(
    () =>
      payments
        .filter((p) => p.party_id === customer.id && p.status === 'active')
        .sort((a, b) => {
          const d = b.payment_date.localeCompare(a.payment_date);
          return d !== 0 ? d : b.created_at.localeCompare(a.created_at);
        }),
    [payments, customer.id]
  );

  const customerLedger = useMemo(
    () => ledgerEntries.filter((l) => l.party_id === customer.id),
    [ledgerEntries, customer.id]
  );

  const lastPurchaseDate = customerSales[0]?.transaction_date ?? null;
  const lastPaymentDate = customerPayments[0]?.payment_date ?? null;

  // All-time summary
  const allTimeCreditGiven = customerSales
    .filter((s) => s.bill_type !== 'cash')
    .reduce((sum, s) => sum + Number(s.total_amount || 0), 0);

  const allTimePaymentsReceived =
    customerSales.reduce((sum, s) => sum + Number(s.paid_amount || 0), 0) +
    customerPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const currentOutstanding = Math.max(
    0,
    customerLedger.reduce((sum, l) => sum + Number(l.debit || 0) - Number(l.credit || 0), 0)
  );

  // Previous Outstanding Balance before selected date range
  const openingInRange = useMemo(() => {
    if (preset === 'all') {
      return Number(customer.opening_balance || 0);
    }
    return customerLedger
      .filter((l) => l.entry_type === 'opening_balance' || l.entry_date < fromDate)
      .reduce((sum, l) => sum + Number(l.debit || 0) - Number(l.credit || 0), 0);
  }, [customerLedger, preset, fromDate, customer.opening_balance]);

  const filteredSales = useMemo(
    () =>
      preset === 'all'
        ? customerSales
        : customerSales.filter((s) => s.transaction_date >= fromDate && s.transaction_date <= toDate),
    [customerSales, preset, fromDate, toDate]
  );

  const filteredPayments = useMemo(
    () =>
      preset === 'all'
        ? customerPayments
        : customerPayments.filter((p) => p.payment_date >= fromDate && p.payment_date <= toDate),
    [customerPayments, preset, fromDate, toDate]
  );

  // Unified chronological timeline (bills + payments)
  const timeline = useMemo(() => {
    type Entry =
      | {
          kind: 'bill';
          id: string;
          date: string;
          time: string;
          createdAt: string;
          bill: TxRow;
        }
      | {
          kind: 'payment';
          id: string;
          date: string;
          time: string;
          createdAt: string;
          payment: PaymentRow;
        };

    const list: Entry[] = [
      ...filteredSales.map((s) => ({
        kind: 'bill' as const,
        id: `bill-${s.id}`,
        date: s.transaction_date,
        time: (s.transaction_time || '').slice(0, 5),
        createdAt: s.created_at,
        bill: s,
      })),
      ...filteredPayments.map((p) => ({
        kind: 'payment' as const,
        id: `pay-${p.id}`,
        date: p.payment_date,
        time: (p.payment_time || '').slice(0, 5),
        createdAt: p.created_at,
        payment: p,
      })),
    ];

    return list.sort((a, b) => {
      const d = b.date.localeCompare(a.date);
      return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
    });
  }, [filteredSales, filteredPayments]);

  const rangeCreditGiven = filteredSales
    .filter((s) => s.bill_type !== 'cash')
    .reduce((sum, s) => sum + Number(s.total_amount || 0), 0);

  const rangePaymentsReceived =
    filteredSales.reduce((sum, s) => sum + Number(s.paid_amount || 0), 0) +
    filteredPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-5xl w-full shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Top Bar */}
        <div className="bg-navy-900 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gold-500 text-navy-950 flex items-center justify-center font-bold">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-tight">{customer.name}</h2>
              <div className="text-xs text-slate-300 flex flex-wrap items-center gap-3 mt-0.5">
                {customer.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-gold-400" />
                    {customer.phone}
                  </span>
                )}
                <span>Last Purchase: {lastPurchaseDate ? formatDateDisplay(lastPurchaseDate) : '—'}</span>
                <span>Last Payment: {lastPaymentDate ? formatDateDisplay(lastPaymentDate) : '—'}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStatementOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs font-bold cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Generate Customer Statement
            </button>
            <button
              type="button"
              onClick={() => onReceivePayment(customer, currentOutstanding)}
              className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Receive Payment
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-navy-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Previous / Opening Balance
              </div>
              <div className="text-lg font-bold text-navy-900 mt-1">
                {formatCurrency(openingInRange)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Total Credit Given
              </div>
              <div className="text-lg font-bold text-navy-900 mt-1">
                {formatCurrency(allTimeCreditGiven)}
              </div>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold uppercase text-emerald-800">
                Total Payments Received
              </div>
              <div className="text-lg font-bold text-emerald-700 mt-1">
                {formatCurrency(allTimePaymentsReceived)}
              </div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold uppercase text-amber-900">
                Current Outstanding Balance
              </div>
              <div className="text-xl font-extrabold text-red-700 mt-1">
                {formatCurrency(currentOutstanding)}
              </div>
            </div>
          </div>

          {/* Date Filters */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Time' },
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7days', label: 'Last 7 Days' },
                  { id: 'month', label: 'Last Month' },
                  { id: '6months', label: 'Last 6 Months' },
                  { id: 'custom', label: 'Custom Range' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    preset === p.id
                      ? 'bg-navy-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {preset !== 'all' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setPreset('custom');
                    setFromDate(e.target.value);
                  }}
                  className="px-2 py-1 border border-slate-300 rounded-lg bg-white"
                />
                <span>to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setPreset('custom');
                    setToDate(e.target.value);
                  }}
                  className="px-2 py-1 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            )}
          </div>

          {/* Complete Chronological Transaction History */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Date &amp; Time</th>
                    <th className="px-3 py-2.5">Bill / Ref #</th>
                    <th className="px-3 py-2.5">Products, Qty &amp; Price</th>
                    <th className="px-3 py-2.5 text-right">Bill Total</th>
                    <th className="px-3 py-2.5 text-right">Paid</th>
                    <th className="px-3 py-2.5 text-right">Remaining</th>
                    <th className="px-3 py-2.5 text-center">Status</th>
                    <th className="px-3 py-2.5">Description</th>
                    <th className="px-3 py-2.5 text-right">Bill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {timeline.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                        No transactions for {customer.name} in this date range.
                      </td>
                    </tr>
                  ) : (
                    timeline.map((entry) => {
                      if (entry.kind === 'payment') {
                        const p = entry.payment;
                        return (
                          <tr key={entry.id} className="bg-emerald-50/40 hover:bg-emerald-50/70">
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                              {formatDateDisplay(p.payment_date)} {entry.time}
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-emerald-800">
                              {p.reference_number || 'PAYMENT'}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-emerald-800 font-medium">
                              Payment Received ({p.payment_method.replace('_', ' ')})
                            </td>
                            <td className="px-3 py-2.5 text-right">—</td>
                            <td className="px-3 py-2.5 text-right font-bold text-emerald-700">
                              {formatCurrency(p.amount)}
                            </td>
                            <td className="px-3 py-2.5 text-right">—</td>
                            <td className="px-3 py-2.5 text-center">
                              <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                                Received
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-700">
                              {p.notes || '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right">—</td>
                          </tr>
                        );
                      }

                      const b = entry.bill;
                      const bItems = itemsByTx.get(b.id) ?? [];
                      const paid =
                        b.bill_type === 'cash' && Number(b.paid_amount) === 0
                          ? Number(b.total_amount)
                          : Number(b.paid_amount);
                      const rem = Math.max(0, Number(b.total_amount) - paid);
                      const statusLabel =
                        rem <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';

                      return (
                        <tr key={entry.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                            {formatDateDisplay(b.transaction_date)} {entry.time}
                          </td>
                          <td className="px-3 py-2.5 font-bold text-navy-900">
                            {b.invoice_number}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-700">
                            {bItems
                              .map((it) => {
                                const prod = productMap.get(it.product_id);
                                const u = unitMap.get(it.unit_id);
                                return `${prod?.name || 'Item'}: ${formatNumber(it.quantity)} ${u?.short_name || ''} @ ${formatCurrency(it.unit_price)}`;
                              })
                              .join(', ') || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-navy-900">
                            {formatCurrency(b.total_amount)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-emerald-700 font-medium">
                            {formatCurrency(paid)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-amber-700">
                            {rem > 0 ? formatCurrency(rem) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                statusLabel === 'Paid'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : statusLabel === 'Partial'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-red-100 text-red-700'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-700">{b.notes || '—'}</td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setViewBill(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              Open
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* View Individual Bill Modal */}
      {viewBill && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Bill — {viewBill.invoice_number}</div>
              <button
                type="button"
                onClick={() => setViewBill(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {(() => {
                const bd = getCustomerBillBalanceBreakdown(ledgerEntries, viewBill);
                return (
                  <>
                    <DocumentActionsBar
                      targetRef={billPrintRef}
                      fileName={`Bill-${viewBill.invoice_number}`}
                      attachmentRecordType="transaction"
                      attachmentRecordId={viewBill.id}
                      recipientName={customer.name}
                      recipientPhone={customer.whatsapp_number || customer.phone}
                      whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'}*\nBill #: ${viewBill.invoice_number}\nCustomer: ${customer.name}\nDate: ${formatDateDisplay(viewBill.transaction_date)}\nPrevious Pending: ${formatCurrency(bd.previousPending)}\nToday's Bill: ${formatCurrency(bd.todayBill)}\nPaid Today: ${formatCurrency(bd.paidToday)}\n*Total Outstanding: ${formatCurrency(bd.totalOutstanding)}*`}
                    />
                    <div ref={billPrintRef} className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white">
                      <BusinessHeader
                        shop={shop}
                        logoUrl={logoUrl}
                        documentTitle={viewBill.bill_type === 'credit' ? 'CREDIT BILL' : 'CASH BILL'}
                        documentMeta={`Bill #: ${viewBill.invoice_number}`}
                      />
                      <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 py-2.5">
                        <div>
                          <div className="text-slate-500">Customer</div>
                          <div className="font-bold text-navy-900 text-sm">{customer.name}</div>
                          {customer.phone && <div>{customer.phone}</div>}
                        </div>
                        <div className="text-right">
                          <div className="text-slate-500">Date &amp; Time</div>
                          <div className="font-semibold">
                            {formatDateDisplay(viewBill.transaction_date)} · {(viewBill.transaction_time || '').slice(0, 5)}
                          </div>
                        </div>
                      </div>
                      <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                          <tr>
                            <th className="px-3 py-2 text-left">Product</th>
                            <th className="px-3 py-2 text-right">Qty</th>
                            <th className="px-3 py-2 text-left">Unit</th>
                            <th className="px-3 py-2 text-right">Unit Price</th>
                            <th className="px-3 py-2 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(itemsByTx.get(viewBill.id) ?? []).map((it) => {
                            const prod = productMap.get(it.product_id);
                            const u = unitMap.get(it.unit_id);
                            return (
                              <tr key={it.id}>
                                <td className="px-3 py-2 font-medium">{prod?.name || 'Product'}</td>
                                <td className="px-3 py-2 text-right">{formatNumber(it.quantity)}</td>
                                <td className="px-3 py-2">{u?.short_name || u?.name || ''}</td>
                                <td className="px-3 py-2 text-right">{formatCurrency(it.unit_price)}</td>
                                <td className="px-3 py-2 text-right font-bold">{formatCurrency(it.line_total)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <div className="border-t border-slate-200 pt-3 space-y-1 text-sm max-w-sm ml-auto">
                        <div className="flex justify-between">
                          <span className="text-slate-600">Previous Pending Balance</span>
                          <span className="font-bold">{formatCurrency(bd.previousPending)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Today&apos;s Bill Amount</span>
                          <span className="font-extrabold text-navy-900">{formatCurrency(bd.todayBill)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Amount Paid Today</span>
                          <span className="font-bold text-emerald-700">{formatCurrency(bd.paidToday)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Remaining from Today&apos;s Bill</span>
                          <span className="font-bold text-amber-700">{formatCurrency(bd.remainingToday)}</span>
                        </div>
                        <div className="flex justify-between border-t-2 border-navy-900 pt-1.5">
                          <span className="font-bold text-navy-900">Total Outstanding Balance</span>
                          <span className="font-extrabold text-red-700">{formatCurrency(bd.totalOutstanding)}</span>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Customer Statement PDF Modal */}
      {statementOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="no-print bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Customer Statement — {customer.name}</div>
              <button
                type="button"
                onClick={() => setStatementOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[84vh] overflow-y-auto">
              <DocumentActionsBar
                targetRef={statementRef}
                fileName={`Customer-Statement-${customer.name}-${fromDate}-to-${toDate}`}
                recipientName={customer.name}
                recipientPhone={customer.whatsapp_number || customer.phone}
                whatsAppMessage={`*${shop?.name || 'S A & Sons Lubricants'} — Customer Statement*\nCustomer: ${customer.name}\nPeriod: ${preset === 'all' ? 'All Time' : `${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}`}\nOpening/Previous Balance: ${formatCurrency(openingInRange)}\nTotal Credit Given: ${formatCurrency(rangeCreditGiven)}\nTotal Payments Received: ${formatCurrency(rangePaymentsReceived)}\n*Final Outstanding Balance: ${formatCurrency(currentOutstanding)}*`}
              />

              <div ref={statementRef} className="border border-slate-200 rounded-xl p-6 space-y-5 bg-white">
                <BusinessHeader
                  shop={shop}
                  logoUrl={logoUrl}
                  documentTitle="CUSTOMER ACCOUNT STATEMENT"
                  documentMeta={
                    preset === 'all'
                      ? 'Period: All Time'
                      : `Period: ${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}`
                  }
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <div>
                    <div className="text-slate-500 uppercase font-semibold">Customer Details</div>
                    <div className="text-sm font-bold text-navy-900 mt-0.5">{customer.name}</div>
                    {customer.phone && <div>Phone: {customer.phone}</div>}
                    {customer.address && <div>Address: {customer.address}</div>}
                  </div>
                  <div className="sm:text-right space-y-1">
                    <div>
                      Opening / Previous Balance: <strong>{formatCurrency(openingInRange)}</strong>
                    </div>
                    <div>
                      Total Credit Given: <strong>{formatCurrency(rangeCreditGiven)}</strong>
                    </div>
                    <div className="text-emerald-700">
                      Total Payments Received: <strong>{formatCurrency(rangePaymentsReceived)}</strong>
                    </div>
                    <div className="text-red-700 text-sm font-extrabold">
                      Final Outstanding Balance: {formatCurrency(currentOutstanding)}
                    </div>
                  </div>
                </div>

                <table className="w-full text-xs text-left border border-slate-200">
                  <thead className="bg-navy-900 text-white uppercase">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Bill / Ref</th>
                      <th className="px-3 py-2">Products &amp; Quantities</th>
                      <th className="px-3 py-2 text-right">Bill Amount</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2 text-right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {timeline.map((entry) => {
                      if (entry.kind === 'payment') {
                        const p = entry.payment;
                        return (
                          <tr key={entry.id} className="bg-emerald-50/40">
                            <td className="px-3 py-2">{formatDateDisplay(p.payment_date)}</td>
                            <td className="px-3 py-2 font-semibold">{p.reference_number || 'PAYMENT'}</td>
                            <td className="px-3 py-2">Payment Received ({p.notes || p.payment_method})</td>
                            <td className="px-3 py-2 text-right">—</td>
                            <td className="px-3 py-2 text-right font-bold text-emerald-700">
                              {formatCurrency(p.amount)}
                            </td>
                            <td className="px-3 py-2 text-right">—</td>
                          </tr>
                        );
                      }
                      const b = entry.bill;
                      const bItems = itemsByTx.get(b.id) ?? [];
                      const paid =
                        b.bill_type === 'cash' && Number(b.paid_amount) === 0
                          ? Number(b.total_amount)
                          : Number(b.paid_amount);
                      const rem = Math.max(0, Number(b.total_amount) - paid);
                      return (
                        <tr key={entry.id}>
                          <td className="px-3 py-2">{formatDateDisplay(b.transaction_date)}</td>
                          <td className="px-3 py-2 font-bold">{b.invoice_number}</td>
                          <td className="px-3 py-2">
                            {bItems
                              .map((it) => {
                                const prod = productMap.get(it.product_id);
                                const u = unitMap.get(it.unit_id);
                                return `${prod?.name || 'Item'} (${formatNumber(it.quantity)} ${u?.short_name || ''})`;
                              })
                              .join(', ') || '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatCurrency(b.total_amount)}
                          </td>
                          <td className="px-3 py-2 text-right text-emerald-700">
                            {formatCurrency(paid)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-amber-700">
                            {rem > 0 ? formatCurrency(rem) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

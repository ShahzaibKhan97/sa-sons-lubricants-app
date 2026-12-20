import type { Tables } from '../types/database';

type LedgerRow = Tables<'party_ledger_entries'>;
type TxRow = Tables<'business_transactions'>;
type PaymentRow = Tables<'payments'>;

function isEntryBeforeOrAtTx(entry: LedgerRow, tx: TxRow): boolean {
  if (entry.entry_type === 'opening_balance') return true;
  if (entry.entry_date < tx.transaction_date) return true;
  if (entry.entry_date > tx.transaction_date) return false;
  const eTime = Date.parse(entry.created_at);
  const tTime = Date.parse(tx.created_at);
  if (!Number.isNaN(eTime) && !Number.isNaN(tTime)) {
    return eTime <= tTime;
  }
  return entry.created_at <= tx.created_at;
}

/**
 * Computes a customer's current outstanding balance from party_ledger_entries (debit - credit).
 * Positive = customer owes shop. Negative = customer has advance credit.
 */
export function getCustomerCurrentBalance(
  ledgerEntries: LedgerRow[],
  partyId: string | null | undefined,
  excludeTransactionId?: string
): number {
  if (!partyId) return 0;
  return ledgerEntries
    .filter(
      (e) =>
        e.party_id === partyId &&
        (!excludeTransactionId || e.transaction_id !== excludeTransactionId)
    )
    .reduce((sum, e) => sum + Number(e.debit || 0) - Number(e.credit || 0), 0);
}

/**
 * Computes a customer's Previous Pending Balance before a specific bill `tx`,
 * plus Today's Bill, Paid Today, Remaining from Today's Bill, Advance Credit (if overpaid),
 * and Total Outstanding Balance.
 */
export function getCustomerBillBalanceBreakdown(
  ledgerEntries: LedgerRow[],
  tx: TxRow,
  payments?: PaymentRow[]
): {
  previousPending: number;
  advanceCredit: number;
  todayBill: number;
  paidToday: number;
  remainingToday: number;
  totalOutstanding: number;
} {
  const todayBill = Number(tx.total_amount || 0);
  const paidToday =
    tx.bill_type === 'cash' && Number(tx.paid_amount) === 0
      ? todayBill
      : Number(tx.paid_amount || 0);
  const remainingToday = Math.max(0, todayBill - paidToday);

  if (!tx.party_id) {
    return {
      previousPending: 0,
      advanceCredit: 0,
      todayBill,
      paidToday,
      remainingToday,
      totalOutstanding: remainingToday,
    };
  }

  const linkedPaymentIds = new Set(
    (payments ?? [])
      .filter((p) => p.transaction_id === tx.id)
      .map((p) => p.id)
  );

  const rawPrevious = ledgerEntries
    .filter(
      (e) =>
        e.party_id === tx.party_id &&
        e.transaction_id !== tx.id &&
        (!e.payment_id || !linkedPaymentIds.has(e.payment_id)) &&
        isEntryBeforeOrAtTx(e, tx)
    )
    .reduce((sum, e) => sum + Number(e.debit || 0) - Number(e.credit || 0), 0);

  const previousPending = Math.max(0, rawPrevious);
  const advanceCredit = rawPrevious < 0 ? Math.abs(rawPrevious) : 0;
  const totalOutstanding = Math.max(0, rawPrevious + remainingToday);

  return {
    previousPending,
    advanceCredit,
    todayBill,
    paidToday,
    remainingToday,
    totalOutstanding,
  };
}

/**
 * Computes a supplier's current payable balance from party_ledger_entries (credit - debit).
 */
export function getSupplierCurrentPayable(
  ledgerEntries: LedgerRow[],
  partyId: string | null | undefined,
  excludeTransactionId?: string
): number {
  if (!partyId) return 0;
  return ledgerEntries
    .filter(
      (e) =>
        e.party_id === partyId &&
        (!excludeTransactionId || e.transaction_id !== excludeTransactionId)
    )
    .reduce((sum, e) => sum + Number(e.credit || 0) - Number(e.debit || 0), 0);
}

/**
 * Computes a supplier's Previous Pending Balance before a specific purchase bill `tx`,
 * plus Today's Purchase Bill, Paid Today, Remaining from Current Bill, and Total Outstanding Payable.
 */
export function getSupplierBillBalanceBreakdown(
  ledgerEntries: LedgerRow[],
  tx: TxRow,
  payments?: PaymentRow[]
): {
  previousPending: number;
  advanceCredit: number;
  todayBill: number;
  paidToday: number;
  remainingToday: number;
  totalOutstanding: number;
} {
  const todayBill = Number(tx.total_amount || 0);
  const paidToday = Number(tx.paid_amount || 0);
  const remainingToday = Math.max(0, todayBill - paidToday);

  if (!tx.party_id) {
    return {
      previousPending: 0,
      advanceCredit: 0,
      todayBill,
      paidToday,
      remainingToday,
      totalOutstanding: remainingToday,
    };
  }

  const linkedPaymentIds = new Set(
    (payments ?? [])
      .filter((p) => p.transaction_id === tx.id)
      .map((p) => p.id)
  );

  const rawPrevious = ledgerEntries
    .filter(
      (e) =>
        e.party_id === tx.party_id &&
        e.transaction_id !== tx.id &&
        (!e.payment_id || !linkedPaymentIds.has(e.payment_id)) &&
        isEntryBeforeOrAtTx(e, tx)
    )
    .reduce((sum, e) => sum + Number(e.credit || 0) - Number(e.debit || 0), 0);

  const previousPending = Math.max(0, rawPrevious);
  const advanceCredit = rawPrevious < 0 ? Math.abs(rawPrevious) : 0;
  const totalOutstanding = Math.max(0, rawPrevious + remainingToday);

  return {
    previousPending,
    advanceCredit,
    todayBill,
    paidToday,
    remainingToday,
    totalOutstanding,
  };
}

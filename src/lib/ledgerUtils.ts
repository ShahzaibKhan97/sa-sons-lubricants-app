import type { Tables } from '../types/database';

type LedgerRow = Tables<'party_ledger_entries'>;
type TxRow = Tables<'business_transactions'>;

/**
 * Computes a customer's current outstanding balance from party_ledger_entries (debit - credit).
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
 * plus Today's Bill, Paid Today, Remaining from Today's Bill, and Total Outstanding Balance.
 */
export function getCustomerBillBalanceBreakdown(
  ledgerEntries: LedgerRow[],
  tx: TxRow
): {
  previousPending: number;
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
      todayBill,
      paidToday,
      remainingToday,
      totalOutstanding: remainingToday,
    };
  }

  const previousPending = ledgerEntries
    .filter(
      (e) =>
        e.party_id === tx.party_id &&
        e.transaction_id !== tx.id &&
        (e.entry_type === 'opening_balance' || e.created_at <= tx.created_at)
    )
    .reduce((sum, e) => sum + Number(e.debit || 0) - Number(e.credit || 0), 0);

  return {
    previousPending,
    todayBill,
    paidToday,
    remainingToday,
    totalOutstanding: previousPending + remainingToday,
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
  tx: TxRow
): {
  previousPending: number;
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
      todayBill,
      paidToday,
      remainingToday,
      totalOutstanding: remainingToday,
    };
  }

  const previousPending = ledgerEntries
    .filter(
      (e) =>
        e.party_id === tx.party_id &&
        e.transaction_id !== tx.id &&
        (e.entry_type === 'opening_balance' || e.created_at <= tx.created_at)
    )
    .reduce((sum, e) => sum + Number(e.credit || 0) - Number(e.debit || 0), 0);

  return {
    previousPending,
    todayBill,
    paidToday,
    remainingToday,
    totalOutstanding: previousPending + remainingToday,
  };
}

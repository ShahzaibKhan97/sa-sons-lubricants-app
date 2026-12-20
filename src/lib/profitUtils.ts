import type { Tables } from '../types/database';
import type { FifoSaleItemCost } from './fifoUtils';
import type { SalesReturnRecord } from './returnsUtils';

type ProductStock = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type ExpenseRow = Tables<'expenses'>;
type PaymentRow = Tables<'payments'>;

/**
 * Returns how many base units 1 selected unit equals.
 * Example: if product base unit is Litre (base_factor=1000) and selected unit is Millilitre (base_factor=1),
 * returns 0.001 (so 100 ml = 0.1 Litre).
 */
export function getUnitConversionFactor(
  product: Pick<ProductStock, 'id' | 'base_unit_id' | 'unit_category' | 'base_factor'> | undefined,
  unitId: string,
  units: UnitRow[],
  conversions: ConversionRow[]
): number {
  if (!product || !product.id || !unitId) return 1;
  if (unitId === product.base_unit_id) return 1;

  const custom = conversions.find(
    (c) => c.product_id === product.id && c.unit_id === unitId
  );
  if (custom) return Number(custom.quantity_in_base);

  const selUnit = units.find((u) => u.id === unitId);
  if (
    product.unit_category &&
    selUnit?.unit_category === product.unit_category &&
    product.base_factor &&
    Number(product.base_factor) > 0 &&
    selUnit.base_factor &&
    Number(selUnit.base_factor) > 0
  ) {
    return Number(selUnit.base_factor) / Number(product.base_factor);
  }

  return 1;
}

/**
 * Returns the Cost of Goods Sold for a sale item.
 * RULE 1 (Old Bill Protection): Always prefers the immutable `cost_price` snapshot
 * saved on `transaction_items` at the time of sale, falling back to FIFO/product cost
 * only for legacy rows where `cost_price` is 0.
 */
export function getItemCostOfGoods(
  item: TxItemRow,
  products: ProductStock[],
  units: UnitRow[],
  conversions: ConversionRow[],
  fifoItemCosts?: Map<string, FifoSaleItemCost>
): number {
  const storedCost = Number(item.cost_price ?? 0);
  if (storedCost > 0) {
    return Number(item.quantity || 0) * storedCost;
  }
  const fifo = fifoItemCosts?.get(item.id);
  if (fifo) {
    return fifo.totalCost;
  }
  const prod = products.find((p) => p.id === item.product_id);
  if (!prod) return 0;
  const factor = getUnitConversionFactor(prod, item.unit_id, units, conversions);
  return Number(item.quantity || 0) * factor * Number(prod.purchase_price || 0);
}

export interface ProfitSummary {
  totalSales: number;
  cashSales: number;
  creditSales: number;
  cogs: number;
  salesReturnsRevenue: number;
  salesReturnsCogs: number;
  salesReturnsCashRefunds: number;
  realizedRevenue: number;
  realizedCogs: number;
  realizedGrossProfit: number;
  expenses: number;
  netProfit: number; // Cash-basis Net Profit = realizedGrossProfit - expenses
  accrualNetProfit: number; // Full-bill Net Profit = (totalSales - salesReturnsRevenue) - (cogs - salesReturnsCogs) - expenses
  cashFromSales: number;
  cashFromCreditPayments: number;
  totalCashReceived: number;
}

/**
 * Computes both full-bill (accrual) and cash-basis realized profit for a date range.
 * RULE 2: Unpaid credit sales are NOT counted in realized profit. When a partial or full
 * payment is received against a credit sale, revenue and its proportional FIFO COGS are
 * recognized on the actual payment-received date, never double-counted with `paid_amount`.
 */
export function computeProfitSummary(params: {
  sales: TxRow[]; // Sales in the selected period
  saleItems: TxItemRow[]; // Items for `sales` (or all sales if `allSales` is provided)
  expenses: ExpenseRow[]; // Expenses in the selected period
  creditPayments: PaymentRow[]; // Active customer payments received in the selected period
  products: ProductStock[];
  units: UnitRow[];
  conversions: ConversionRow[];
  fifoItemCosts?: Map<string, FifoSaleItemCost>;
  allSales?: TxRow[]; // Optional full history of posted sales for cross-date credit payment matching
  allCreditPayments?: PaymentRow[]; // Optional full history of customer payments
  salesReturns?: SalesReturnRecord[]; // Optional sales returns in the selected period
}): ProfitSummary {
  const {
    sales,
    saleItems,
    expenses,
    creditPayments,
    products,
    units,
    conversions,
    fifoItemCosts,
    allSales,
    allCreditPayments,
    salesReturns = [],
  } = params;

  const postedSales = sales.filter((s) => s.transaction_type === 'sale' && s.status === 'posted');

  // Build COGS map per transaction
  const cogsByTx = new Map<string, number>();
  for (const item of saleItems) {
    const itemCost = getItemCostOfGoods(item, products, units, conversions, fifoItemCosts);
    cogsByTx.set(item.transaction_id, (cogsByTx.get(item.transaction_id) ?? 0) + itemCost);
  }

  // Sum linked payments per transaction so we never double-count s.paid_amount + payments rows
  const allActivePayments = (allCreditPayments ?? creditPayments).filter(
    (p) => p.status === 'active' && p.payment_type === 'received'
  );
  const linkedPaymentsByTx = new Map<string, number>();
  for (const p of allActivePayments) {
    if (p.transaction_id) {
      linkedPaymentsByTx.set(
        p.transaction_id,
        (linkedPaymentsByTx.get(p.transaction_id) ?? 0) + Number(p.amount || 0)
      );
    }
  }

  let totalSales = 0;
  let cashSales = 0;
  let creditSales = 0;
  let cashFromSales = 0;
  let cogs = 0;
  let realizedRevenueFromSalesInPeriod = 0;
  let realizedCogsFromSalesInPeriod = 0;

  for (const s of postedSales) {
    const amt = Number(s.total_amount || 0);
    const paid = Number(s.paid_amount || 0);
    const txCogs = cogsByTx.get(s.id) ?? 0;
    totalSales += amt;
    cogs += txCogs;

    if (s.bill_type === 'cash') {
      const cashCollected = paid > 0 ? paid : amt;
      cashSales += amt;
      cashFromSales += cashCollected;
      realizedRevenueFromSalesInPeriod += cashCollected;
      realizedCogsFromSalesInPeriod += txCogs;
    } else {
      creditSales += amt;
      // Exclude any payment already recorded in `payments` linked to `s.id` to avoid double-counting
      const linkedSum = linkedPaymentsByTx.get(s.id) ?? 0;
      const upfrontPaid = Math.min(amt, Math.max(0, paid - linkedSum));
      cashFromSales += upfrontPaid;
      if (upfrontPaid > 0 && amt > 0) {
        const ratio = upfrontPaid / amt;
        realizedRevenueFromSalesInPeriod += upfrontPaid;
        realizedCogsFromSalesInPeriod += txCogs * ratio;
      }
    }
  }

  // Allocate customer credit payments received in this period to credit bills
  const activePeriodPayments = creditPayments.filter(
    (p) => p.status === 'active' && p.payment_type === 'received'
  );
  const cashFromCreditPayments = activePeriodPayments.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );

  const universeSales = (allSales ?? postedSales).filter(
    (s) => s.transaction_type === 'sale' && s.status === 'posted' && s.bill_type !== 'cash'
  );

  const billsByParty = new Map<
    string,
    Array<{ id: string; total: number; cogs: number; remainingUnpaid: number }>
  >();

  const sortedCreditBills = [...universeSales].sort((a, b) => {
    const d = a.transaction_date.localeCompare(b.transaction_date);
    return d !== 0 ? d : a.created_at.localeCompare(b.created_at);
  });

  for (const b of sortedCreditBills) {
    if (!b.party_id) continue;
    const total = Number(b.total_amount || 0);
    const linkedSum = linkedPaymentsByTx.get(b.id) ?? 0;
    const upfront = Math.min(total, Math.max(0, Number(b.paid_amount || 0) - linkedSum));
    const list = billsByParty.get(b.party_id) ?? [];
    list.push({
      id: b.id,
      total,
      cogs: cogsByTx.get(b.id) ?? 0,
      remainingUnpaid: Math.max(0, total - upfront),
    });
    billsByParty.set(b.party_id, list);
  }

  const periodPaymentIds = new Set(activePeriodPayments.map((p) => p.id));
  const sortedPayments = [...allActivePayments].sort((a, b) => {
    const d = a.payment_date.localeCompare(b.payment_date);
    return d !== 0 ? d : a.created_at.localeCompare(b.created_at);
  });

  let realizedRevenueFromPayments = 0;
  let realizedCogsFromPayments = 0;

  for (const p of sortedPayments) {
    let amtLeft = Number(p.amount || 0);
    if (amtLeft <= 0) continue;

    const isInPeriod = periodPaymentIds.has(p.id);
    const partyBills = billsByParty.get(p.party_id) ?? [];

    if (p.transaction_id) {
      const target = partyBills.find((b) => b.id === p.transaction_id);
      if (target && target.remainingUnpaid > 0 && target.total > 0) {
        const applied = Math.min(target.remainingUnpaid, amtLeft);
        target.remainingUnpaid -= applied;
        amtLeft -= applied;
        if (isInPeriod) {
          realizedRevenueFromPayments += applied;
          realizedCogsFromPayments += target.cogs * (applied / target.total);
        }
      }
    }

    for (const bill of partyBills) {
      if (amtLeft <= 1e-6) break;
      if (bill.remainingUnpaid <= 1e-6 || bill.total <= 0) continue;
      const applied = Math.min(bill.remainingUnpaid, amtLeft);
      bill.remainingUnpaid -= applied;
      amtLeft -= applied;
      if (isInPeriod) {
        realizedRevenueFromPayments += applied;
        realizedCogsFromPayments += bill.cogs * (applied / bill.total);
      }
    }

    if (amtLeft > 1e-6 && isInPeriod) {
      realizedRevenueFromPayments += amtLeft;
    }
  }

  // Sales Returns: reverse returned revenue and FIFO cost; deduct actual cash refunds
  let salesReturnsRevenue = 0;
  let salesReturnsCogs = 0;
  let salesReturnsCashRefunds = 0;
  let realizedReturnsRevenue = 0;
  let realizedReturnsCogs = 0;

  for (const sr of salesReturns) {
    const rev = Number(sr.refundAmount || 0);
    const cost = Number(sr.returnedQtyBase || 0) * Number(sr.originalPurchaseCost || 0);
    salesReturnsRevenue += rev;
    salesReturnsCogs += cost;
    if (sr.refundMethod === 'cash' || sr.refundMethod === 'other') {
      salesReturnsCashRefunds += rev;
      realizedReturnsRevenue += rev;
      realizedReturnsCogs += cost;
    }
  }

  const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const realizedRevenue = Math.max(
    0,
    realizedRevenueFromSalesInPeriod + realizedRevenueFromPayments - realizedReturnsRevenue
  );
  const realizedCogs = Math.max(
    0,
    realizedCogsFromSalesInPeriod + realizedCogsFromPayments - realizedReturnsCogs
  );
  const realizedGrossProfit = realizedRevenue - realizedCogs;
  const netProfit = realizedGrossProfit - totalExpenses;
  const accrualNetProfit =
    (totalSales - salesReturnsRevenue) - (cogs - salesReturnsCogs) - totalExpenses;
  const totalCashReceived = cashFromSales + cashFromCreditPayments - salesReturnsCashRefunds;

  return {
    totalSales,
    cashSales,
    creditSales,
    cogs,
    salesReturnsRevenue,
    salesReturnsCogs,
    salesReturnsCashRefunds,
    realizedRevenue,
    realizedCogs,
    realizedGrossProfit,
    expenses: totalExpenses,
    netProfit,
    accrualNetProfit,
    cashFromSales,
    cashFromCreditPayments,
    totalCashReceived,
  };
}

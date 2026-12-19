import type { Tables } from '../types/database';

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

export function getItemCostOfGoods(
  item: TxItemRow,
  products: ProductStock[],
  units: UnitRow[],
  conversions: ConversionRow[]
): number {
  const storedCost = Number(item.cost_price ?? 0);
  if (storedCost > 0) {
    return Number(item.quantity || 0) * storedCost;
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
  expenses: number;
  netProfit: number;
  cashFromSales: number;
  cashFromCreditPayments: number;
  totalCashReceived: number;
}

export function computeProfitSummary(params: {
  sales: TxRow[];
  saleItems: TxItemRow[];
  expenses: ExpenseRow[];
  creditPayments: PaymentRow[];
  products: ProductStock[];
  units: UnitRow[];
  conversions: ConversionRow[];
}): ProfitSummary {
  const { sales, saleItems, expenses, creditPayments, products, units, conversions } = params;

  const postedSales = sales.filter((s) => s.transaction_type === 'sale' && s.status === 'posted');
  const postedSaleIds = new Set(postedSales.map((s) => s.id));

  let totalSales = 0;
  let cashSales = 0;
  let creditSales = 0;
  let cashFromSales = 0;

  for (const s of postedSales) {
    const amt = Number(s.total_amount || 0);
    const paid = Number(s.paid_amount || 0);
    totalSales += amt;
    if (s.bill_type === 'cash') {
      cashSales += amt;
      // Legacy cash bills might have paid_amount=0 if saved before fix; treat bill_type='cash' paid as paid_amount > 0 ? paid_amount : amt
      cashFromSales += paid > 0 ? paid : amt;
    } else {
      creditSales += amt;
      cashFromSales += paid;
    }
  }

  let cogs = 0;
  for (const item of saleItems) {
    if (!postedSaleIds.has(item.transaction_id)) continue;
    cogs += getItemCostOfGoods(item, products, units, conversions);
  }

  const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const cashFromCreditPayments = creditPayments
    .filter((p) => p.status === 'active' && p.payment_type === 'received')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const netProfit = totalSales - cogs - totalExpenses;
  const totalCashReceived = cashFromSales + cashFromCreditPayments;

  return {
    totalSales,
    cashSales,
    creditSales,
    cogs,
    expenses: totalExpenses,
    netProfit,
    cashFromSales,
    cashFromCreditPayments,
    totalCashReceived,
  };
}

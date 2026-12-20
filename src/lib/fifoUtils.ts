import type { Tables } from '../types/database';
import { getUnitConversionFactor } from './profitUtils';
import {
  parseSalesReturnFromMovement,
  parseSupplierReturnFromMovement,
} from './returnsUtils';

type ProductStock = Tables<'v_product_stock'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;
type TxRow = Tables<'business_transactions'>;
type TxItemRow = Tables<'transaction_items'>;
type StockMovementRow = Tables<'stock_movements'>;

export interface StockBatch {
  batchId: string;
  batchNumber: string;
  productId: string;
  purchaseDate: string;
  createdAt: string;
  reference: string;
  purchasedQtyBase: number;
  remainingQtyBase: number;
  ratePerBase: number;
}

export interface FifoBatchConsumption {
  batchId: string;
  batchNumber: string;
  purchaseDate: string;
  reference: string;
  qtyBase: number;
  ratePerBase: number;
  cost: number;
}

export interface FifoSaleItemCost {
  transactionItemId: string;
  transactionId: string;
  productId: string;
  qtyBase: number;
  totalCost: number;
  costPerSoldUnit: number;
  batchesUsed: FifoBatchConsumption[];
}

export interface FifoLedgerResult {
  batchesByProduct: Map<string, StockBatch[]>;
  itemCostsById: Map<string, FifoSaleItemCost>;
}

/**
 * Parses an optional "@ <rate>" tag from manual adjustment notes if present.
 */
export function parseAdjustmentRate(notes: string | null | undefined, fallbackRate: number): number {
  if (notes) {
    const match = notes.match(/@\s*Rs\.?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  }
  return fallbackRate;
}

/**
 * Builds chronological FIFO stock batches per product and consumes them in oldest-first order
 * for all posted sales, manual adjustments, sales returns (restored to exact batch),
 * and supplier returns (deducted from exact batch).
 */
export function computeFifoLedger(params: {
  products: ProductStock[];
  units: UnitRow[];
  conversions: ConversionRow[];
  transactions: TxRow[];
  transactionItems: TxItemRow[];
  stockMovements?: StockMovementRow[];
}): FifoLedgerResult {
  const { products, units, conversions, transactions, transactionItems, stockMovements = [] } = params;

  const productMap = new Map<string, ProductStock>();
  for (const p of products) {
    if (p.id) productMap.set(p.id, p);
  }

  // Group items by transaction
  const itemsByTx = new Map<string, TxItemRow[]>();
  for (const it of transactionItems) {
    const list = itemsByTx.get(it.transaction_id) ?? [];
    list.push(it);
    itemsByTx.set(it.transaction_id, list);
  }

  // Track reversed movement IDs so cancelled/edited movements are ignored
  const reversedIds = new Set<string>();
  for (const m of stockMovements) {
    if (m.reversal_of_id) reversedIds.add(m.reversal_of_id);
  }

  type TimelineEvent =
    | {
        kind: 'in';
        productId: string;
        date: string;
        createdAt: string;
        batchId: string;
        reference: string;
        qtyBase: number;
        ratePerBase: number;
      }
    | {
        kind: 'out';
        productId: string;
        date: string;
        createdAt: string;
        qtyBase: number;
        transactionId?: string;
        transactionItemId?: string;
        soldQty?: number;
      }
    | {
        kind: 'sales_return';
        productId: string;
        date: string;
        createdAt: string;
        targetBatchId: string;
        qtyBase: number;
        ratePerBase: number;
      }
    | {
        kind: 'supplier_return';
        productId: string;
        date: string;
        createdAt: string;
        targetBatchId: string;
        qtyBase: number;
      };

  const events: TimelineEvent[] = [];

  // 1. Opening stock as the earliest batch for each product
  for (const p of products) {
    if (!p.id) continue;
    const openQty = Number(p.opening_stock || 0);
    if (openQty > 0) {
      events.push({
        kind: 'in',
        productId: p.id,
        date: (p.created_at ?? '1970-01-01').slice(0, 10),
        createdAt: p.created_at ?? '1970-01-01T00:00:00Z',
        batchId: `opening-${p.id}`,
        reference: 'Opening Stock',
        qtyBase: openQty,
        ratePerBase: Number(p.purchase_price || 0),
      });
    }
  }

  // 2. Posted Purchases (IN) & Posted Sales (OUT)
  for (const tx of transactions) {
    if (tx.status !== 'posted') continue;
    const txItems = itemsByTx.get(tx.id) ?? [];
    const txTimestamp = `${tx.transaction_date}T${(tx.transaction_time || '00:00:00').slice(0, 8)}`;

    if (tx.transaction_type === 'purchase') {
      for (const it of txItems) {
        const prod = productMap.get(it.product_id);
        const factor = getUnitConversionFactor(prod, it.unit_id, units, conversions);
        const qtyBase = Number(it.quantity || 0) * factor;
        if (qtyBase <= 0) continue;
        const ratePerBase =
          Number(it.line_total || 0) > 0
            ? Number(it.line_total) / qtyBase
            : factor > 0
              ? Number(it.unit_price || 0) / factor
              : 0;

        events.push({
          kind: 'in',
          productId: it.product_id,
          date: tx.transaction_date,
          createdAt: tx.created_at || txTimestamp,
          batchId: it.id,
          reference: tx.invoice_number,
          qtyBase,
          ratePerBase,
        });
      }
    } else if (tx.transaction_type === 'sale') {
      for (const it of txItems) {
        const prod = productMap.get(it.product_id);
        const factor = getUnitConversionFactor(prod, it.unit_id, units, conversions);
        const qtyBase = Number(it.quantity || 0) * factor;
        if (qtyBase <= 0) continue;

        events.push({
          kind: 'out',
          productId: it.product_id,
          date: tx.transaction_date,
          createdAt: tx.created_at || txTimestamp,
          qtyBase,
          transactionId: tx.id,
          transactionItemId: it.id,
          soldQty: Number(it.quantity || 0),
        });
      }
    }
  }

  // 3. Manual stock adjustments, Sales Returns, and Supplier Returns
  for (const m of stockMovements) {
    if (m.transaction_id) continue;
    if (m.reversal_of_id || reversedIds.has(m.id)) continue;

    const sr = parseSalesReturnFromMovement(m);
    if (sr) {
      events.push({
        kind: 'sales_return',
        productId: m.product_id,
        date: sr.returnDate || (m.movement_date || m.created_at || '').slice(0, 10),
        createdAt: m.created_at || m.movement_date,
        targetBatchId: sr.batchId,
        qtyBase: Math.abs(Number(m.quantity_change || sr.returnedQtyBase || 0)),
        ratePerBase: Number(sr.originalPurchaseCost || 0),
      });
      continue;
    }

    const supRet = parseSupplierReturnFromMovement(m);
    if (supRet) {
      events.push({
        kind: 'supplier_return',
        productId: m.product_id,
        date: supRet.returnDate || (m.movement_date || m.created_at || '').slice(0, 10),
        createdAt: m.created_at || m.movement_date,
        targetBatchId: supRet.batchId,
        qtyBase: Math.abs(Number(m.quantity_change || supRet.returnedQtyBase || 0)),
      });
      continue;
    }

    const qty = Number(m.quantity_change || 0);
    if (qty === 0) continue;

    const prod = productMap.get(m.product_id);
    const mDate = (m.movement_date || m.created_at || '').slice(0, 10) || '1970-01-01';
    if (qty > 0) {
      events.push({
        kind: 'in',
        productId: m.product_id,
        date: mDate,
        createdAt: m.created_at || m.movement_date || mDate,
        batchId: `adj-${m.id}`,
        reference: m.notes || 'Manual Stock Add',
        qtyBase: qty,
        ratePerBase: parseAdjustmentRate(m.notes, Number(prod?.purchase_price || 0)),
      });
    } else {
      events.push({
        kind: 'out',
        productId: m.product_id,
        date: mDate,
        createdAt: m.created_at || m.movement_date || mDate,
        qtyBase: Math.abs(qty),
      });
    }
  }

  // Sort chronologically: date asc, then IN before OUT on same timestamp, then createdAt asc
  events.sort((a, b) => {
    const cmpDate = a.date.localeCompare(b.date);
    if (cmpDate !== 0) return cmpDate;
    const cmpCreated = a.createdAt.localeCompare(b.createdAt);
    if (cmpCreated !== 0) return cmpCreated;
    if (a.kind !== b.kind) {
      if (a.kind === 'in') return -1;
      if (b.kind === 'in') return 1;
    }
    return 0;
  });

  const batchesByProduct = new Map<string, StockBatch[]>();
  const itemCostsById = new Map<string, FifoSaleItemCost>();

  for (const ev of events) {
    const list = batchesByProduct.get(ev.productId) ?? [];

    if (ev.kind === 'in') {
      const batchNumber = `B-${String(list.length + 1).padStart(3, '0')}`;
      list.push({
        batchId: ev.batchId,
        batchNumber,
        productId: ev.productId,
        purchaseDate: ev.date,
        createdAt: ev.createdAt,
        reference: ev.reference,
        purchasedQtyBase: ev.qtyBase,
        remainingQtyBase: ev.qtyBase,
        ratePerBase: ev.ratePerBase,
      });
      batchesByProduct.set(ev.productId, list);
    } else if (ev.kind === 'sales_return') {
      // Restore returned stock to the EXACT original batch (never to the latest batch)
      const target = list.find(
        (b) => b.batchId === ev.targetBatchId || b.batchNumber === ev.targetBatchId
      );
      if (target) {
        target.remainingQtyBase += ev.qtyBase;
      } else {
        const batchNumber = `B-${String(list.length + 1).padStart(3, '0')}`;
        list.push({
          batchId: ev.targetBatchId || `ret-${ev.createdAt}`,
          batchNumber,
          productId: ev.productId,
          purchaseDate: ev.date,
          createdAt: ev.createdAt,
          reference: 'Sales Return Batch',
          purchasedQtyBase: ev.qtyBase,
          remainingQtyBase: ev.qtyBase,
          ratePerBase: ev.ratePerBase,
        });
        batchesByProduct.set(ev.productId, list);
      }
    } else if (ev.kind === 'supplier_return') {
      // Deduct returned stock from the EXACT original batch
      const target = list.find(
        (b) => b.batchId === ev.targetBatchId || b.batchNumber === ev.targetBatchId
      );
      if (target) {
        target.remainingQtyBase = Math.max(0, target.remainingQtyBase - ev.qtyBase);
      }
    } else {
      let remainingToConsume = ev.qtyBase;
      let totalCost = 0;
      const batchesUsed: FifoBatchConsumption[] = [];

      for (const batch of list) {
        if (remainingToConsume <= 1e-9) break;
        if (batch.remainingQtyBase <= 1e-9) continue;

        const take = Math.min(batch.remainingQtyBase, remainingToConsume);
        const cost = take * batch.ratePerBase;
        batch.remainingQtyBase = Math.max(0, batch.remainingQtyBase - take);
        remainingToConsume -= take;
        totalCost += cost;

        batchesUsed.push({
          batchId: batch.batchId,
          batchNumber: batch.batchNumber,
          purchaseDate: batch.purchaseDate,
          reference: batch.reference,
          qtyBase: take,
          ratePerBase: batch.ratePerBase,
          cost,
        });
      }

      // Fallback if historical data had negative stock beyond recorded batches
      if (remainingToConsume > 1e-9) {
        const prod = productMap.get(ev.productId);
        const fallbackRate =
          list.length > 0
            ? list[list.length - 1].ratePerBase
            : Number(prod?.purchase_price || 0);
        const fallbackCost = remainingToConsume * fallbackRate;
        totalCost += fallbackCost;
        batchesUsed.push({
          batchId: 'fallback',
          batchNumber: 'DEFAULT',
          purchaseDate: ev.date,
          reference: 'Default Cost',
          qtyBase: remainingToConsume,
          ratePerBase: fallbackRate,
          cost: fallbackCost,
        });
      }

      if (ev.transactionItemId && ev.transactionId) {
        const soldQty = ev.soldQty && ev.soldQty > 0 ? ev.soldQty : ev.qtyBase;
        itemCostsById.set(ev.transactionItemId, {
          transactionItemId: ev.transactionItemId,
          transactionId: ev.transactionId,
          productId: ev.productId,
          qtyBase: ev.qtyBase,
          totalCost,
          costPerSoldUnit: soldQty > 0 ? totalCost / soldQty : 0,
          batchesUsed,
        });
      }
    }
  }

  return { batchesByProduct, itemCostsById };
}

/**
 * Simulates FIFO cost for a prospective (not-yet-saved) sale line item using remaining batches.
 */
export function estimateFifoCostForDraftLine(
  remainingBatches: StockBatch[],
  qtyInBase: number,
  fallbackRatePerBase: number
): number {
  let rem = qtyInBase;
  let cost = 0;
  for (const b of remainingBatches) {
    if (rem <= 1e-9) break;
    if (b.remainingQtyBase <= 1e-9) continue;
    const take = Math.min(b.remainingQtyBase, rem);
    cost += take * b.ratePerBase;
    rem -= take;
  }
  if (rem > 1e-9) {
    cost += rem * fallbackRatePerBase;
  }
  return cost;
}

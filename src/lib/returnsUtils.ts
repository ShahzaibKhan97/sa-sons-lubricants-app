export interface SalesReturnRecord {
  kind: 'sales_return';
  id: string; // stock_movements.id
  returnNumber: string;
  customerId: string | null;
  customerName: string;
  originalBillId: string | null;
  originalBillNumber: string;
  originalSaleDate: string;
  productId: string;
  unitId: string;
  batchId: string;
  batchNumber: string;
  returnedQty: number;
  returnedQtyBase: number;
  originalSellingPrice: number;
  originalPurchaseCost: number;
  refundAmount: number;
  refundMethod: 'cash' | 'credit_adjustment' | 'other';
  returnReason: string;
  description: string;
  returnDate: string;
  returnTime: string;
  attachmentPath: string | null;
  createdAt: string;
}

export interface SupplierReturnRecord {
  kind: 'supplier_return';
  id: string; // stock_movements.id
  returnNumber: string;
  supplierId: string | null;
  supplierName: string;
  originalBillId: string | null;
  originalBillNumber: string;
  originalPurchaseDate: string;
  productId: string;
  unitId: string;
  batchId: string;
  batchNumber: string;
  returnedQty: number;
  returnedQtyBase: number;
  originalPurchaseRate: number;
  returnAmount: number;
  paymentAdjustment: 'reduce_payable' | 'cash_refund';
  returnReason: string;
  description: string;
  returnDate: string;
  returnTime: string;
  attachmentPath: string | null;
  createdAt: string;
}

const SALES_RETURN_PREFIX = '[SALES_RETURN]::';
const SUPPLIER_RETURN_PREFIX = '[SUPPLIER_RETURN]::';

export function encodeSalesReturnNotes(payload: Omit<SalesReturnRecord, 'id' | 'createdAt' | 'kind'>): string {
  return `${SALES_RETURN_PREFIX}${JSON.stringify(payload)}`;
}

export function encodeSupplierReturnNotes(payload: Omit<SupplierReturnRecord, 'id' | 'createdAt' | 'kind'>): string {
  return `${SUPPLIER_RETURN_PREFIX}${JSON.stringify(payload)}`;
}

export function parseSalesReturnFromMovement(mov: {
  id: string;
  notes: string | null;
  created_at: string;
}): SalesReturnRecord | null {
  if (!mov.notes || !mov.notes.startsWith(SALES_RETURN_PREFIX)) return null;
  try {
    const parsed = JSON.parse(mov.notes.slice(SALES_RETURN_PREFIX.length));
    return {
      kind: 'sales_return',
      id: mov.id,
      createdAt: mov.created_at,
      ...parsed,
    };
  } catch {
    return null;
  }
}

export function parseSupplierReturnFromMovement(mov: {
  id: string;
  notes: string | null;
  created_at: string;
}): SupplierReturnRecord | null {
  if (!mov.notes || !mov.notes.startsWith(SUPPLIER_RETURN_PREFIX)) return null;
  try {
    const parsed = JSON.parse(mov.notes.slice(SUPPLIER_RETURN_PREFIX.length));
    return {
      kind: 'supplier_return',
      id: mov.id,
      createdAt: mov.created_at,
      ...parsed,
    };
  } catch {
    return null;
  }
}

import * as XLSX from 'xlsx';
import { computeFifoLedger } from './fifoUtils';
import { computeProfitSummary } from './profitUtils';
import {
  parseSalesReturnFromMovement,
  parseSupplierReturnFromMovement,
} from './returnsUtils';
import { ATTACHMENTS_BUCKET, getAttachmentSignedUrl, supabase } from './supabase';
import type { Tables } from '../types/database';

export interface BackupSummaryCounts {
  products: number;
  sales: number;
  purchases: number;
  payments: number;
  expenses: number;
  stockMovements: number;
  ledgerEntries: number;
  cashAdjustments: number;
  attachments: number;
}

export interface BackupHistoryEntry {
  fileName: string;
  filePath: string;
  createdAt: string;
  monthLabel: string;
  storedInCloud: boolean;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatBackupFileName(date = new Date()): string {
  const monthName = MONTH_NAMES[date.getMonth()];
  const year = date.getFullYear();
  return `SA_Sons_Backup_${monthName}_${year}.xlsx`;
}

export function getLocalBackupHistory(shopId: string): BackupHistoryEntry[] {
  try {
    return JSON.parse(localStorage.getItem(`sa_sons_backups_${shopId}`) || '[]');
  } catch {
    return [];
  }
}

function saveLocalBackupHistory(shopId: string, entry: BackupHistoryEntry): void {
  const existing = getLocalBackupHistory(shopId).filter(
    (x) => x.fileName !== entry.fileName
  );
  localStorage.setItem(
    `sa_sons_backups_${shopId}`,
    JSON.stringify([entry, ...existing].slice(0, 36))
  );
}

export async function fetchBackupCounts(shopId: string): Promise<BackupSummaryCounts> {
  const [prodRes, txRes, payRes, expRes, movRes, ledRes, adjRes, attRes] = await Promise.all([
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
    supabase.from('business_transactions').select('transaction_type').eq('shop_id', shopId),
    supabase.from('payments').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
    supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
    supabase.from('stock_movements').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
    supabase.from('party_ledger_entries').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
    supabase.from('cash_book_adjustments').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
    supabase.from('transaction_attachments').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
  ]);

  const txRows = txRes.data ?? [];
  return {
    products: prodRes.count ?? 0,
    sales: txRows.filter((t) => t.transaction_type === 'sale').length,
    purchases: txRows.filter((t) => t.transaction_type === 'purchase').length,
    payments: payRes.count ?? 0,
    expenses: expRes.count ?? 0,
    stockMovements: movRes.count ?? 0,
    ledgerEntries: ledRes.count ?? 0,
    cashAdjustments: adjRes.count ?? 0,
    attachments: attRes.count ?? 0,
  };
}

export async function buildShopExcelWorkbook(shopId: string): Promise<{
  workbook: XLSX.WorkBook;
  buffer: ArrayBuffer;
  counts: BackupSummaryCounts;
}> {
  const [
    stockRes,
    unitRes,
    convRes,
    txRes,
    partyRes,
    payRes,
    ledRes,
    expRes,
    expCatRes,
    movRes,
    adjRes,
  ] = await Promise.all([
    supabase.from('v_product_stock').select('*').eq('shop_id', shopId).order('name'),
    supabase.from('units').select('*').eq('shop_id', shopId),
    supabase.from('product_unit_conversions').select('*').eq('shop_id', shopId),
    supabase.from('business_transactions').select('*').eq('shop_id', shopId).order('transaction_date', { ascending: false }),
    supabase.from('parties').select('*').eq('shop_id', shopId).order('name'),
    supabase.from('payments').select('*').eq('shop_id', shopId).order('payment_date', { ascending: false }),
    supabase.from('party_ledger_entries').select('*').eq('shop_id', shopId).order('entry_date', { ascending: true }),
    supabase.from('expenses').select('*').eq('shop_id', shopId).order('expense_date', { ascending: false }),
    supabase.from('expense_categories').select('*').eq('shop_id', shopId),
    supabase.from('stock_movements').select('*').eq('shop_id', shopId).order('created_at', { ascending: true }),
    supabase.from('cash_book_adjustments').select('*').eq('shop_id', shopId),
  ]);

  const products = stockRes.data ?? [];
  const units = unitRes.data ?? [];
  const conversions = convRes.data ?? [];
  const transactions = txRes.data ?? [];
  const parties = partyRes.data ?? [];
  const payments = payRes.data ?? [];
  const ledgerEntries = ledRes.data ?? [];
  const expenses = expRes.data ?? [];
  const expCats = expCatRes.data ?? [];
  const movements = movRes.data ?? [];
  const cashAdjustments = adjRes.data ?? [];

  let txItems: Tables<'transaction_items'>[] = [];
  if (transactions.length > 0) {
    const { data } = await supabase
      .from('transaction_items')
      .select('*')
      .in(
        'transaction_id',
        transactions.map((t) => t.id)
      );
    txItems = data ?? [];
  }

  const productMap = new Map(products.map((p) => [p.id ?? '', p]));
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const expCatMap = new Map(expCats.map((c) => [c.id, c.name]));
  const txMap = new Map(transactions.map((t) => [t.id, t]));
  const itemsByTx = new Map<string, Tables<'transaction_items'>[]>();
  for (const it of txItems) {
    const arr = itemsByTx.get(it.transaction_id) ?? [];
    arr.push(it);
    itemsByTx.set(it.transaction_id, arr);
  }

  const postedTx = transactions.filter((t) => t.status === 'posted');
  const fifo = computeFifoLedger({
    products,
    units,
    conversions,
    transactions: postedTx,
    transactionItems: txItems,
    stockMovements: movements,
  });

  const salesReturns = movements
    .map((m) => parseSalesReturnFromMovement(m))
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const supplierReturns = movements
    .map((m) => parseSupplierReturnFromMovement(m))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // 1. Inventory
  const inventorySheet = products.map((p) => ({
    Product: p.name,
    Unit: p.base_unit_name,
    'Purchase Rate': Number(p.purchase_price || 0),
    'Selling Rate': Number(p.sale_price || 0),
    'Current Stock': Number(p.current_stock || 0),
    'Min Alert Level': Number(p.minimum_stock || 0),
    Status: p.is_out_of_stock ? 'OUT OF STOCK' : p.is_low_stock ? 'LOW STOCK' : 'IN STOCK',
  }));

  // 2. Stock Purchase Batches
  const batchesSheet: Array<Record<string, string | number>> = [];
  for (const [pid, batchList] of fifo.batchesByProduct.entries()) {
    const prod = productMap.get(pid);
    for (const b of batchList) {
      batchesSheet.push({
        Product: prod?.name || pid,
        'Batch #': b.batchNumber,
        'Purchase Date': b.purchaseDate,
        Reference: b.reference,
        'Purchased Qty': b.purchasedQtyBase,
        'Remaining Qty': b.remainingQtyBase,
        'Rate Per Unit': Number(b.ratePerBase.toFixed(2)),
        'Remaining Value': Number((b.remainingQtyBase * b.ratePerBase).toFixed(2)),
      });
    }
  }

  // 3. Cash Sales & 4. Credit Sales
  const mapSaleRows = (list: Tables<'business_transactions'>[]) =>
    list.map((s) => {
      const items = itemsByTx.get(s.id) ?? [];
      const prodNames = items
        .map((it) => {
          const p = productMap.get(it.product_id);
          const u = unitMap.get(it.unit_id);
          return `${p?.name || 'Item'} (${it.quantity} ${u?.short_name || ''} @ ${it.line_total})`;
        })
        .join('; ');
      const fifoCost = items.reduce(
        (sum, it) => sum + (fifo.itemCostsById.get(it.id)?.totalCost ?? Number(it.cost_price || 0) * Number(it.quantity || 0)),
        0
      );
      return {
        'Bill #': s.invoice_number,
        Date: s.transaction_date,
        Time: (s.transaction_time || '').slice(0, 5),
        Customer: (s.party_id ? partyMap.get(s.party_id)?.name : null) || s.customer_name || 'Walk-in',
        Products: prodNames,
        'Total Amount': Number(s.total_amount || 0),
        'Paid Amount': s.bill_type === 'cash' && Number(s.paid_amount) === 0 ? Number(s.total_amount || 0) : Number(s.paid_amount || 0),
        'FIFO Cost': Number(fifoCost.toFixed(2)),
        Status: s.status,
        Description: s.notes || '',
      };
    });

  const allSales = transactions.filter((t) => t.transaction_type === 'sale');
  const cashSalesSheet = mapSaleRows(allSales.filter((s) => s.bill_type === 'cash'));
  const creditSalesSheet = mapSaleRows(allSales.filter((s) => s.bill_type !== 'cash'));

  // 5. Customer Payments & 8. Supplier Payments
  const customerPaymentsSheet = payments
    .filter((p) => p.payment_type === 'received')
    .map((p) => ({
      Date: p.payment_date,
      Time: (p.payment_time || '').slice(0, 5),
      Customer: partyMap.get(p.party_id)?.name || 'Customer',
      'Receipt / Ref #': p.reference_number || '',
      Method: p.payment_method,
      Amount: Number(p.amount || 0),
      Status: p.status,
      Description: p.notes || '',
    }));

  const supplierPaymentsSheet = payments
    .filter((p) => p.payment_type === 'paid')
    .map((p) => ({
      Date: p.payment_date,
      Time: (p.payment_time || '').slice(0, 5),
      Supplier: partyMap.get(p.party_id)?.name || 'Supplier',
      'Bill #': p.transaction_id ? txMap.get(p.transaction_id)?.invoice_number || '' : 'On Account',
      'Ref #': p.reference_number || '',
      Method: p.payment_method,
      Amount: Number(p.amount || 0),
      Status: p.status,
      Description: p.notes || '',
    }));

  // 6. Customer Ledgers & 9. Supplier Ledgers
  const customerIds = new Set(parties.filter((p) => p.party_type === 'customer' || p.party_type === 'both').map((p) => p.id));
  const supplierIds = new Set(parties.filter((p) => p.party_type === 'supplier' || p.party_type === 'both').map((p) => p.id));

  const mapLedger = (ids: Set<string>) =>
    ledgerEntries
      .filter((l) => ids.has(l.party_id))
      .map((l) => ({
        Date: l.entry_date,
        Time: (l.entry_time || '').slice(0, 5),
        Party: partyMap.get(l.party_id)?.name || '',
        Type: l.entry_type,
        'Bill #': l.transaction_id ? txMap.get(l.transaction_id)?.invoice_number || '' : '',
        Debit: Number(l.debit || 0),
        Credit: Number(l.credit || 0),
        Description: l.description || '',
      }));

  const customerLedgersSheet = mapLedger(customerIds);
  const supplierLedgersSheet = mapLedger(supplierIds);

  // 7. Supplier Purchases
  const supplierPurchasesSheet = transactions
    .filter((t) => t.transaction_type === 'purchase')
    .map((p) => ({
      'Bill #': p.invoice_number,
      Date: p.transaction_date,
      Time: (p.transaction_time || '').slice(0, 5),
      'Due Date': p.due_date || '',
      Supplier: (p.party_id ? partyMap.get(p.party_id)?.name : null) || '',
      'Total Amount': Number(p.total_amount || 0),
      'Paid Amount': Number(p.paid_amount || 0),
      Remaining: Math.max(0, Number(p.total_amount || 0) - Number(p.paid_amount || 0)),
      Status: p.status,
      Description: p.notes || '',
    }));

  // 10. Expenses
  const expensesSheet = expenses.map((e) => ({
    Date: e.expense_date,
    Time: (e.expense_time || '').slice(0, 5),
    Category: expCatMap.get(e.category_id) || 'Expense',
    Amount: Number(e.amount || 0),
    Method: e.payment_method,
    Description: e.description || '',
  }));

  // 11. Sales Returns & 12. Supplier Returns
  const salesReturnsSheet = salesReturns.map((r) => ({
    'Return #': r.returnNumber,
    Date: r.returnDate,
    Time: r.returnTime,
    Customer: r.customerName,
    'Orig Bill #': r.originalBillNumber,
    Product: productMap.get(r.productId)?.name || '',
    'Batch #': r.batchNumber,
    'Returned Qty': r.returnedQty,
    'Refund Amount': r.refundAmount,
    Method: r.refundMethod,
    Reason: r.returnReason,
    Description: r.description,
  }));

  const supplierReturnsSheet = supplierReturns.map((r) => ({
    'Return #': r.returnNumber,
    Date: r.returnDate,
    Time: r.returnTime,
    Supplier: r.supplierName,
    'Orig Bill #': r.originalBillNumber,
    Product: productMap.get(r.productId)?.name || '',
    'Batch #': r.batchNumber,
    'Returned Qty': r.returnedQty,
    'Return Amount': r.returnAmount,
    Adjustment: r.paymentAdjustment,
    Reason: r.returnReason,
    Description: r.description,
  }));

  // 13. Demand Records
  const demandSheet = products
    .filter((p) => p.is_out_of_stock || p.is_low_stock)
    .map((p) => ({
      Product: p.name,
      Unit: p.base_unit_short_name || p.base_unit_name,
      'Current Stock': Number(p.current_stock || 0),
      'Min Alert Level': Number(p.minimum_stock || 0),
      Status: p.is_out_of_stock ? 'OUT OF STOCK' : 'LOW STOCK',
    }));

  // 14. Profit & Loss
  const profit = computeProfitSummary({
    sales: postedTx.filter((t) => t.transaction_type === 'sale'),
    saleItems: txItems,
    expenses,
    creditPayments: payments.filter((p) => p.payment_type === 'received' && p.status === 'active'),
    products,
    units,
    conversions,
    fifoItemCosts: fifo.itemCostsById,
    salesReturns,
  });

  const pnlSheet = [
    { Metric: 'Total Sales (Cash + Credit)', Amount: Number(profit.totalSales.toFixed(2)) },
    { Metric: 'Cash Sales', Amount: Number(profit.cashSales.toFixed(2)) },
    { Metric: 'Credit Sales', Amount: Number(profit.creditSales.toFixed(2)) },
    { Metric: 'Total Cash Received (Sales + Credit Collections)', Amount: Number(profit.totalCashReceived.toFixed(2)) },
    { Metric: 'Sales Returns Revenue Reversed', Amount: Number(profit.salesReturnsRevenue.toFixed(2)) },
    { Metric: 'Total Billed FIFO COGS', Amount: Number(profit.cogs.toFixed(2)) },
    { Metric: 'Realized FIFO COGS (Cash-Basis)', Amount: Number(profit.realizedCogs.toFixed(2)) },
    { Metric: 'Realized Gross Profit', Amount: Number(profit.realizedGrossProfit.toFixed(2)) },
    { Metric: 'Total Expenses', Amount: Number(profit.expenses.toFixed(2)) },
    { Metric: 'Net Cash-Basis Profit', Amount: Number(profit.netProfit.toFixed(2)) },
    { Metric: 'Accrual Net Profit (Reference)', Amount: Number(profit.accrualNetProfit.toFixed(2)) },
  ];

  const wb = XLSX.utils.book_new();
  const addSheet = (name: string, rows: Array<Record<string, unknown>>) => {
    const safeRows = rows.length > 0 ? rows : [{ Info: 'No records' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  };

  addSheet('Inventory', inventorySheet);
  addSheet('Stock Purchase Batches', batchesSheet);
  addSheet('Cash Sales', cashSalesSheet);
  addSheet('Credit Sales', creditSalesSheet);
  addSheet('Customer Payments', customerPaymentsSheet);
  addSheet('Customer Ledgers', customerLedgersSheet);
  addSheet('Supplier Purchases', supplierPurchasesSheet);
  addSheet('Supplier Payments', supplierPaymentsSheet);
  addSheet('Supplier Ledgers', supplierLedgersSheet);
  addSheet('Expenses', expensesSheet);
  addSheet('Sales Returns', salesReturnsSheet);
  addSheet('Supplier Returns', supplierReturnsSheet);
  addSheet('Demand Records', demandSheet);
  addSheet('Profit & Loss', pnlSheet);

  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;

  return {
    workbook: wb,
    buffer,
    counts: {
      products: products.length,
      sales: allSales.length,
      purchases: supplierPurchasesSheet.length,
      payments: payments.length,
      expenses: expenses.length,
      stockMovements: movements.length,
      ledgerEntries: ledgerEntries.length,
      cashAdjustments: cashAdjustments.length,
      attachments: 0,
    },
  };
}

export async function createAndStoreMonthlyBackup(
  shopId: string,
  targetDate = new Date(),
  downloadFile = true
): Promise<BackupHistoryEntry> {
  const fileName = formatBackupFileName(targetDate);
  const filePath = `${shopId}/backups/${fileName}`;
  const { buffer } = await buildShopExcelWorkbook(shopId);

  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  if (downloadFile) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  let storedInCloud = false;
  try {
    const { error } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(filePath, blob, {
      upsert: true,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    if (!error) storedInCloud = true;
  } catch {
    storedInCloud = false;
  }

  const entry: BackupHistoryEntry = {
    fileName,
    filePath,
    createdAt: new Date().toISOString(),
    monthLabel: `${MONTH_NAMES[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
    storedInCloud,
  };
  saveLocalBackupHistory(shopId, entry);
  return entry;
}

export async function downloadStoredBackup(entry: BackupHistoryEntry): Promise<void> {
  if (entry.storedInCloud) {
    const url = await getAttachmentSignedUrl(entry.filePath, 600);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
  }
  // Fallback: regenerate from current DB if cloud URL unavailable
  const shopId = entry.filePath.split('/')[0];
  await createAndStoreMonthlyBackup(shopId, new Date(entry.createdAt), true);
}

/**
 * Automatically creates last month's backup in persistent cloud storage if not already created.
 */
export async function ensurePreviousMonthBackup(shopId: string): Promise<void> {
  const now = new Date();
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const expectedFile = formatBackupFileName(prevMonthDate);
  const history = getLocalBackupHistory(shopId);
  if (history.some((h) => h.fileName === expectedFile)) return;

  try {
    const { data: files } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .list(`${shopId}/backups`);
    if (files?.some((f) => f.name === expectedFile)) {
      saveLocalBackupHistory(shopId, {
        fileName: expectedFile,
        filePath: `${shopId}/backups/${expectedFile}`,
        createdAt: new Date().toISOString(),
        monthLabel: `${MONTH_NAMES[prevMonthDate.getMonth()]} ${prevMonthDate.getFullYear()}`,
        storedInCloud: true,
      });
      return;
    }
    await createAndStoreMonthlyBackup(shopId, prevMonthDate, false);
  } catch {
    // Non-blocking background check
  }
}

/**
 * Safely resets transactional data ONLY after explicit backup + confirmation.
 * Preserves shop settings, user accounts, roles, permissions, product definitions,
 * units, customer/supplier parties, and expense categories.
 */
export async function resetTransactionalDataSafely(shopId: string): Promise<void> {
  const { data: txRows } = await supabase
    .from('business_transactions')
    .select('id')
    .eq('shop_id', shopId);
  const txIds = (txRows ?? []).map((t) => t.id);

  // 1. Delete attachments metadata
  await supabase.from('transaction_attachments').delete().eq('shop_id', shopId);
  // 2. Delete ledger entries & stock movements
  await supabase.from('party_ledger_entries').delete().eq('shop_id', shopId);
  await supabase.from('stock_movements').delete().eq('shop_id', shopId);
  // 3. Delete payments, expenses, and cash book adjustments
  await supabase.from('payments').delete().eq('shop_id', shopId);
  await supabase.from('expenses').delete().eq('shop_id', shopId);
  await supabase.from('cash_book_adjustments').delete().eq('shop_id', shopId);
  // 4. Delete transaction items & business transactions
  if (txIds.length > 0) {
    await supabase.from('transaction_items').delete().in('transaction_id', txIds);
  }
  await supabase.from('business_transactions').delete().eq('shop_id', shopId);
  // 5. Reset invoice counters & product opening_stock to 0 while keeping product definitions
  await supabase.from('invoice_number_counters').delete().eq('shop_id', shopId);
  await supabase
    .from('products')
    .update({ opening_stock: 0, demand_qty: 0 })
    .eq('shop_id', shopId);
  await supabase
    .from('parties')
    .update({ opening_balance: 0 })
    .eq('shop_id', shopId);
}

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createAndStoreMonthlyBackup,
  downloadStoredBackup,
  ensurePreviousMonthBackup,
  fetchBackupCounts,
  formatBackupFileName,
  getLocalBackupHistory,
  resetTransactionalDataSafely,
  type BackupHistoryEntry,
  type BackupSummaryCounts,
} from '../lib/excelBackupUtils';
import { formatDateDisplay } from '../lib/format';
import { ATTACHMENTS_BUCKET, supabase } from '../lib/supabase';

export const BackupPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [counts, setCounts] = useState<BackupSummaryCounts | null>(null);
  const [history, setHistory] = useState<BackupHistoryEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Safe Reset State (requires backup first + explicit CONFIRM RESET text)
  const [backupCompletedForReset, setBackupCompletedForReset] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  const loadStatus = async () => {
    if (!shop || !isOwner) return;
    const [c, cloudList] = await Promise.all([
      fetchBackupCounts(shop.id),
      supabase.storage.from(ATTACHMENTS_BUCKET).list(`${shop.id}/backups`),
    ]);
    setCounts(c);

    const localHist = getLocalBackupHistory(shop.id);
    const merged = [...localHist];
    for (const file of cloudList.data ?? []) {
      if (!file.name.endsWith('.xlsx')) continue;
      if (!merged.some((m) => m.fileName === file.name)) {
        merged.push({
          fileName: file.name,
          filePath: `${shop.id}/backups/${file.name}`,
          createdAt: file.created_at || new Date().toISOString(),
          monthLabel: file.name.replace('SA_Sons_Backup_', '').replace('.xlsx', '').replace('_', ' '),
          storedInCloud: true,
        });
      }
    }
    setHistory(merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  };

  useEffect(() => {
    if (shop && isOwner) {
      void ensurePreviousMonthBackup(shop.id).then(() => loadStatus());
    }
  }, [shop?.id, isOwner]);

  if (!isOwner) {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-6">
        Monthly Excel Backups &amp; Data Recovery are restricted to the shop owner.
      </div>
    );
  }

  const handleManualBackup = async (markForReset = false) => {
    if (!shop) return;
    setBusy(true);
    setFeedback(null);
    try {
      const entry = await createAndStoreMonthlyBackup(shop.id, new Date(), true);
      if (markForReset) setBackupCompletedForReset(true);
      await loadStatus();
      setFeedback({
        type: 'success',
        text: `Excel backup "${entry.fileName}" downloaded${
          entry.storedInCloud ? ' and saved permanently to cloud storage' : ''
        }.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate Excel backup.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSafeReset = async () => {
    if (!shop || !backupCompletedForReset || confirmText.trim() !== 'CONFIRM RESET') return;
    setResetting(true);
    setFeedback(null);
    try {
      await resetTransactionalDataSafely(shop.id);
      setConfirmText('');
      setBackupCompletedForReset(false);
      await loadStatus();
      setFeedback({
        type: 'success',
        text: 'Transactional records reset safely. Shop settings, user accounts, roles, products, and parties were preserved.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Reset failed.',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-gold-600" />
            Monthly Excel Backup &amp; Recovery
          </h1>
          <p className="text-sm text-slate-600">
            14-sheet complete shop workbook with automatic monthly archiving and safe data reset.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleManualBackup(false)}
          className="inline-flex items-center gap-2 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer disabled:opacity-60"
        >
          <DatabaseBackup className="w-4 h-4 text-gold-400" />
          {busy ? 'Generating Excel...' : `Generate ${formatBackupFileName()}`}
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Included Sheets Info */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-navy-900">14 Sheets Included in Every Excel Workbook</h2>
          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
            Auto Monthly Backup Active
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
          {[
            '1. Inventory',
            '2. Stock Batches',
            '3. Cash Sales',
            '4. Credit Sales',
            '5. Customer Payments',
            '6. Customer Ledgers',
            '7. Supplier Purchases',
            '8. Supplier Payments',
            '9. Supplier Ledgers',
            '10. Expenses',
            '11. Sales Returns',
            '12. Supplier Returns',
            '13. Demand Records',
            '14. Profit & Loss',
          ].map((s) => (
            <div
              key={s}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-navy-900"
            >
              {s}
            </div>
          ))}
        </div>
      </div>

      {/* Backup History */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-bold text-navy-900">Backup History</h2>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="text-xs font-semibold text-navy-800 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Backup File</th>
                <th className="px-4 py-3">Month</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Storage</th>
                <th className="px-4 py-3 text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No backups generated yet. Click &quot;Generate&quot; above to create your first Excel backup.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.fileName} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-bold text-navy-900">{h.fileName}</td>
                    <td className="px-4 py-3">{h.monthLabel}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDateDisplay(h.createdAt.slice(0, 10))}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          h.storedInCloud
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {h.storedInCloud ? 'Cloud Storage' : 'On-Demand Export'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void downloadStoredBackup(h)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-gold-400" />
                        Download
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Safe Data Reset & Recovery */}
      <div className="bg-white rounded-xl border-2 border-red-200 p-5 shadow-xs space-y-4">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-red-800">
              Safe Transaction Data Reset (Backup Required First)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Never deletes shop settings, user accounts, staff roles &amp; permissions, product definitions, units, or customer/supplier profiles. Only clears transactional entries after you download a complete Excel backup and confirm below.
            </p>
          </div>
        </div>

        {counts && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-red-50/60 border border-red-100 rounded-xl p-3.5 text-xs">
            <div>Sales Bills: <strong>{counts.sales}</strong></div>
            <div>Purchase Bills: <strong>{counts.purchases}</strong></div>
            <div>Payments: <strong>{counts.payments}</strong></div>
            <div>Expenses: <strong>{counts.expenses}</strong></div>
            <div>Stock Movements: <strong>{counts.stockMovements}</strong></div>
            <div>Ledger Entries: <strong>{counts.ledgerEntries}</strong></div>
            <div>Cash Adjustments: <strong>{counts.cashAdjustments}</strong></div>
            <div>Attachments: <strong>{counts.attachments}</strong></div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleManualBackup(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold cursor-pointer"
          >
            <Download className="w-4 h-4 text-gold-400" />
            Step 1: Download Full Excel Backup
          </button>

          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            disabled={!backupCompletedForReset}
            placeholder='Step 2: Type "CONFIRM RESET"'
            className="px-3 py-2 border border-slate-300 rounded-lg text-xs disabled:bg-slate-100"
          />

          <button
            type="button"
            disabled={!backupCompletedForReset || confirmText.trim() !== 'CONFIRM RESET' || resetting}
            onClick={() => void handleSafeReset()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <AlertTriangle className="w-4 h-4" />
            {resetting ? 'Resetting...' : 'Step 3: Confirm Data Reset'}
          </button>
        </div>
      </div>
    </div>
  );
};

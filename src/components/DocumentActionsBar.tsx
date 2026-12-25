import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  ImageDown,
  MessageCircle,
  Paperclip,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildWhatsAppShareUrl,
  exportElementToImage,
  exportElementToImageBlob,
  exportElementToPdf,
  formatWhatsAppDisplay,
  normalizeWhatsAppDigits,
} from '../lib/exportUtils';
import { getAttachmentSignedUrl, supabase } from '../lib/supabase';

interface DocumentActionsBarProps {
  targetRef: React.RefObject<HTMLElement | null>;
  fileName: string;
  whatsAppMessage: string;
  recipientName?: string | null;
  recipientPhone?: string | null;
  onBeforeExport?: () => void;
  attachmentRecordType?: 'transaction' | 'payment' | 'expense';
  attachmentRecordId?: string | null;
  directAttachmentPaths?: string[];
}

interface AttachmentSource {
  fileName: string;
  filePath: string;
  mimeType: string;
}

/**
 * Reusable Print, PDF, Picture (PNG), and Contact-Verified WhatsApp Sharing Bar.
 * Bundles the generated bill image together with any uploaded attachments on that bill/receipt.
 */
export const DocumentActionsBar: React.FC<DocumentActionsBarProps> = ({
  targetRef,
  fileName,
  whatsAppMessage,
  recipientName,
  recipientPhone,
  onBeforeExport,
  attachmentRecordType,
  attachmentRecordId,
  directAttachmentPaths,
}) => {
  const { shop } = useAuth();
  const [busy, setBusy] = useState<'pdf' | 'img' | null>(null);
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [waBusy, setWaBusy] = useState<'open' | 'share' | 'download' | 'copy' | null>(null);
  const [waStatus, setWaStatus] = useState<string | null>(null);
  const [waError, setWaError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [attachmentNames, setAttachmentNames] = useState<string[]>([]);
  const [attachmentWarn, setAttachmentWarn] = useState<string | null>(null);
  const cachedBlobRef = useRef<Blob | null>(null);
  const cachedAttachmentFilesRef = useRef<File[]>([]);

  const normalizedDigits = useMemo(() => normalizeWhatsAppDigits(verifiedPhone), [verifiedPhone]);
  const displayPhone = useMemo(() => formatWhatsAppDisplay(verifiedPhone), [verifiedPhone]);
  const isPhoneValid = normalizedDigits.length >= 10;

  const canTryNativeFileShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const pngFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;

  const handlePrint = () => {
    onBeforeExport?.();
    setTimeout(() => window.print(), 50);
  };

  const handlePdf = async () => {
    if (!targetRef.current) return;
    onBeforeExport?.();
    setBusy('pdf');
    setErrorMsg(null);
    try {
      await exportElementToPdf(targetRef.current, fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setBusy(null);
    }
  };

  const handleImage = async () => {
    if (!targetRef.current) return;
    onBeforeExport?.();
    setBusy('img');
    setErrorMsg(null);
    try {
      await exportElementToImage(targetRef.current, fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Picture export failed');
    } finally {
      setBusy(null);
    }
  };

  const generateBillBlob = async (): Promise<Blob | null> => {
    if (cachedBlobRef.current) return cachedBlobRef.current;
    if (!targetRef.current) return null;
    onBeforeExport?.();
    const blob = await exportElementToImageBlob(targetRef.current);
    if (blob) {
      cachedBlobRef.current = blob;
    }
    return blob;
  };

  const loadUploadedAttachmentFiles = async (): Promise<File[]> => {
    const sources: AttachmentSource[] = [];

    if (attachmentRecordType && attachmentRecordId && shop?.id) {
      const col =
        attachmentRecordType === 'transaction'
          ? 'transaction_id'
          : attachmentRecordType === 'payment'
          ? 'payment_id'
          : 'expense_id';
      const { data } = await supabase
        .from('transaction_attachments')
        .select('file_name, file_path, mime_type')
        .eq('shop_id', shop.id)
        .eq(col, attachmentRecordId)
        .order('created_at', { ascending: true });

      for (const row of data ?? []) {
        sources.push({
          fileName: row.file_name,
          filePath: row.file_path,
          mimeType: row.mime_type || 'application/octet-stream',
        });
      }
    }

    for (const path of directAttachmentPaths ?? []) {
      if (!path) continue;
      if (sources.some((s) => s.filePath === path)) continue;
      const rawName = path.split('/').pop() || 'attachment';
      const cleanName = rawName.replace(/^\d+-\d*-/, '') || rawName;
      sources.push({
        fileName: cleanName,
        filePath: path,
        mimeType: cleanName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
      });
    }

    if (sources.length === 0) {
      cachedAttachmentFilesRef.current = [];
      setAttachmentNames([]);
      setAttachmentWarn(null);
      return [];
    }

    const loadedFiles: File[] = [];
    const failedNames: string[] = [];

    for (const src of sources) {
      try {
        const signedUrl = await getAttachmentSignedUrl(src.filePath, 600);
        if (!signedUrl) {
          failedNames.push(src.fileName);
          continue;
        }
        const res = await fetch(signedUrl);
        if (!res.ok) {
          failedNames.push(src.fileName);
          continue;
        }
        const blob = await res.blob();
        const mime = blob.type || src.mimeType || 'application/octet-stream';
        loadedFiles.push(new File([blob], src.fileName, { type: mime }));
      } catch {
        failedNames.push(src.fileName);
      }
    }

    cachedAttachmentFilesRef.current = loadedFiles;
    setAttachmentNames(loadedFiles.map((f) => f.name));
    setAttachmentWarn(
      failedNames.length > 0
        ? `Could not load ${failedNames.length} attachment(s): ${failedNames.join(', ')}`
        : null
    );
    return loadedFiles;
  };

  const openWhatsAppPrompt = () => {
    cachedBlobRef.current = null;
    cachedAttachmentFilesRef.current = [];
    setAttachmentNames([]);
    setAttachmentWarn(null);
    setVerifiedPhone(recipientPhone?.trim() || '');
    setWaStatus(null);
    setWaError(null);
    setWaBusy(null);
    setWaModalOpen(true);

    // Pre-generate bill image and fetch any uploaded attachments so sharing is ready immediately
    void generateBillBlob().catch(() => {});
    if (
      (attachmentRecordType && attachmentRecordId && shop?.id) ||
      (directAttachmentPaths && directAttachmentPaths.length > 0)
    ) {
      setLoadingAttachments(true);
      void loadUploadedAttachmentFiles().finally(() => setLoadingAttachments(false));
    }
  };

  const triggerFileDownload = (blob: Blob, downloadName: string) => {
    const urlObj = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = urlObj;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(urlObj);
  };

  const downloadAllFiles = async (billBlob: Blob | null, attFiles: File[]): Promise<number> => {
    const queue: Array<{ blob: Blob; name: string }> = [];
    if (billBlob) queue.push({ blob: billBlob, name: pngFileName });
    for (const f of attFiles) {
      queue.push({ blob: f, name: f.name });
    }
    for (let i = 0; i < queue.length; i++) {
      triggerFileDownload(queue[i].blob, queue[i].name);
      if (i < queue.length - 1) {
        await new Promise((r) => setTimeout(r, 140));
      }
    }
    return queue.length;
  };

  const getAllBundleFiles = async (): Promise<{ billBlob: Blob | null; files: File[] }> => {
    const billBlob = await generateBillBlob();
    let attFiles = cachedAttachmentFilesRef.current;
    if (
      attFiles.length === 0 &&
      attachmentNames.length === 0 &&
      ((attachmentRecordType && attachmentRecordId && shop?.id) ||
        (directAttachmentPaths && directAttachmentPaths.length > 0))
    ) {
      attFiles = await loadUploadedAttachmentFiles();
    }
    const files: File[] = [];
    if (billBlob) {
      files.push(new File([billBlob], pngFileName, { type: 'image/png' }));
    }
    files.push(...attFiles);
    return { billBlob, files };
  };

  const handleOpenWaChat = async () => {
    if (!isPhoneValid) {
      setWaError('Please enter a valid WhatsApp phone number (at least 10 digits) before opening WhatsApp.');
      setWaStatus(null);
      return;
    }
    setWaError(null);
    setWaStatus(null);
    const url = buildWhatsAppShareUrl(normalizedDigits, whatsAppMessage);

    // If bill image & attachments are already cached, download + open wa.me synchronously inside click gesture
    if (cachedBlobRef.current && !loadingAttachments) {
      const attFiles = cachedAttachmentFilesRef.current;
      triggerFileDownload(cachedBlobRef.current, pngFileName);
      attFiles.forEach((f, idx) => {
        setTimeout(() => triggerFileDownload(f, f.name), (idx + 1) * 140);
      });
      window.open(url, '_blank', 'noopener,noreferrer');
      const totalFiles = 1 + attFiles.length;
      setWaStatus(
        `Saved ${totalFiles} file${totalFiles === 1 ? '' : 's'} (bill image${
          attFiles.length > 0 ? ` + ${attFiles.length} attachment(s)` : ''
        }) and opened WhatsApp chat for ${displayPhone}. Attach them directly in that chat.`
      );
      return;
    }

    setWaBusy('open');
    try {
      const { billBlob, files } = await getAllBundleFiles();
      const attFiles = files.slice(billBlob ? 1 : 0);
      const count = await downloadAllFiles(billBlob, attFiles);
      window.open(url, '_blank', 'noopener,noreferrer');
      setWaStatus(
        count > 0
          ? `Saved ${count} file${count === 1 ? '' : 's'} and opened WhatsApp chat for ${displayPhone}. Attach them directly in that chat.`
          : `Opened WhatsApp chat for ${displayPhone}.`
      );
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
      setWaStatus(`Opened WhatsApp chat for ${displayPhone}.`);
    } finally {
      setWaBusy(null);
    }
  };

  const handleDownloadWaBundle = async () => {
    setWaError(null);
    setWaStatus(null);
    setWaBusy('download');
    try {
      const { billBlob, files } = await getAllBundleFiles();
      if (files.length === 0) {
        setWaError('Could not generate bill image.');
        return;
      }
      const attFiles = files.slice(billBlob ? 1 : 0);
      const count = await downloadAllFiles(billBlob, attFiles);
      setWaStatus(
        `Downloaded ${count} file${count === 1 ? '' : 's'} (${pngFileName}${
          attFiles.length > 0 ? ` + ${attFiles.length} attachment(s)` : ''
        }). Tap Open Chat (wa.me) to send to ${displayPhone || 'the recipient'}.`
      );
    } catch (err) {
      setWaError(err instanceof Error ? err.message : 'Failed to generate bill files.');
    } finally {
      setWaBusy(null);
    }
  };

  const handleCopyWaImage = async () => {
    setWaError(null);
    setWaStatus(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard?.write ||
      typeof ClipboardItem === 'undefined'
    ) {
      setWaError('Copy Image is not supported in this browser — use Download All instead.');
      return;
    }
    setWaBusy('copy');
    try {
      const blob = await generateBillBlob();
      if (!blob) {
        setWaError('Could not generate bill image.');
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setWaStatus(
        `Bill image copied! Paste it into the WhatsApp chat${displayPhone ? ` for ${displayPhone}` : ''}.`
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setWaError('Clipboard permission denied — use Download All instead.');
      } else {
        setWaError('Could not copy image in this browser — use Download All instead.');
      }
    } finally {
      setWaBusy(null);
    }
  };

  const handleNativeShare = async () => {
    if (!isPhoneValid) {
      setWaError('Please enter a valid WhatsApp phone number (at least 10 digits) before sharing.');
      setWaStatus(null);
      return;
    }
    setWaError(null);
    setWaStatus(null);
    setWaBusy('share');

    try {
      const { billBlob, files } = await getAllBundleFiles();

      if (
        files.length > 0 &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function'
      ) {
        if (navigator.canShare({ files })) {
          await navigator.share({
            files,
            title: pngFileName,
            text: whatsAppMessage,
          });
          setWaStatus(
            `Shared ${files.length} file${files.length === 1 ? '' : 's'} (bill${
              files.length > 1 ? ' + attachments' : ''
            }). Select ${displayPhone} in WhatsApp.`
          );
          return;
        }

        // Some mobile browsers cannot share mixed PDF + Image together; share all images and download non-images
        const imageFiles = files.filter((f) => f.type.startsWith('image/'));
        const nonImageFiles = files.filter((f) => !f.type.startsWith('image/'));
        if (imageFiles.length > 0 && navigator.canShare({ files: imageFiles })) {
          for (const extra of nonImageFiles) {
            triggerFileDownload(extra, extra.name);
          }
          await navigator.share({
            files: imageFiles,
            title: pngFileName,
            text: whatsAppMessage,
          });
          setWaStatus(
            `Shared ${imageFiles.length} image(s) to share sheet${
              nonImageFiles.length > 0 ? ` and downloaded ${nonImageFiles.length} PDF/file(s)` : ''
            }. Select ${displayPhone} in WhatsApp.`
          );
          return;
        }
      }

      const attFiles = files.slice(billBlob ? 1 : 0);
      const count = await downloadAllFiles(billBlob, attFiles);
      const url = buildWhatsAppShareUrl(normalizedDigits, whatsAppMessage);
      window.open(url, '_blank', 'noopener,noreferrer');
      setWaStatus(
        `Direct file sharing is not supported here. Downloaded ${count} file(s) and opened WhatsApp chat for ${displayPhone}.`
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setWaStatus('Share cancelled. Tap Open Chat (wa.me) to jump directly to this contact.');
        return;
      }
      setWaError(
        err instanceof Error
          ? `${err.message} — tap Open Chat (wa.me) below.`
          : 'Could not open share sheet — tap Open Chat (wa.me) below.'
      );
    } finally {
      setWaBusy(null);
    }
  };

  const totalBundleCount = 1 + attachmentNames.length;

  return (
    <>
      <div className="no-print flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
        >
          <Printer className="w-4 h-4 text-gold-400" />
          Print
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void handlePdf()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-navy-900 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
        >
          <FileDown className="w-4 h-4 text-red-600" />
          {busy === 'pdf' ? 'Exporting...' : 'PDF'}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void handleImage()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-navy-900 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
        >
          <ImageDown className="w-4 h-4 text-navy-800" />
          {busy === 'img' ? 'Saving...' : 'Picture'}
        </button>
        <button
          type="button"
          onClick={openWhatsAppPrompt}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          WhatsApp
        </button>
      </div>

      {errorMsg && (
        <div className="no-print mt-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {errorMsg}
        </div>
      )}

      {waModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-emerald-700 text-white flex items-center justify-between">
              <div className="font-bold flex items-center gap-2 text-sm">
                <MessageCircle className="w-4 h-4" />
                Verify WhatsApp Recipient
              </div>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                className="text-emerald-100 hover:text-white cursor-pointer"
                aria-label="Close WhatsApp modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600">
                Recipient: <strong>{recipientName || 'Customer / Contact'}</strong>. Confirm or enter the WhatsApp number below before opening WhatsApp.
              </p>
              <input
                type="tel"
                value={verifiedPhone}
                onChange={(e) => {
                  setVerifiedPhone(e.target.value);
                  if (waError) setWaError(null);
                }}
                placeholder="Enter WhatsApp number (03XXXXXXXXX or +92...)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />

              {/* Bundle preview: Generated Bill + Uploaded Attachments */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs space-y-1">
                <div className="font-semibold text-navy-900 flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-gold-600" />
                  <span>
                    {loadingAttachments
                      ? 'Loading uploaded attachments...'
                      : `Files Included in Share (${totalBundleCount})`}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 truncate">• {pngFileName} (Generated Bill)</div>
                {attachmentNames.map((name, idx) => (
                  <div key={`${name}-${idx}`} className="text-[11px] text-slate-600 truncate">
                    • {name} (Uploaded Attachment)
                  </div>
                ))}
                {attachmentWarn && (
                  <div className="text-[11px] text-amber-700">{attachmentWarn}</div>
                )}
              </div>

              {isPhoneValid && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs text-emerald-900 space-y-1">
                  <div>
                    Target number: <strong className="font-mono">{displayPhone}</strong>
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    Tap <strong>Open Chat (wa.me)</strong> to download the bill &amp; attachments and open {displayPhone} directly without searching.
                  </div>
                </div>
              )}

              {waError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {waError}
                </div>
              )}

              {waStatus && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{waStatus}</span>
                </div>
              )}

              {/* Image & bundle helper actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={waBusy !== null}
                  onClick={() => void handleDownloadWaBundle()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-navy-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  {waBusy === 'download'
                    ? 'Saving...'
                    : `Download All (${totalBundleCount})`}
                </button>
                <button
                  type="button"
                  disabled={waBusy !== null}
                  onClick={() => void handleCopyWaImage()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-navy-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {waBusy === 'copy' ? 'Copying...' : 'Copy Bill Image'}
                </button>
              </div>

              {/* Primary WhatsApp actions */}
              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setWaModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
                {canTryNativeFileShare && (
                  <button
                    type="button"
                    disabled={waBusy !== null || loadingAttachments}
                    onClick={() => void handleNativeShare()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Share2 className="w-3.5 h-3.5 text-gold-400" />
                    {waBusy === 'share' ? 'Preparing...' : 'Share Image (Choose Chat)'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={waBusy !== null}
                  onClick={() => void handleOpenWaChat()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {waBusy === 'open' ? 'Opening...' : 'Open Chat (wa.me)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

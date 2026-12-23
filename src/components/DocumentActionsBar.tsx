import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  ImageDown,
  MessageCircle,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import {
  buildWhatsAppShareUrl,
  exportElementToImage,
  exportElementToImageBlob,
  exportElementToPdf,
  formatWhatsAppDisplay,
  normalizeWhatsAppDigits,
} from '../lib/exportUtils';

interface DocumentActionsBarProps {
  targetRef: React.RefObject<HTMLElement | null>;
  fileName: string;
  whatsAppMessage: string;
  recipientName?: string | null;
  recipientPhone?: string | null;
  onBeforeExport?: () => void;
}

/**
 * Reusable Print, PDF, Picture (PNG), and Contact-Verified WhatsApp Sharing Bar.
 */
export const DocumentActionsBar: React.FC<DocumentActionsBarProps> = ({
  targetRef,
  fileName,
  whatsAppMessage,
  recipientName,
  recipientPhone,
  onBeforeExport,
}) => {
  const [busy, setBusy] = useState<'pdf' | 'img' | null>(null);
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [waBusy, setWaBusy] = useState<'share' | 'download' | 'copy' | null>(null);
  const [waStatus, setWaStatus] = useState<string | null>(null);
  const [waError, setWaError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const openWhatsAppPrompt = () => {
    setVerifiedPhone(recipientPhone?.trim() || '');
    setWaStatus(null);
    setWaError(null);
    setWaBusy(null);
    setWaModalOpen(true);
  };

  const generateBillBlob = async (): Promise<Blob | null> => {
    if (!targetRef.current) return null;
    onBeforeExport?.();
    return exportElementToImageBlob(targetRef.current);
  };

  const triggerBlobDownload = (blob: Blob) => {
    const urlObj = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = urlObj;
    link.download = pngFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(urlObj);
  };

  const handleOpenWaChat = () => {
    if (!isPhoneValid) {
      setWaError('Please enter a valid WhatsApp phone number (at least 10 digits) first.');
      setWaStatus(null);
      return;
    }
    setWaError(null);
    const url = buildWhatsAppShareUrl(normalizedDigits, whatsAppMessage);
    window.open(url, '_blank', 'noopener,noreferrer');
    setWaStatus(`Opened WhatsApp chat for ${displayPhone}. Attach the downloaded or copied bill image if needed.`);
  };

  const handleDownloadWaImage = async () => {
    setWaError(null);
    setWaStatus(null);
    setWaBusy('download');
    try {
      const blob = await generateBillBlob();
      if (!blob) {
        setWaError('Could not generate bill image.');
        return;
      }
      triggerBlobDownload(blob);
      setWaStatus(`Saved "${pngFileName}". You can attach it directly in WhatsApp${displayPhone ? ` (${displayPhone})` : ''}.`);
    } catch (err) {
      setWaError(err instanceof Error ? err.message : 'Failed to generate bill image.');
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
      setWaError('Copy Image is not supported in this browser — use Download Image instead.');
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
      setWaStatus(`Bill image copied! Paste it into the WhatsApp chat${displayPhone ? ` for ${displayPhone}` : ''}.`);
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setWaError('Clipboard permission denied — use Download Image instead.');
      } else {
        setWaError('Could not copy image in this browser — use Download Image instead.');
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
      const blob = await generateBillBlob();
      if (blob) {
        const file = new File([blob], pngFileName, { type: 'image/png' });
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          await navigator.share({
            files: [file],
            title: pngFileName,
            text: whatsAppMessage,
          });
          setWaStatus(`Share sheet opened. Please select ${displayPhone} in WhatsApp.`);
          return;
        }
        // Fallback when browser does not support sharing image files directly
        triggerBlobDownload(blob);
      }

      const url = buildWhatsAppShareUrl(normalizedDigits, whatsAppMessage);
      window.open(url, '_blank', 'noopener,noreferrer');
      setWaStatus(
        `Direct image sharing is not supported in this browser. Saved "${pngFileName}" and opened WhatsApp chat for ${displayPhone} — attach the image there.`
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        // User dismissed share sheet — stay in modal without redirecting or reloading
        setWaStatus('Share cancelled. You can retry, Download/Copy Image, or tap Open Chat (wa.me).');
        return;
      }
      setWaError(
        err instanceof Error
          ? `${err.message} — use Download Image and Open Chat (wa.me) below.`
          : 'Could not open share sheet — use Download Image and Open Chat (wa.me) below.'
      );
    } finally {
      setWaBusy(null);
    }
  };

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
                Recipient: <strong>{recipientName || 'Customer / Contact'}</strong>. Confirm the WhatsApp number below before sharing.
              </p>
              <input
                type="tel"
                value={verifiedPhone}
                onChange={(e) => {
                  setVerifiedPhone(e.target.value);
                  if (waError) setWaError(null);
                }}
                placeholder="e.g., 03001234567 or +923001234567"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />

              {isPhoneValid && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs text-emerald-900 space-y-1">
                  <div>
                    Target number: <strong className="font-mono">{displayPhone}</strong>
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    {canTryNativeFileShare
                      ? `When the share sheet opens with the bill image, select ${displayPhone} in WhatsApp — or tap Open Chat (wa.me) below to jump straight to this chat.`
                      : `Use Open Chat (wa.me) below to open ${displayPhone} directly, then attach the downloaded or copied bill image.`}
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

              {/* Image helper actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={waBusy !== null}
                  onClick={() => void handleDownloadWaImage()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-navy-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  {waBusy === 'download' ? 'Saving...' : 'Download Image'}
                </button>
                <button
                  type="button"
                  disabled={waBusy !== null}
                  onClick={() => void handleCopyWaImage()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-navy-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {waBusy === 'copy' ? 'Copying...' : 'Copy Image'}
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
                <button
                  type="button"
                  onClick={handleOpenWaChat}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-gold-400" />
                  Open Chat (wa.me)
                </button>
                <button
                  type="button"
                  disabled={waBusy !== null}
                  onClick={() => void handleNativeShare()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  {waBusy === 'share' ? 'Preparing...' : 'Share Image'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

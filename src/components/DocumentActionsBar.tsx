import React, { useState } from 'react';
import { FileDown, ImageDown, MessageCircle, Printer, X } from 'lucide-react';
import {
  buildWhatsAppShareUrl,
  exportElementToImage,
  exportElementToImageBlob,
  exportElementToPdf,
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
    setWaModalOpen(true);
  };

  const confirmWhatsAppSend = async () => {
    const digits = normalizeWhatsAppDigits(verifiedPhone);
    if (digits.length < 10) {
      setErrorMsg('Please enter a valid WhatsApp phone number (at least 10 digits) before sharing.');
      return;
    }
    setErrorMsg(null);
    setWaModalOpen(false);

    if (targetRef.current) {
      try {
        const blob = await exportElementToImageBlob(targetRef.current);
        if (blob) {
          const pngName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
          const file = new File([blob], pngName, { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: pngName,
              text: whatsAppMessage,
            });
            return;
          }
          // Fallback: download the bill image so user can attach it in WhatsApp chat
          const urlObj = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = urlObj;
          link.download = pngName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(urlObj);
        }
      } catch {
        // Ignore share cancellation and proceed to WhatsApp link
      }
    }

    const url = buildWhatsAppShareUrl(digits, whatsAppMessage);
    window.open(url, '_blank', 'noopener,noreferrer');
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
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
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
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600">
                Recipient: <strong>{recipientName || 'Customer / Contact'}</strong>. Confirm the WhatsApp number below before opening WhatsApp.
              </p>
              <input
                type="text"
                value={verifiedPhone}
                onChange={(e) => setVerifiedPhone(e.target.value)}
                placeholder="e.g., 03001234567 or +923001234567"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWaModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void confirmWhatsAppSend()}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Open WhatsApp
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

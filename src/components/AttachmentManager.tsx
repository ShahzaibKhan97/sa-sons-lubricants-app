import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ATTACHMENTS_BUCKET, getAttachmentSignedUrl, supabase } from '../lib/supabase';
import type { Tables } from '../types/database';
import {
  compressImageIfNeeded,
  formatFileSize,
  resolveUploadMimeType,
  validateAttachmentFile,
} from './PendingFilePicker';

type AttachmentRow = Tables<'transaction_attachments'>;

interface AttachmentManagerProps {
  recordType: 'transaction' | 'payment' | 'expense';
  recordId: string;
  attachmentType:
    | 'purchase_bill'
    | 'sale_bill'
    | 'payment_screenshot'
    | 'payment_receipt'
    | 'expense_receipt'
    | 'other';
  folder: 'sales' | 'purchases' | 'payments' | 'expenses' | 'other';
  onChanged?: () => void;
}

export const AttachmentManager: React.FC<AttachmentManagerProps> = ({
  recordType,
  recordId,
  attachmentType,
  folder,
  onChanged,
}) => {
  const { shop, user, isOwner } = useAuth();
  const [attachments, setAttachments] = useState<AttachmentRow[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const loadAttachments = async () => {
    if (!shop || !recordId) return;
    const col =
      recordType === 'transaction'
        ? 'transaction_id'
        : recordType === 'payment'
        ? 'payment_id'
        : 'expense_id';

    const { data, error: fetchErr } = await supabase
      .from('transaction_attachments')
      .select('*')
      .eq('shop_id', shop.id)
      .eq(col, recordId)
      .order('created_at', { ascending: false });

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setAttachments(data ?? []);
    }
  };

  useEffect(() => {
    void loadAttachments();
  }, [shop?.id, recordId, recordType]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const input = e.target;
    const files = Array.from(input.files ?? []);
    if (files.length === 0 || !shop) {
      input.value = '';
      return;
    }

    setUploading(true);
    setError(null);
    setSuccessMsg(null);
    let uploadedCount = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const rawFile = files[i];
        setProgressText(`Uploading ${i + 1}/${files.length}...`);

        const validationErr = validateAttachmentFile(rawFile);
        if (validationErr) {
          errors.push(validationErr);
          continue;
        }

        const file = await compressImageIfNeeded(rawFile);
        const mime = resolveUploadMimeType(file);
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const filePath = `${shop.id}/${folder}/${recordId}/${Date.now()}-${i}-${safeName}`;

        const { error: uploadErr } = await supabase.storage
          .from(ATTACHMENTS_BUCKET)
          .upload(filePath, file, { upsert: false, contentType: mime });

        if (uploadErr) {
          errors.push(`${file.name}: ${uploadErr.message}`);
          continue;
        }

        const { error: insertErr } = await supabase.from('transaction_attachments').insert({
          shop_id: shop.id,
          transaction_id: recordType === 'transaction' ? recordId : null,
          payment_id: recordType === 'payment' ? recordId : null,
          expense_id: recordType === 'expense' ? recordId : null,
          attachment_type: attachmentType,
          file_name: file.name,
          file_path: filePath,
          mime_type: mime,
          file_size: file.size,
          uploaded_by: user?.id ?? null,
        });

        if (insertErr) {
          await supabase.storage.from(ATTACHMENTS_BUCKET).remove([filePath]);
          errors.push(`${file.name}: ${insertErr.message}`);
          continue;
        }

        uploadedCount++;
      }

      if (uploadedCount > 0) {
        setSuccessMsg(
          `Uploaded ${uploadedCount} file${uploadedCount === 1 ? '' : 's'} permanently.`
        );
      }
      if (errors.length > 0) {
        setError(errors.join(' | '));
      }

      await loadAttachments();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed unexpectedly.');
    } finally {
      setUploading(false);
      setProgressText(null);
      input.value = '';
    }
  };

  const handleOpen = async (att: AttachmentRow) => {
    setError(null);
    const url = await getAttachmentSignedUrl(att.file_path, 600);
    if (!url) {
      setError('Could not generate private signed URL.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDownload = async (att: AttachmentRow) => {
    setError(null);
    const url = await getAttachmentSignedUrl(att.file_path, 600);
    if (!url) {
      setError('Could not generate download link.');
      return;
    }
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = att.file_name || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objUrl);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDelete = async (att: AttachmentRow) => {
    if (!isOwner) return;
    if (!window.confirm(`Delete attachment "${att.file_name}"?`)) return;
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove([att.file_path]);
    const { error: delErr } = await supabase
      .from('transaction_attachments')
      .delete()
      .eq('id', att.id);
    if (delErr) {
      setError(delErr.message);
    } else {
      setSuccessMsg(`Deleted "${att.file_name}".`);
      await loadAttachments();
      onChanged?.();
    }
  };

  return (
    <div
      className="no-print border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-navy-900 flex items-center gap-1.5 uppercase tracking-wide">
          <Paperclip className="w-3.5 h-3.5 text-gold-600" />
          Original Bill Attachments ({attachments.length})
        </span>
        <div className="flex flex-wrap gap-2">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            disabled={uploading}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => void handleUpload(e)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              cameraInputRef.current?.click();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs font-bold select-none ${
              uploading ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            {progressText ?? 'Camera'}
          </button>

          <input
            ref={galleryInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.pdf"
            className="sr-only"
            tabIndex={-1}
            disabled={uploading}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => void handleUpload(e)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              galleryInputRef.current?.click();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold select-none ${
              uploading ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <Upload className="w-3.5 h-3.5 text-gold-400" />
            {progressText ?? 'Upload Image / PDF'}
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
          {error}
        </div>
      )}

      {attachments.length === 0 ? (
        <p className="text-xs text-slate-500">
          No attachments uploaded yet. Capture a photo or upload image/PDF invoices.
        </p>
      ) : (
        <div className="space-y-1.5">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
            >
              <button
                type="button"
                onClick={() => void handleOpen(att)}
                className="flex items-center gap-1.5 text-navy-800 hover:underline font-medium truncate cursor-pointer"
                title="View attachment"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{att.file_name}</span>
                {att.file_size ? (
                  <span className="text-[10px] text-slate-400 shrink-0">
                    ({formatFileSize(att.file_size)})
                  </span>
                ) : null}
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownload(att)}
                  className="text-navy-700 hover:text-navy-950 cursor-pointer"
                  title="Download attachment"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(att)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    title="Delete attachment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

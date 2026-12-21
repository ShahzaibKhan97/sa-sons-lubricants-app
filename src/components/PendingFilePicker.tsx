import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, FileText, Paperclip, Trash2, Upload } from 'lucide-react';
import { ATTACHMENTS_BUCKET, supabase } from '../lib/supabase';

export const MAX_ATTACHMENT_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_IMAGE_DIMENSION = 1600;
const COMPRESS_SIZE_THRESHOLD = 350 * 1024; // 350 KB
const COMPRESS_JPEG_QUALITY = 0.78;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

export function resolveUploadMimeType(file: File): string {
  const raw = (file.type || '').toLowerCase().trim();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (raw) return raw;

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'heif') return 'image/heif';
  if (ext === 'pdf') return 'application/pdf';
  return 'application/octet-stream';
}

export function validateAttachmentFile(file: File, imagesOnly = false): string | null {
  const mime = resolveUploadMimeType(file);
  if (imagesOnly) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(mime)) {
      return `"${file.name}" must be a JPEG, PNG, WebP, or HEIC image.`;
    }
  } else if (!ALLOWED_MIME_TYPES.has(mime) && !mime.startsWith('image/')) {
    return `"${file.name}" is not supported. Upload JPEG, PNG, WebP, HEIC images or PDF files.`;
  }

  if (file.size <= 0) {
    return `"${file.name}" appears to be empty.`;
  }
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return `"${file.name}" exceeds the 15 MB size limit.`;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Computes scaled width/height fitting within `maxDim` while preserving aspect ratio.
 */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxDim = MAX_IMAGE_DIMENSION
): { width: number; height: number; resized: boolean } {
  if (width <= 0 || height <= 0) {
    return { width, height, resized: false };
  }
  const largest = Math.max(width, height);
  if (largest <= maxDim) {
    return { width, height, resized: false };
  }
  const scale = maxDim / largest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/**
 * Safely compresses/resizes large camera or gallery images (JPEG/PNG/WebP) to reduce
 * memory usage on mobile Chrome and speed up Supabase Storage uploads.
 * PDFs, HEIC/HEIF, and small images are returned unchanged; errors fall back safely.
 */
export async function compressImageIfNeeded(file: File): Promise<File> {
  try {
    const mime = resolveUploadMimeType(file);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
      return file;
    }

    let tmpUrl: string | null = null;
    let imgEl: HTMLImageElement | null = null;
    const canvas = document.createElement('canvas');

    try {
      tmpUrl = URL.createObjectURL(file);
      const loadedUrl = tmpUrl;
      imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        const timer = window.setTimeout(() => reject(new Error('Image decode timeout')), 10000);
        img.onload = () => {
          window.clearTimeout(timer);
          resolve(img);
        };
        img.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Image decode failed'));
        };
        img.src = loadedUrl;
      });

      const sourceWidth = imgEl.naturalWidth || imgEl.width;
      const sourceHeight = imgEl.naturalHeight || imgEl.height;
      const scaled = computeScaledDimensions(sourceWidth, sourceHeight, MAX_IMAGE_DIMENSION);
      if (!scaled.resized && file.size <= COMPRESS_SIZE_THRESHOLD) {
        return file;
      }

      canvas.width = scaled.width;
      canvas.height = scaled.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      // Paint white background for transparent PNGs converted to JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, scaled.width, scaled.height);
      ctx.drawImage(imgEl, 0, 0, scaled.width, scaled.height);

      const blob = await new Promise<Blob | null>((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(null);
          }
        }, 10000);
        canvas.toBlob(
          (b) => {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              resolve(b);
            }
          },
          'image/jpeg',
          COMPRESS_JPEG_QUALITY
        );
      });
      if (!blob) return file;

      // Keep original if compression did not reduce size and dimensions were already within limits
      if (!scaled.resized && blob.size >= file.size) {
        return file;
      }

      const dotIdx = file.name.lastIndexOf('.');
      const baseName = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
      return new File([blob], `${baseName}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
    } finally {
      if (imgEl) {
        imgEl.src = '';
      }
      if (tmpUrl) {
        URL.revokeObjectURL(tmpUrl);
      }
      canvas.width = 0;
      canvas.height = 0;
    }
  } catch {
    return file;
  }
}

interface PendingFilePickerProps {
  files: File[];
  onChange: (files: File[]) => void;
  label?: string;
}

/**
 * Reusable Camera + Device Image/PDF picker for create forms.
 * Files are uploaded permanently to Supabase Storage (`business-attachments`) right after the record is saved.
 */
export const PendingFilePicker: React.FC<PendingFilePickerProps> = ({
  files,
  onChange,
  label = 'Attach Bill / Receipt Picture or PDF (Optional)',
}) => {
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Create object URL previews for image files and clean them up safely
  const previews = useMemo(
    () =>
      files.map((f) => {
        try {
          const mime = resolveUploadMimeType(f);
          return mime.startsWith('image/') && !mime.includes('heic') && !mime.includes('heif')
            ? URL.createObjectURL(f)
            : null;
        } catch {
          return null;
        }
      }),
    [files]
  );

  useEffect(() => {
    return () => {
      for (const url of previews) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, [previews]);

  const handleSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const input = e.target;
    try {
      const picked = Array.from(input.files ?? []);
      if (picked.length === 0) return;

      setProcessing(true);
      const valid: File[] = [];
      const errors: string[] = [];

      // Process sequentially to keep mobile Chrome peak memory low
      for (const rawFile of picked) {
        try {
          const err = validateAttachmentFile(rawFile);
          if (err) {
            errors.push(err);
            continue;
          }
          const processed = await compressImageIfNeeded(rawFile);
          const postErr = validateAttachmentFile(processed);
          if (postErr) {
            errors.push(postErr);
            continue;
          }
          valid.push(processed);
        } catch (fileErr) {
          errors.push(
            fileErr instanceof Error
              ? `${rawFile.name}: ${fileErr.message}`
              : `Could not read "${rawFile.name}".`
          );
        }
      }

      setPickerError(errors.length > 0 ? errors.join(' ') : null);
      if (valid.length > 0) {
        onChange([...files, ...valid]);
      }
    } catch (err) {
      setPickerError(
        err instanceof Error ? err.message : 'Could not select file. Please try again.'
      );
    } finally {
      setProcessing(false);
      input.value = '';
    }
  };

  return (
    <div
      className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-navy-900 flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-gold-600" />
          {label}
        </span>
        <div className="flex flex-wrap gap-2">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            disabled={processing}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => void handleSelect(e)}
          />
          <button
            type="button"
            disabled={processing}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              cameraInputRef.current?.click();
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs font-bold select-none ${
              processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            {processing ? 'Processing...' : 'Camera'}
          </button>

          <input
            ref={galleryInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.pdf"
            className="sr-only"
            tabIndex={-1}
            disabled={processing}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => void handleSelect(e)}
          />
          <button
            type="button"
            disabled={processing}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              galleryInputRef.current?.click();
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold select-none ${
              processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <Upload className="w-3.5 h-3.5 text-gold-400" />
            {processing ? 'Processing...' : 'Image / PDF'}
          </button>
        </div>
      </div>

      {pickerError && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
          {pickerError}
        </div>
      )}

      {files.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {files.length} file{files.length === 1 ? '' : 's'} selected — will upload when you save
          </div>
          {files.map((f, idx) => (
            <div
              key={`${f.name}-${f.size}-${f.lastModified}-${idx}`}
              className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {previews[idx] ? (
                  <img
                    src={previews[idx]!}
                    alt={f.name}
                    className="w-7 h-7 rounded object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="truncate text-navy-900 font-medium">{f.name}</div>
                  <div className="text-[10px] text-slate-500">{formatFileSize(f.size)}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange(files.filter((_, i) => i !== idx));
                }}
                className="text-red-500 hover:text-red-700 p-1 shrink-0 cursor-pointer"
                title="Remove file"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export interface UploadPendingParams {
  shopId: string;
  userId: string | null;
  files: File[];
  recordType: 'transaction' | 'payment' | 'expense';
  recordId: string | null;
  attachmentType:
    | 'purchase_bill'
    | 'sale_bill'
    | 'payment_screenshot'
    | 'payment_receipt'
    | 'expense_receipt'
    | 'other';
  folder: 'sales' | 'purchases' | 'payments' | 'expenses' | 'other';
  skipMetadataInsert?: boolean;
  onProgress?: (current: number, total: number, fileName: string) => void;
}

export interface UploadPendingResult {
  uploadedPaths: string[];
  failed: Array<{ fileName: string; error: string }>;
  failedFiles: File[];
}

export async function uploadPendingAttachmentsDetailed(
  params: UploadPendingParams
): Promise<UploadPendingResult> {
  const {
    shopId,
    userId,
    files,
    recordType,
    recordId,
    attachmentType,
    folder,
    skipMetadataInsert = false,
    onProgress,
  } = params;

  const uploadedPaths: string[] = [];
  const failed: Array<{ fileName: string; error: string }> = [];
  const failedFiles: File[] = [];

  for (let i = 0; i < files.length; i++) {
    const rawFile = files[i];
    onProgress?.(i + 1, files.length, rawFile.name);

    try {
      const validationErr = validateAttachmentFile(rawFile);
      if (validationErr) {
        failed.push({ fileName: rawFile.name, error: validationErr });
        failedFiles.push(rawFile);
        continue;
      }

      const file = await compressImageIfNeeded(rawFile);
      const mime = resolveUploadMimeType(file);
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const segment = recordId && !skipMetadataInsert ? recordId : 'returns';
      const filePath = `${shopId}/${folder}/${segment}/${Date.now()}-${i}-${safeName}`;

      const { error: uploadErr } = await supabase.storage
        .from(ATTACHMENTS_BUCKET)
        .upload(filePath, file, { upsert: false, contentType: mime });

      if (uploadErr) {
        failed.push({ fileName: file.name, error: uploadErr.message });
        failedFiles.push(rawFile);
        continue;
      }

      if (!skipMetadataInsert && recordId) {
        const { error: insertErr } = await supabase.from('transaction_attachments').insert({
          shop_id: shopId,
          transaction_id: recordType === 'transaction' ? recordId : null,
          payment_id: recordType === 'payment' ? recordId : null,
          expense_id: recordType === 'expense' ? recordId : null,
          attachment_type: attachmentType,
          file_name: file.name,
          file_path: filePath,
          mime_type: mime,
          file_size: file.size,
          uploaded_by: userId,
        });

        if (insertErr) {
          await supabase.storage.from(ATTACHMENTS_BUCKET).remove([filePath]);
          failed.push({ fileName: file.name, error: insertErr.message });
          failedFiles.push(rawFile);
          continue;
        }
      }

      uploadedPaths.push(filePath);
    } catch (err) {
      failed.push({
        fileName: rawFile.name,
        error: err instanceof Error ? err.message : 'Unexpected upload error.',
      });
      failedFiles.push(rawFile);
    }
  }

  return { uploadedPaths, failed, failedFiles };
}

export async function uploadPendingAttachments(
  params: UploadPendingParams
): Promise<string[]> {
  const result = await uploadPendingAttachmentsDetailed(params);
  return result.uploadedPaths;
}

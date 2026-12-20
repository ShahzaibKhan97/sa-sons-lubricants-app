import React from 'react';
import { Camera, Paperclip, Trash2, Upload } from 'lucide-react';
import { ATTACHMENTS_BUCKET, supabase } from '../lib/supabase';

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
  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;
    onChange([...files, ...picked]);
    e.target.value = '';
  };

  return (
    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-navy-900 flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-gold-600" />
          {label}
        </span>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 text-xs font-bold cursor-pointer">
            <Camera className="w-3.5 h-3.5" />
            Camera
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleSelect}
            />
          </label>
          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-gold-400" />
            Image / PDF
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={handleSelect}
            />
          </label>
        </div>
      </div>

      {files.length > 0 && (
        <div className="space-y-1">
          {files.map((f, idx) => (
            <div
              key={`${f.name}-${idx}`}
              className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs"
            >
              <span className="truncate text-navy-900 font-medium">{f.name}</span>
              <button
                type="button"
                onClick={() => onChange(files.filter((_, i) => i !== idx))}
                className="text-red-500 hover:text-red-700 ml-2 cursor-pointer"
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

export async function uploadPendingAttachments(params: {
  shopId: string;
  userId: string | null;
  files: File[];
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
}): Promise<string[]> {
  const { shopId, userId, files, recordType, recordId, attachmentType, folder } = params;
  const uploadedPaths: string[] = [];

  for (const file of files) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${shopId}/${folder}/${recordId}/${Date.now()}-${safeName}`;
    const { error: uploadErr } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .upload(filePath, file, { contentType: file.type || 'application/octet-stream' });
    if (uploadErr) continue;

    uploadedPaths.push(filePath);
    await supabase.from('transaction_attachments').insert({
      shop_id: shopId,
      transaction_id: recordType === 'transaction' ? recordId : null,
      payment_id: recordType === 'payment' ? recordId : null,
      expense_id: recordType === 'expense' ? recordId : null,
      attachment_type: attachmentType,
      file_name: file.name,
      file_path: filePath,
      mime_type: file.type || null,
      file_size: file.size,
      uploaded_by: userId,
    });
  }

  return uploadedPaths;
}

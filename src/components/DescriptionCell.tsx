import React, { useState } from 'react';
import { X } from 'lucide-react';

interface DescriptionCellProps {
  text: string | null | undefined;
  maxLength?: number;
}

/**
 * Displays a transaction description in history tables.
 * Long descriptions show a shortened preview with a button to view the full text.
 */
export const DescriptionCell: React.FC<DescriptionCellProps> = ({ text, maxLength = 42 }) => {
  const [open, setOpen] = useState(false);
  const clean = (text ?? '').trim();

  if (!clean) {
    return <span className="text-slate-400">—</span>;
  }

  if (clean.length <= maxLength) {
    return <span className="text-slate-700">{clean}</span>;
  }

  return (
    <>
      <div className="flex items-center gap-1.5 max-w-[220px]">
        <span className="text-slate-700 truncate">{clean.slice(0, maxLength)}…</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[11px] font-semibold text-navy-800 hover:text-gold-600 underline shrink-0 cursor-pointer"
        >
          View
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-white rounded-xl max-w-md w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy-900 text-white px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">Transaction Description</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 text-sm text-slate-700 whitespace-pre-wrap break-words">
              {clean}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

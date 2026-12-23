import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  subLabel?: string;
  searchText?: string;
}

interface SearchableSelectProps {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  required?: boolean;
  className?: string;
}

/**
 * Reusable mobile- and desktop-friendly searchable dropdown.
 * Supports partial, case-insensitive matching on label, subLabel, and searchText.
 */
export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Search...',
  emptyText = 'No matching results found.',
  required = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const [query, setQuery] = useState(selectedOption?.label ?? '');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQuery(selectedOption?.label ?? '');
  }, [selectedOption?.label, value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        // Restore selected label if user typed without picking
        setQuery(selectedOption?.label ?? '');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [selectedOption?.label]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || (selectedOption && q === selectedOption.label.toLowerCase())) {
      return options;
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const hay = `${o.label} ${o.subLabel ?? ''} ${o.searchText ?? ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [options, query, selectedOption]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Hidden input for native HTML form required validation */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="sr-only"
        />
      )}
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (!e.target.value.trim()) {
              onChange('');
            }
          }}
          placeholder={placeholder}
          className="w-full pl-8 pr-12 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-gold-500"
        />
        <div className="absolute right-2 flex items-center gap-1">
          {(query || value) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onChange('');
                setOpen(true);
              }}
              aria-label="Clear selection"
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-label="Toggle options"
            className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-xl divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-500 text-center">{emptyText}</div>
          ) : (
            filtered.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setQuery(opt.label);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs sm:text-sm flex items-center justify-between gap-2 cursor-pointer ${
                    active
                      ? 'bg-navy-900 text-white'
                      : 'text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-medium truncate">{opt.label}</span>
                  {opt.subLabel && (
                    <span
                      className={`text-[11px] shrink-0 ${
                        active ? 'text-gold-300' : 'text-slate-500'
                      }`}
                    >
                      {opt.subLabel}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

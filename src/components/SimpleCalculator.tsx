import React, { useState } from 'react';
import { Calculator, Delete, X } from 'lucide-react';

interface SimpleCalculatorProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Simple manual calculator for quick shop calculations.
 * Never auto-modifies or overwrites any product or bill selling price.
 */
export const SimpleCalculator: React.FC<SimpleCalculatorProps> = ({ open, onClose }) => {
  const [display, setDisplay] = useState('0');
  const [expression, setExpression] = useState('');

  if (!open) return null;

  const appendChar = (ch: string) => {
    setDisplay((prev) => {
      if (prev === '0' && !['.', '+', '-', '*', '/'].includes(ch)) {
        return ch;
      }
      if (prev === 'Error') return ch;
      return prev + ch;
    });
  };

  const handleClear = () => {
    setDisplay('0');
    setExpression('');
  };

  const handleBackspace = () => {
    setDisplay((prev) => {
      if (prev === 'Error' || prev.length <= 1) return '0';
      return prev.slice(0, -1);
    });
  };

  const handleEquals = () => {
    try {
      const sanitized = display.replace(/[^0-9+\-*/.() ]/g, '');
      if (!sanitized) return;
      // Safe arithmetic evaluation without eval
      const fn = new Function(`"use strict"; return (${sanitized});`);
      const result = Number(fn());
      if (!Number.isFinite(result)) {
        setDisplay('Error');
        return;
      }
      setExpression(`${display} =`);
      setDisplay(String(Number(result.toFixed(4))));
    } catch {
      setDisplay('Error');
    }
  };

  const buttons = [
    '7', '8', '9', '/',
    '4', '5', '6', '*',
    '1', '2', '3', '-',
    '0', '.', '=', '+',
  ];

  return (
    <div className="no-print fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-50 w-72 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
      <div className="bg-navy-900 text-white px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Calculator className="w-4 h-4 text-gold-400" />
          <span>Simple Calculator</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close calculator"
          className="p-1 rounded hover:bg-navy-800 text-slate-300 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 bg-slate-50 border-b border-slate-200 text-right">
        <div className="text-[11px] text-slate-400 h-4 truncate">{expression}</div>
        <div className="text-2xl font-bold text-navy-900 truncate tabular-nums">{display}</div>
      </div>

      <div className="p-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleClear}
            className="py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-sm cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <Delete className="w-4 h-4" />
            Back
          </button>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {buttons.map((btn) => {
            const isOp = ['/', '*', '-', '+'].includes(btn);
            const isEq = btn === '=';
            return (
              <button
                key={btn}
                type="button"
                onClick={() => (isEq ? handleEquals() : appendChar(btn))}
                className={`py-2.5 rounded-lg font-bold text-base transition cursor-pointer ${
                  isEq
                    ? 'bg-gold-500 hover:bg-gold-600 text-navy-950'
                    : isOp
                      ? 'bg-navy-100 hover:bg-navy-200 text-navy-900'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                }`}
              >
                {btn === '*' ? '×' : btn === '/' ? '÷' : btn}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

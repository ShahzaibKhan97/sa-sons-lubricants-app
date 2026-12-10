/**
 * Formatting helpers for currency, quantities, dates, and private B.P encoding.
 */

export function formatCurrency(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return 'Rs 0';
  return `Rs ${num.toLocaleString('en-PK', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNumber(value: number | null | undefined, maxDecimals = 3): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-PK', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatDateDisplay(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Exact B.P letter mapping:
 * L=1, U=2, B=3, R=4, I=5, C=6, A=7, N=8, T=9, S=0 (decimal point preserved).
 */
const BP_DIGIT_MAP: Record<string, string> = {
  '1': 'L',
  '2': 'U',
  '3': 'B',
  '4': 'R',
  '5': 'I',
  '6': 'C',
  '7': 'A',
  '8': 'N',
  '9': 'T',
  '0': 'S',
  '.': '.',
};

export function encodeBpCode(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return '';
  }
  const rounded = Number(value.toFixed(2));
  const raw = String(rounded);
  return Array.from(raw)
    .map((ch) => BP_DIGIT_MAP[ch] ?? '')
    .join('');
}

export function isValidManualBpCode(code: string): boolean {
  return /^[LUBRICANTS.]*$/.test(code.trim().toUpperCase());
}

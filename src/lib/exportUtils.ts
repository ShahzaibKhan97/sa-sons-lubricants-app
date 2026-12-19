import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

/**
 * Normalizes a phone/WhatsApp number for wa.me links.
 * Converts Pakistani local 03xx... numbers to 923xx... while preserving explicit country codes.
 */
export function normalizeWhatsAppDigits(rawPhone: string | null | undefined): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  }
  return digits.replace(/\D/g, '');
}

export function buildWhatsAppShareUrl(rawPhone: string | null | undefined, message: string): string {
  const digits = normalizeWhatsAppDigits(rawPhone);
  const encoded = encodeURIComponent(message);
  if (digits.length >= 10) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

let sharedColorCtx: CanvasRenderingContext2D | null = null;

function getColorCtx(): CanvasRenderingContext2D | null {
  if (sharedColorCtx) return sharedColorCtx;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  sharedColorCtx = canvas.getContext('2d', { willReadFrequently: true });
  return sharedColorCtx;
}

/**
 * Converts CSS oklch/oklab/color()/color-mix() values into standard rgb(...) or rgba(...)
 * by rasterizing onto a 1x1 canvas so html2canvas v1.4.1 renders exact Tailwind v4 colors.
 */
function resolveColorToHexOrRgb(cssColor: string, fallback = '#0f172a'): string {
  if (
    !cssColor ||
    (!cssColor.includes('oklch') &&
      !cssColor.includes('oklab') &&
      !cssColor.includes('color(') &&
      !cssColor.includes('color-mix('))
  ) {
    return cssColor;
  }
  try {
    const ctx = getColorCtx();
    if (!ctx) return fallback;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#010203';
    ctx.fillStyle = cssColor;
    if (ctx.fillStyle === '#010203') {
      return fallback;
    }
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const r = data[0];
    const g = data[1];
    const b = data[2];
    const a = data[3];
    if (a === 0) return 'transparent';
    if (a === 255) return `rgb(${r}, ${g}, ${b})`;
    return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
  } catch {
    return fallback;
  }
}

/**
 * Replaces all occurrences of unsupported CSS color functions (including nested parentheses)
 * in a CSS string with canvas-resolved rgb/hex equivalents.
 */
function sanitizeCssColors(cssText: string): string {
  const targets = ['oklch(', 'oklab(', 'color-mix(', 'color('];
  let result = cssText;

  for (const fnPrefix of targets) {
    let searchFrom = 0;
    while (true) {
      const idx = result.indexOf(fnPrefix, searchFrom);
      if (idx === -1) break;

      let depth = 0;
      let endIdx = -1;
      for (let i = idx + fnPrefix.length - 1; i < result.length; i++) {
        if (result[i] === '(') depth++;
        else if (result[i] === ')') {
          depth--;
          if (depth === 0) {
            endIdx = i;
            break;
          }
        }
      }

      if (endIdx === -1) {
        searchFrom = idx + fnPrefix.length;
        continue;
      }

      const expr = result.slice(idx, endIdx + 1);
      const replacement = resolveColorToHexOrRgb(expr, '#0f172a');
      result = result.slice(0, idx) + replacement + result.slice(endIdx + 1);
      searchFrom = idx + replacement.length;
    }
  }

  return result;
}

async function captureElementCanvas(element: HTMLElement): Promise<HTMLCanvasElement> {
  return html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
    onclone: (clonedDoc) => {
      // 1. Extract and sanitize ALL stylesheets (both <link rel="stylesheet"> and <style>)
      const sanitizedRules: string[] = [];
      const sheets = Array.from(clonedDoc.styleSheets);
      for (const sheet of sheets) {
        try {
          const rules = Array.from(sheet.cssRules || []);
          const rawCss = rules.map((r) => r.cssText).join('\n');
          if (rawCss) {
            sanitizedRules.push(sanitizeCssColors(rawCss));
          }
          sheet.disabled = true;
        } catch {
          // Cross-origin stylesheet cannot be read via cssRules; skip safely
        }
      }

      // Remove original <style> and <link rel="stylesheet"> so html2canvas never parses raw oklch
      clonedDoc
        .querySelectorAll('style, link[rel="stylesheet"]')
        .forEach((node) => node.remove());

      if (sanitizedRules.length > 0) {
        const cleanStyle = clonedDoc.createElement('style');
        cleanStyle.textContent = sanitizedRules.join('\n');
        clonedDoc.head.appendChild(cleanStyle);
      }

      // 2. Also sanitize computed inline styles on every element in the cloned document
      const colorProps = [
        'color',
        'backgroundColor',
        'borderTopColor',
        'borderRightColor',
        'borderBottomColor',
        'borderLeftColor',
        'outlineColor',
        'textDecorationColor',
        'fill',
        'stroke',
      ] as const;

      const allEls = clonedDoc.querySelectorAll<HTMLElement>('*');
      allEls.forEach((node) => {
        const cs = clonedDoc.defaultView?.getComputedStyle(node);
        if (!cs) return;
        for (const prop of colorProps) {
          const val = cs[prop];
          if (
            val &&
            (val.includes('oklch') ||
              val.includes('oklab') ||
              val.includes('color(') ||
              val.includes('color-mix('))
          ) {
            const fallback = prop === 'backgroundColor' ? 'transparent' : '#0f172a';
            node.style[prop] = resolveColorToHexOrRgb(val, fallback);
          }
        }
      });
    },
  });
}

export async function exportElementToPdf(element: HTMLElement, fileName: string): Promise<void> {
  const canvas = await captureElementCanvas(element);
  const imgData = canvas.toDataURL('image/png');
  const pdf = new jsPDF('p', 'mm', 'a4');

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const usableWidth = pageWidth - margin * 2;
  const usableHeight = pageHeight - margin * 2;

  const imgWidth = usableWidth;
  const imgHeight = (canvas.height * imgWidth) / canvas.width;

  let heightLeft = imgHeight;
  let position = margin;

  pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
  heightLeft -= usableHeight;

  while (heightLeft > 0) {
    position = margin - (imgHeight - heightLeft);
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
    heightLeft -= usableHeight;
  }

  pdf.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
}

export async function exportElementToImage(element: HTMLElement, fileName: string): Promise<void> {
  const canvas = await captureElementCanvas(element);
  const url = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function exportElementToImageBlob(element: HTMLElement): Promise<Blob | null> {
  const canvas = await captureElementCanvas(element);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

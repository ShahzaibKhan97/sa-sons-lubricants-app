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
  // Assign temporary marker so onclone can expand scroll/overflow containers inside the target only
  const markerAttr = 'data-pdf-export-root';
  element.setAttribute(markerAttr, 'true');

  try {
    return await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: Math.max(element.scrollWidth, 960),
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

        clonedDoc
          .querySelectorAll('style, link[rel="stylesheet"]')
          .forEach((node) => node.remove());

        if (sanitizedRules.length > 0) {
          const cleanStyle = clonedDoc.createElement('style');
          cleanStyle.textContent = sanitizedRules.join('\n');
          clonedDoc.head.appendChild(cleanStyle);
        }

        // 2. Expand overflow/max-height inside the exported root so nothing is ever cropped
        const exportRoot = clonedDoc.querySelector<HTMLElement>(`[${markerAttr}="true"]`);
        if (exportRoot) {
          exportRoot.style.width = `${Math.max(element.scrollWidth, 860)}px`;
          exportRoot.style.maxWidth = 'none';
          exportRoot.style.overflow = 'visible';
          exportRoot.querySelectorAll<HTMLElement>('*').forEach((child) => {
            if (child.classList.contains('no-print')) {
              child.style.display = 'none';
              return;
            }
            if (child.classList.contains('print-only')) {
              child.style.display = 'block';
            }
            const cs = clonedDoc.defaultView?.getComputedStyle(child);
            if (cs && (cs.overflow === 'hidden' || cs.overflowX === 'auto' || cs.overflowY === 'auto')) {
              child.style.overflow = 'visible';
              child.style.maxHeight = 'none';
            }
          });
        }

        // 3. Sanitize computed inline styles on every element in the cloned document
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

        clonedDoc.querySelectorAll<HTMLElement>('*').forEach((node) => {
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
  } finally {
    element.removeAttribute(markerAttr);
  }
}

/**
 * Exports an HTML element to a clean multi-page A4 PDF with proper margins and page numbers,
 * slicing page-by-page without overlapping or clipping content.
 */
export async function exportElementToPdf(element: HTMLElement, fileName: string): Promise<void> {
  const canvas = await captureElementCanvas(element);
  const pdf = new jsPDF('p', 'mm', 'a4');

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 10;
  const marginTop = 10;
  const marginBottom = 14; // Reserve space for page number footer
  const usableWidth = pageWidth - marginX * 2;
  const usableHeightMm = pageHeight - marginTop - marginBottom;

  // Calculate how many canvas pixels correspond to one page's usable height
  const pxPerMm = canvas.width / usableWidth;
  const pageSliceHeightPx = Math.floor(usableHeightMm * pxPerMm);
  const totalPages = Math.max(1, Math.ceil(canvas.height / pageSliceHeightPx));

  const pageCanvas = document.createElement('canvas');
  const pageCtx = pageCanvas.getContext('2d');

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    if (pageIdx > 0) pdf.addPage();

    const srcY = pageIdx * pageSliceHeightPx;
    const sliceHeightPx = Math.min(pageSliceHeightPx, canvas.height - srcY);

    pageCanvas.width = canvas.width;
    pageCanvas.height = sliceHeightPx;
    if (pageCtx) {
      pageCtx.fillStyle = '#ffffff';
      pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      pageCtx.drawImage(
        canvas,
        0,
        srcY,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }

    const sliceImg = pageCanvas.toDataURL('image/png');
    const sliceHeightMm = sliceHeightPx / pxPerMm;
    pdf.addImage(sliceImg, 'PNG', marginX, marginTop, usableWidth, sliceHeightMm);

    // Page number footer
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Page ${pageIdx + 1} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 6,
      { align: 'right' }
    );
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

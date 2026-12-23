import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

/**
 * Normalizes a phone/WhatsApp number into international digits (no `+`, spaces, or dashes).
 * Examples:
 * - "0300-1234567" -> "923001234567"
 * - "+92 300 1234567" -> "923001234567"
 * - "0092 300 1234567" -> "923001234567"
 * - "3001234567" (10 digits starting with 3) -> "923001234567"
 * - "+92 0300 1234567" (accidental trunk 0) -> "923001234567"
 */
export function normalizeWhatsAppDigits(rawPhone: string | null | undefined): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('920') && digits.length === 13) {
    digits = `92${digits.slice(3)}`;
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.startsWith('3') && digits.length === 10) {
    digits = `92${digits}`;
  }
  return digits;
}

export function formatWhatsAppDisplay(rawPhone: string | null | undefined): string {
  const digits = normalizeWhatsAppDigits(rawPhone);
  return digits.length >= 10 ? `+${digits}` : '';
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

const UNSUPPORTED_COLOR_RE = /\b(oklch|oklab|lch|lab|color-mix|color)\s*\(/i;

function hasUnsupportedColor(val: string | null | undefined): boolean {
  return !!val && UNSUPPORTED_COLOR_RE.test(val);
}

/**
 * Pure-math fallback converting oklch(L C H [/ A]) to rgb(...) / rgba(...)
 * so colors never silently collapse to dark #0f172a if canvas rejects a string.
 */
function oklchToRgbFallback(expr: string): string | null {
  const m = expr.match(
    /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*([\d.]+)(%?))?\s*\)/i
  );
  if (!m) return null;
  let L = parseFloat(m[1]);
  if (m[2] === '%') L /= 100;
  const C = parseFloat(m[3]);
  const hRad = (parseFloat(m[4]) * Math.PI) / 180;
  let a = m[5] !== undefined ? parseFloat(m[5]) : 1;
  if (m[6] === '%') a /= 100;

  const okA = C * Math.cos(hRad);
  const okB = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * okA + 0.2158037573 * okB;
  const m_ = L - 0.1055613458 * okA - 0.0638541728 * okB;
  const s_ = L - 0.0894841775 * okA - 1.2914855480 * okB;

  const l = l_ * l_ * l_;
  const mm = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const linR = +4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s;
  const linG = -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s;
  const linB = -0.0041960863 * l - 0.7034186147 * mm + 1.7076147010 * s;

  const toSrgb = (c: number) => {
    const clamped = Math.min(1, Math.max(0, c));
    const v =
      clamped <= 0.0031308
        ? 12.92 * clamped
        : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(v * 255);
  };

  const r = toSrgb(linR);
  const g = toSrgb(linG);
  const b = toSrgb(linB);
  if (a <= 0) return 'transparent';
  if (a >= 1) return `rgb(${r}, ${g}, ${b})`;
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/**
 * Converts CSS oklch/oklab/lch/lab/color()/color-mix() values into standard rgb(...) or rgba(...)
 * by rasterizing onto a 1x1 canvas (with pure-math OKLCH fallback) so html2canvas v1.4.1
 * renders exact Tailwind v4 colors.
 */
function resolveColorToHexOrRgb(cssColor: string, fallback = 'transparent'): string {
  if (!hasUnsupportedColor(cssColor)) {
    return cssColor;
  }
  try {
    const ctx = getColorCtx();
    if (ctx) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#010203';
      ctx.fillStyle = cssColor;
      if (ctx.fillStyle !== '#010203') {
        ctx.fillRect(0, 0, 1, 1);
        const data = ctx.getImageData(0, 0, 1, 1).data;
        const r = data[0];
        const g = data[1];
        const b = data[2];
        const a = data[3];
        if (a === 0) return 'transparent';
        if (a === 255) return `rgb(${r}, ${g}, ${b})`;
        return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
      }
    }
  } catch {
    // fall through to math fallback
  }
  const mathRgb = oklchToRgbFallback(cssColor);
  return mathRgb ?? fallback;
}

/**
 * Strips Tailwind v4 `@supports (color: color-mix(...)) { ... }` blocks so Tailwind's
 * own pre-compiled `#rrggbbaa` fallbacks remain active instead of broken `color-mix(in oklab, var(...))`.
 */
function stripColorMixSupportsBlocks(cssText: string): string {
  let result = cssText;
  const re = /@supports\s*\([^)]*color-mix\s*\(/gi;
  while (true) {
    re.lastIndex = 0;
    const match = re.exec(result);
    if (!match) break;
    const startIdx = match.index;
    const openBrace = result.indexOf('{', startIdx);
    if (openBrace === -1) break;
    let depth = 0;
    let endIdx = -1;
    for (let i = openBrace; i < result.length; i++) {
      if (result[i] === '{') depth++;
      else if (result[i] === '}') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx === -1) break;
    result = result.slice(0, startIdx) + result.slice(endIdx + 1);
  }
  return result;
}

/**
 * Replaces all occurrences of unsupported CSS color functions (including nested parentheses)
 * in a CSS string with canvas/math-resolved rgb/rgba equivalents.
 */
function sanitizeCssColors(cssText: string, fallback = 'transparent'): string {
  const withoutSupports = stripColorMixSupportsBlocks(cssText);
  const targets = ['oklch(', 'oklab(', 'lch(', 'lab(', 'color-mix(', 'color('];
  let result = withoutSupports;

  for (const fnPrefix of targets) {
    let searchFrom = 0;
    while (true) {
      const lower = result.toLowerCase();
      const idx = lower.indexOf(fnPrefix, searchFrom);
      if (idx === -1) break;

      // Avoid matching inside a word like "background-color(" or "border-color("
      if (idx > 0 && /[a-z0-9_-]/i.test(result[idx - 1])) {
        searchFrom = idx + fnPrefix.length;
        continue;
      }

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
      const replacement = resolveColorToHexOrRgb(expr, fallback);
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
        // 1. Extract and sanitize ALL stylesheets (from clonedDoc, falling back to document)
        const sanitizedRules: string[] = [];
        const sourceSheets =
          clonedDoc.styleSheets.length > 0
            ? Array.from(clonedDoc.styleSheets)
            : Array.from(document.styleSheets);
        for (const sheet of sourceSheets) {
          try {
            const rules = Array.from(sheet.cssRules || []);
            const rawCss = rules.map((r) => r.cssText).join('\n');
            if (rawCss) {
              sanitizedRules.push(sanitizeCssColors(rawCss, 'transparent'));
            }
            sheet.disabled = true;
          } catch {
            // Cross-origin stylesheet cannot be read via cssRules; skip safely
          }
        }

        try {
          if ('adoptedStyleSheets' in clonedDoc) {
            (clonedDoc as Document & { adoptedStyleSheets: CSSStyleSheet[] }).adoptedStyleSheets = [];
          }
        } catch {
          // ignore
        }

        clonedDoc
          .querySelectorAll('style, link[rel="stylesheet"]')
          .forEach((node) => node.remove());

        if (sanitizedRules.length > 0) {
          const cleanStyle = clonedDoc.createElement('style');
          cleanStyle.textContent = sanitizedRules.join('\n');
          clonedDoc.head.appendChild(cleanStyle);
        }

        // Force layout/style recalculation against sanitized stylesheet
        if (clonedDoc.body) {
          void clonedDoc.body.offsetHeight;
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
              child.style.display = child.tagName === 'SPAN' ? 'inline-block' : 'block';
            }
            const cs = clonedDoc.defaultView?.getComputedStyle(child);
            if (
              cs &&
              (cs.overflow === 'hidden' || cs.overflowX === 'auto' || cs.overflowY === 'auto')
            ) {
              child.style.overflow = 'visible';
              child.style.maxHeight = 'none';
            }
          });
        }

        // 3. Sanitize ALL html2canvas-parsed computed color properties on every element (including SVGs)
        const colorProps: Array<[string, string]> = [
          ['color', '#0f172a'],
          ['background-color', 'transparent'],
          ['border-top-color', 'transparent'],
          ['border-right-color', 'transparent'],
          ['border-bottom-color', 'transparent'],
          ['border-left-color', 'transparent'],
          ['outline-color', 'transparent'],
          ['text-decoration-color', '#0f172a'],
          ['-webkit-text-stroke-color', 'transparent'],
          ['caret-color', '#0f172a'],
          ['column-rule-color', 'transparent'],
          ['fill', '#0f172a'],
          ['stroke', '#0f172a'],
        ];
        const complexColorProps = ['box-shadow', 'text-shadow', 'background-image'] as const;

        clonedDoc.querySelectorAll('*').forEach((node) => {
          const el = node as HTMLElement | SVGElement;
          const cs = clonedDoc.defaultView?.getComputedStyle(el);
          if (!cs || !('style' in el)) return;

          for (const [cssProp, fallback] of colorProps) {
            const val = cs.getPropertyValue(cssProp);
            if (hasUnsupportedColor(val)) {
              el.style.setProperty(cssProp, resolveColorToHexOrRgb(val, fallback), 'important');
            }
          }

          for (const cssProp of complexColorProps) {
            const val = cs.getPropertyValue(cssProp);
            if (hasUnsupportedColor(val)) {
              const sanitized = sanitizeCssColors(val, 'transparent');
              el.style.setProperty(
                cssProp,
                hasUnsupportedColor(sanitized) ? 'none' : sanitized,
                'important'
              );
            }
          }

          // Guard inline SVG presentation attributes that might carry unsupported colors
          const fillAttr = el.getAttribute('fill');
          if (hasUnsupportedColor(fillAttr)) {
            el.setAttribute('fill', resolveColorToHexOrRgb(fillAttr!, '#0f172a'));
          }
          const strokeAttr = el.getAttribute('stroke');
          if (hasUnsupportedColor(strokeAttr)) {
            el.setAttribute('stroke', resolveColorToHexOrRgb(strokeAttr!, '#0f172a'));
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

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

/**
 * Converts CSS oklch/oklab/color() values into standard rgb(...) using a 1x1 canvas
 * so html2canvas v1.4.1 never fails on Tailwind v4 modern CSS color functions.
 */
function resolveColorToHexOrRgb(cssColor: string, fallback = '#0f172a'): string {
  if (!cssColor || (!cssColor.includes('oklch') && !cssColor.includes('oklab') && !cssColor.includes('color('))) {
    return cssColor;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    ctx.fillStyle = fallback;
    ctx.fillStyle = cssColor;
    return ctx.fillStyle || fallback;
  } catch {
    return fallback;
  }
}

async function captureElementCanvas(element: HTMLElement): Promise<HTMLCanvasElement> {
  return html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
    onclone: (clonedDoc) => {
      // Replace modern oklch/oklab values in cloned style tags and computed inline styles
      const styles = clonedDoc.querySelectorAll('style');
      styles.forEach((styleEl) => {
        if (styleEl.textContent && (styleEl.textContent.includes('oklch') || styleEl.textContent.includes('oklab'))) {
          styleEl.textContent = styleEl.textContent.replace(/oklch\([^)]*\)|oklab\([^)]*\)/g, (match) =>
            resolveColorToHexOrRgb(match, '#0f172a')
          );
        }
      });

      const allEls = clonedDoc.querySelectorAll<HTMLElement>('*');
      allEls.forEach((node) => {
        const cs = clonedDoc.defaultView?.getComputedStyle(node);
        if (!cs) return;
        if (cs.color.includes('oklch') || cs.color.includes('oklab')) {
          node.style.color = resolveColorToHexOrRgb(cs.color, '#0f172a');
        }
        if (cs.backgroundColor.includes('oklch') || cs.backgroundColor.includes('oklab')) {
          node.style.backgroundColor = resolveColorToHexOrRgb(cs.backgroundColor, 'transparent');
        }
        if (cs.borderColor.includes('oklch') || cs.borderColor.includes('oklab')) {
          node.style.borderColor = resolveColorToHexOrRgb(cs.borderColor, '#e2e8f0');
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

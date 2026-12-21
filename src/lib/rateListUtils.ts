import { formatCurrency, formatDateDisplay } from './format';

export interface RequiredRateSection {
  code: string;
  name: string;
  defaultUnit: DbRateUnit;
  subSizes: string[];
  sortOrder: number;
}

export type DbRateUnit = 'Per Litre' | 'Per KG' | 'Per Piece';

export const REQUIRED_RATE_SECTIONS: RequiredRateSection[] = [
  {
    code: 'A',
    name: 'Loose Oil',
    defaultUnit: 'Per Litre',
    subSizes: ['100ml', '200ml', '500ml', '1L', '4L', '5L', '10L', '20L', 'Drum'],
    sortOrder: 1,
  },
  {
    code: 'B',
    name: 'Packing Oil',
    defaultUnit: 'Per Litre',
    subSizes: ['700ml', '1L', '3L', '4L', '5L', '10L', '20L'],
    sortOrder: 2,
  },
  {
    code: 'C',
    name: 'Tyres',
    defaultUnit: 'Per Piece',
    subSizes: ['2.25-17', '2.50-17', '2.50-18', '2.75-18', '3.00-17', '3.00-18'],
    sortOrder: 3,
  },
  {
    code: 'D',
    name: 'Tubes',
    defaultUnit: 'Per Piece',
    subSizes: ['2.25-17', '2.50-17', '2.50-18', '2.75-18', '3.00-17', '3.00-18'],
    sortOrder: 4,
  },
  {
    code: 'E',
    name: 'Grease',
    defaultUnit: 'Per KG',
    subSizes: ['100g', '250g', '500g', '1KG', '5KG', '15KG'],
    sortOrder: 5,
  },
  {
    code: 'F',
    name: 'Other Items',
    defaultUnit: 'Per Piece',
    subSizes: [],
    sortOrder: 6,
  },
];

export const RATE_UNIT_OPTIONS: string[] = [
  'Per Litre',
  'Per ML',
  'Per KG',
  'Per Gram',
  'Per Piece',
  'Per Bottle',
  'Per Pack',
  'Per Can',
  'Per Drum',
  'Per Set',
  'Per Carton',
];

const DB_BASE_UNITS = new Set<DbRateUnit>(['Per Litre', 'Per KG', 'Per Piece']);

export function toDbRateUnit(displayUnit: string): DbRateUnit {
  const u = displayUnit.trim().toLowerCase();
  if (u === 'per litre' || u === 'per ml' || u.includes('litre') || u.includes('liter') || u.includes('ml')) {
    return 'Per Litre';
  }
  if (u === 'per kg' || u === 'per gram' || u.includes('kg') || u.includes('gram')) {
    return 'Per KG';
  }
  return 'Per Piece';
}

export interface ParsedRateMeta {
  brand: string;
  size: string;
  unit: string;
  detailsSummary: string;
}

/**
 * Encodes optional Brand, Size/Quantity, and custom display Unit into the existing
 * `sub_size` + `rate_unit` columns with ZERO schema changes and full DB compatibility.
 */
export function encodeRateMeta(meta: {
  brand?: string;
  size?: string;
  unit: string;
}): { sub_size: string | null; rate_unit: DbRateUnit } {
  const brand = (meta.brand ?? '').trim();
  const size = (meta.size ?? '').trim();
  const cleanUnit = meta.unit.trim() || 'Per Piece';
  const dbUnit = toDbRateUnit(cleanUnit);
  const needsUnitTag = !DB_BASE_UNITS.has(cleanUnit as DbRateUnit);

  const parts: string[] = [];
  if (brand) parts.push(`Brand: ${brand}`);
  if (size) parts.push(`Size: ${size}`);
  if (needsUnitTag) parts.push(`Unit: ${cleanUnit}`);

  // Backward-compatible simple storage when only size is provided and unit is a base DB unit
  if (!brand && !needsUnitTag) {
    return { sub_size: size || null, rate_unit: dbUnit };
  }

  return {
    sub_size: parts.length > 0 ? parts.join(' | ') : null,
    rate_unit: dbUnit,
  };
}

/**
 * Decodes structured Brand/Size/Unit metadata OR plain legacy `sub_size` strings (e.g. "4L", "2.50-17").
 */
export function parseRateMeta(
  subSize: string | null | undefined,
  dbRateUnit: string
): ParsedRateMeta {
  const raw = (subSize ?? '').trim();
  const fallbackUnit = dbRateUnit || 'Per Piece';

  if (!raw) {
    return { brand: '', size: '', unit: fallbackUnit, detailsSummary: '—' };
  }

  const hasStructuredTag =
    raw.includes('Brand:') || raw.includes('Size:') || raw.includes('Unit:');

  if (!hasStructuredTag) {
    return {
      brand: '',
      size: raw,
      unit: fallbackUnit,
      detailsSummary: raw,
    };
  }

  let brand = '';
  let size = '';
  let unit = fallbackUnit;

  for (const part of raw.split('|')) {
    const trimmed = part.trim();
    if (/^Brand:\s*/i.test(trimmed)) {
      brand = trimmed.replace(/^Brand:\s*/i, '').trim();
    } else if (/^Size:\s*/i.test(trimmed)) {
      size = trimmed.replace(/^Size:\s*/i, '').trim();
    } else if (/^Unit:\s*/i.test(trimmed)) {
      unit = trimmed.replace(/^Unit:\s*/i, '').trim() || fallbackUnit;
    } else if (!size) {
      size = trimmed;
    }
  }

  const summaryParts = [brand, size].filter(Boolean);
  return {
    brand,
    size,
    unit,
    detailsSummary: summaryParts.length > 0 ? summaryParts.join(' · ') : '—',
  };
}

export function formatDateTimeDisplay(
  rateDate: string | null | undefined,
  createdAtIso: string | null | undefined
): string {
  const datePart = formatDateDisplay(rateDate);
  if (!createdAtIso) return datePart;
  const d = new Date(createdAtIso);
  if (Number.isNaN(d.getTime())) return datePart;
  const timePart = d.toLocaleTimeString('en-PK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
}

/**
 * Returns which of the 6 required Rate List sections are missing from the shop's current categories.
 */
export function getMissingRequiredSections(
  existingCategories: Array<{ name: string }>
): RequiredRateSection[] {
  const existingNames = new Set(
    existingCategories.map((c) => c.name.trim().toLowerCase())
  );
  return REQUIRED_RATE_SECTIONS.filter(
    (req) => !existingNames.has(req.name.trim().toLowerCase())
  );
}

/**
 * Builds a clean, customer-safe WhatsApp text summary (never includes owner B.P codes).
 */
export function buildRateListWhatsAppMessage(params: {
  shopName: string;
  dateStr: string;
  sections: Array<{
    title: string;
    items: Array<{
      item_name: string;
      sub_size: string | null;
      rate_unit: string;
      new_rate: number;
    }>;
  }>;
}): string {
  const { shopName, dateStr, sections } = params;
  const lines = [
    `*${shopName}*`,
    `*RATE LIST* (${formatDateDisplay(dateStr)})`,
    '',
  ];

  for (const sec of sections) {
    if (sec.items.length === 0) continue;
    lines.push(`*${sec.title}*`);
    for (const it of sec.items) {
      const meta = parseRateMeta(it.sub_size, it.rate_unit);
      const detail = [meta.brand, meta.size].filter(Boolean).join(' ');
      const detailPart = detail ? ` (${detail})` : '';
      lines.push(`• ${it.item_name}${detailPart}: ${formatCurrency(it.new_rate)} ${meta.unit}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

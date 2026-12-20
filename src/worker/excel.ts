import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { csvSafeCell, safeInt } from './validation';

// Cloudflare Workers-compatible Excel (.xlsx OOXML) & UTF-8 BOM CSV engine.
// Uses pure JS `fflate` (~8KB gzipped, zero Node deps, zero known CVEs).
// Supports full Arabic Unicode, formula-injection protection, preview, and batch validation.

export const EXCEL_ENTITIES = [
  'products',
  'variants',
  'inventory',
  'brands',
  'categories',
  'customers',
  'orders',
  'coupons',
  'shipping',
] as const;

export type ExcelEntity = (typeof EXCEL_ENTITIES)[number];

export function isExcelEntity(raw: string): raw is ExcelEntity {
  return (EXCEL_ENTITIES as readonly string[]).includes(raw);
}

export const ENTITY_COLUMNS: Record<ExcelEntity, string[]> = {
  products: [
    'sku',
    'name_en',
    'name_ar',
    'product_type',
    'brand_slug',
    'category_slug',
    'price_egp',
    'compare_at_egp',
    'cost_egp',
    'stock',
    'frame_shape',
    'frame_material',
    'frame_color',
    'frame_size',
    'lens_color',
    'gender',
    'uv_protection',
    'polarized',
    'is_active',
  ],
  variants: ['sku', 'product_slug', 'color', 'size', 'lens_option', 'price_egp', 'stock', 'is_active'],
  inventory: ['sku', 'product_slug', 'stock'],
  brands: ['slug', 'name_en', 'name_ar', 'brand_type', 'is_active', 'show_in_marquee', 'display_order'],
  categories: ['slug', 'name_en', 'name_ar', 'description_en', 'description_ar', 'display_order', 'is_active'],
  customers: ['full_name', 'phone', 'email', 'notes'],
  orders: [
    'order_number',
    'customer_name',
    'phone',
    'country_code',
    'status',
    'payment_method',
    'payment_status',
    'prescription_status',
    'subtotal_egp',
    'shipping_egp',
    'discount_egp',
    'total_egp',
    'coupon_code',
    'created_at',
  ],
  coupons: [
    'code',
    'title_en',
    'title_ar',
    'discount_type',
    'discount_value',
    'min_subtotal_egp',
    'max_uses',
    'max_uses_per_customer',
    'starts_at',
    'ends_at',
    'is_active',
  ],
  shipping: [
    'code',
    'name_en',
    'name_ar',
    'countries',
    'fee_egp',
    'free_threshold_egp',
    'estimated_min_days',
    'estimated_max_days',
    'is_active',
  ],
};

function xmlEscape(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(val: string): string {
  return val
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function colIndexToLetter(index: number): string {
  let col = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function letterToColIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function neutralizeFormula(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function buildCsvBuffer(headers: string[], rows: Array<Record<string, unknown>>): Uint8Array {
  const lines: string[] = [headers.map((h) => csvSafeCell(h)).join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => csvSafeCell(r[h])).join(','));
  }
  // UTF-8 BOM ensures Microsoft Excel opens Arabic characters cleanly
  return strToU8('\uFEFF' + lines.join('\r\n'));
}

export function buildXlsxBuffer(sheetName: string, headers: string[], rows: Array<Record<string, unknown>>): Uint8Array {
  const safeSheet = sheetName.replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 30) || 'Sheet1';
  const allRows: string[][] = [
    headers.map((h) => String(h)),
    ...rows.map((r) => headers.map((h) => neutralizeFormula(r[h]))),
  ];

  const rowsXml = allRows
    .map((cells, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = cells
        .map((val, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${xmlEscape(safeSheet)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
</styleSheet>`;

  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(rootRels),
      'xl/workbook.xml': strToU8(workbook),
      'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
      'xl/styles.xml': strToU8(styles),
      'xl/worksheets/sheet1.xml': strToU8(worksheet),
    },
    { level: 6 }
  );
}

export function parseCsvText(rawText: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const text = rawText.replace(/^\uFEFF/, '');
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) table.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) table.push(row);

  if (table.length === 0) return { headers: [], rows: [] };
  const headers = table[0].map((h) => h.trim().toLowerCase());
  const rows = table.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      const v = (vals[idx] ?? '').trim();
      // Strip leading single quote added during CSV formula neutralization only for plain safe values? Keep raw trimmed.
      obj[h] = v;
    });
    return obj;
  });
  return { headers, rows };
}

export function parseXlsxBuffer(bytes: Uint8Array): { headers: string[]; rows: Array<Record<string, string>> } {
  // Zip bomb guard: limit individual uncompressed entries to 8 MB
  const entries = unzipSync(bytes, {
    filter(file) {
      return file.originalSize <= 8 * 1024 * 1024;
    },
  });

  const sharedStrings: string[] = [];
  const ssFile = entries['xl/sharedStrings.xml'];
  if (ssFile) {
    const ssXml = strFromU8(ssFile);
    const siRegex = /<si[^>]*>([\s\S]*?)<\/si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRegex.exec(ssXml)) !== null) {
      const tMatches = m[1].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
      const joined = tMatches
        .map((t) => xmlUnescape(t.replace(/<t[^>]*>|<\/t>/g, '')))
        .join('');
      sharedStrings.push(joined);
    }
  }

  const sheetFile =
    entries['xl/worksheets/sheet1.xml'] ||
    Object.entries(entries).find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1];
  if (!sheetFile) throw new Error('Invalid XLSX workbook: missing worksheet XML.');

  const xml = strFromU8(sheetFile);
  const table: string[][] = [];
  const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rMatch: RegExpExecArray | null;

  while ((rMatch = rowRegex.exec(xml)) !== null) {
    const cells: string[] = [];
    const cellRegex = /<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = cellRegex.exec(rMatch[1])) !== null) {
      const attrs = cMatch[1] || '';
      const inner = cMatch[2] || '';
      const refMatch = attrs.match(/r="([A-Z]+)\d+"/i);
      const colIdx = refMatch ? letterToColIndex(refMatch[1].toUpperCase()) : cells.length;
      const typeMatch = attrs.match(/t="([^"]+)"/i);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatches = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
        value = tMatches.map((t) => xmlUnescape(t.replace(/<t[^>]*>|<\/t>/g, ''))).join('');
      } else {
        const vMatch = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
        const rawV = vMatch ? xmlUnescape(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = safeInt(rawV, -1);
          value = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else {
          value = rawV;
        }
      }
      while (cells.length < colIdx) cells.push('');
      cells[colIdx] = value.trim();
    }
    if (cells.some((c) => c.length > 0)) table.push(cells);
  }

  if (table.length === 0) return { headers: [], rows: [] };
  const headers = table[0].map((h) => h.trim().toLowerCase());
  const rows = table.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (vals[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

export function egpStringToPiastres(raw: string): number | null {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function piastresToEgpString(piastres: unknown): string {
  const n = safeInt(piastres, 0);
  const whole = Math.floor(n / 100);
  const rem = Math.abs(n % 100);
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

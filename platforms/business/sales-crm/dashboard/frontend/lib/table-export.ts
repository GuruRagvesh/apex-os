"use client";

/**
 * Download one Sales Dashboard report as CSV or Excel (owner, 22 Dec 2026). A report is a title, column headings and rows, taken from
 * what the card shows with the filters on screen. No library: CSV is text, and Excel is a minimal .xlsx (one sheet, inline strings,
 * a stored zip) that Excel, Google Sheets and LibreOffice open.
 *
 * Spreadsheet formula injection: a text cell starting with = + - @ (or a tab / carriage return) gets a leading apostrophe in CSV, and is
 * always written as text, never a formula, in the .xlsx.
 */

export type ExportCell = string | number | null | undefined;
export interface ExportTable {
  title: string;
  columns: string[];
  rows: ExportCell[][];
}
export type ExportFormat = "csv" | "xlsx";

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: ExportCell): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(table: ExportTable): string {
  // A byte-order mark so Excel reads ₹, → and other non-ASCII text as UTF-8.
  return "\uFEFF" + [table.columns, ...table.rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// ---------- .xlsx ----------
const xml = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function columnName(index: number): string {
  let name = ""; let n = index + 1;
  while (n > 0) { const r = (n - 1) % 26; name = String.fromCharCode(65 + r) + name; n = Math.floor((n - 1) / 26); }
  return name;
}

function sheetXml(table: ExportTable): string {
  const rows = [table.columns, ...table.rows];
  const widths = table.columns.map((_, c) => Math.min(60, Math.max(8, ...rows.map((row) => String(row[c] ?? "").length + 2))));
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
    const ref = `${columnName(c)}${r + 1}`;
    const style = r === 0 ? ' s="1"' : "";
    if (typeof value === "number" && Number.isFinite(value) && r > 0) return `<c r="${ref}"><v>${value}</v></c>`;
    if (value == null || value === "") return `<c r="${ref}"${style}/>`;
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(String(value))}</t></is></c>`;
  }).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData></worksheet>`;
}

function sheetName(title: string) {
  return (title.replace(/[\\/?*[\]:]/g, " ").trim() || "Report").slice(0, 31);
}

function xlsxFiles(table: ExportTable): Array<[string, string]> {
  return [
    ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(sheetName(table.title))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ["xl/worksheets/sheet1.xml", sheetXml(table)],
  ];
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** A zip with every file stored (no compression): enough for a small workbook, and no dependency. */
export function storedZip(files: Array<[string, string]>): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  for (const [name, text] of files) {
    const nameBytes = enc.encode(name); const data = enc.encode(text); const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length); const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    const dir = new Uint8Array(46 + nameBytes.length); const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014B50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 20, true); dv.setUint16(8, 0x0800, true);
    dv.setUint32(16, crc, true); dv.setUint32(20, data.length, true); dv.setUint32(24, data.length, true); dv.setUint16(28, nameBytes.length, true);
    dv.setUint32(42, offset, true); dir.set(nameBytes, 46);
    parts.push(local, data); central.push(dir); offset += local.length + data.length;
  }
  const dirSize = central.reduce((sum, d) => sum + d.length, 0);
  const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054B50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, dirSize, true); ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end]; const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let at = 0; for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

export function toXlsx(table: ExportTable): Uint8Array {
  return storedZip(xlsxFiles(table));
}

// ---------- reading a table on screen ----------
/** The first table inside an element, as headings and cell text exactly as shown (links and buttons read as their text). */
export function tableFromElement(root: Element | null, title: string, options: { footer?: boolean } = {}): ExportTable | null {
  const table = root?.querySelector("table");
  if (!table) return null;
  const text = (cell: Element) => (cell.textContent ?? "").replace(/\s+/g, " ").trim();
  const columns = Array.from(table.querySelectorAll("thead th")).map(text);
  const rows = Array.from(table.querySelectorAll(options.footer ? "tbody tr, tfoot tr" : "tbody tr")).map((tr) => Array.from(tr.querySelectorAll("th, td")).map((cell) => {
    const value = text(cell);
    return /^-?\d+(\.\d+)?$/.test(value.replace(/,/g, "")) ? Number(value.replace(/,/g, "")) : value;
  }));
  return { title, columns, rows };
}

// ---------- saving ----------
export function exportFileName(title: string, format: ExportFormat, today = new Date()): string {
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const base = title.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "Report";
  return `${base}-${day}.${format}`;
}

export function downloadTable(table: ExportTable, format: ExportFormat) {
  const blob = format === "csv"
    ? new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" })
    : new Blob([toXlsx(table) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = exportFileName(table.title, format);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

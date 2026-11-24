"use client";

// Sales CRM — Report export/share output
// Ported from intern source (src/lib/report-output.ts). PDF export is
// fully functional (pure string/Blob generation, zero dependencies).
// Excel export is disabled: the intern source did `await import("xlsx")`
// inside downloadReportExport only when format === "excel" — but xlsx was
// removed pending an import/export package decision (see Step 1 security
// cleanup) and this step's instructions explicitly say not to add it back.
// The excel branch now throws a clear, catchable error instead of
// attempting the import, so the UI can surface a real message rather than
// a generic failure (see ExportModal.tsx / page.tsx's catch handling).

import { friendlyToken, humanizeLabel, isColourKey, isColourValue, isInternalKey, isOpaqueId } from "./display-safe";

export type ReportExportFormat = "excel" | "pdf";

export interface ReportExportAction {
  format: ReportExportFormat;
  fileName: string;
}

export interface ReportShareAction {
  targetType: "Individual" | "Team" | "Group";
  targetName: string;
}

export interface ReportArtifactSection {
  title: string;
  rows: Record<string, unknown>[];
  /** Label/value pairs drawn as a two-column table instead of a row table (a section of headline figures). */
  keyValue?: Record<string, unknown>;
  /** Drawn in a bordered section when the section has no rows (or no visible pairs). Without it an empty section is left out. */
  emptyMessage?: string;
}

export interface ReportArtifact {
  title: string;
  subtitle?: string;
  generatedBy?: string;
  generatedAt?: string;
  context?: Record<string, unknown>;
  summary?: Record<string, unknown>;
  filters?: Record<string, unknown>;
  sort?: Record<string, unknown>;
  sections?: ReportArtifactSection[];
  /** Put the report details (generated, context, applied filters) before the Executive Summary, as a formal report does. */
  metadataFirst?: boolean;
}

function sanitizeFileName(value: string) {
  return (value || "Sales_CRM_Report")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80) || "Sales_CRM_Report";
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapePdfText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function pdfSafeText(value: unknown) {
  return String(value ?? "")
    .replace(/₹/g, "INR ")
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\n]/g, "");
}

function humanizeKey(value: string) {
  return humanizeLabel(value, "title");
}

/** A report never shows an identifier or a colour code, under any heading: such a key is dropped, such a value reads "-". */
function hiddenKey(key: string) {
  return isInternalKey(key) || isColourKey(key);
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const parts = value.map(displayValue).filter((part) => part !== "-");
    return parts.length ? parts.join(", ") : "-";
  }
  if (typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !hiddenKey(key))
      .map(([key, entry]) => [key, displayValue(entry)] as const)
      .filter(([, shown]) => shown !== "-")
      .map(([key, shown]) => `${humanizeKey(key)}: ${shown}`);
    return parts.length ? parts.join("; ") : "-";
  }
  if (typeof value === "string" && (isOpaqueId(value) || isColourValue(value))) return "-";
  return pdfSafeText(typeof value === "string" ? friendlyToken(value) : value);
}

function formatGeneratedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return pdfSafeText(value);
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function wrapLine(value: string, maxLength = 40) {
  const words = pdfSafeText(value).split(/\s+/);
  const lines: string[] = [];
  let current = "";

  words.forEach((word) => {
    if (word.length > maxLength) {
      if (current) lines.push(current);
      for (let index = 0; index < word.length; index += maxLength) {
        lines.push(word.slice(index, index + maxLength));
      }
      current = "";
      return;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxLength) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = next;
    }
  });

  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const PAGE_MARGIN = 36;
const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2;
const CONTENT_BOTTOM = 58;
const BLUE = [0.09, 0.27, 0.55] as const;
const PALE_BLUE = [0.91, 0.95, 1] as const;
const GRID = [0.68, 0.75, 0.84] as const;
const BLACK = [0, 0, 0] as const;
type PdfColor = readonly [number, number, number];

interface PdfPage {
  commands: string[];
  y: number;
}

function color(colorValue: PdfColor, stroke = false) {
  return `${colorValue.join(" ")} ${stroke ? "RG" : "rg"}`;
}

function pdfY(top: number, height = 0) {
  return PAGE_HEIGHT - top - height;
}

function textCommand(text: string, x: number, top: number, size = 9, bold = false, textColor: PdfColor = BLACK) {
  return `${color(textColor)} BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${pdfY(top, size).toFixed(2)} Tm (${escapePdfText(pdfSafeText(text))}) Tj ET`;
}

function rectCommand(x: number, top: number, width: number, height: number, fill?: PdfColor, stroke: PdfColor = GRID) {
  const paint = fill ? "B" : "S";
  return `${fill ? `${color(fill)} ` : ""}${color(stroke, true)} 0.7 w ${x.toFixed(2)} ${pdfY(top, height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re ${paint}`;
}

function lineCommand(x1: number, top1: number, x2: number, top2: number, stroke: PdfColor = GRID, width = 0.7) {
  return `${color(stroke, true)} ${width} w ${x1.toFixed(2)} ${pdfY(top1).toFixed(2)} m ${x2.toFixed(2)} ${pdfY(top2).toFixed(2)} l S`;
}

function newPage(): PdfPage {
  return { commands: [rectCommand(24, 24, PAGE_WIDTH - 48, PAGE_HEIGHT - 48, undefined, BLUE)], y: 42 };
}

function addWrappedText(page: PdfPage, value: string, x: number, top: number, width: number, options?: { size?: number; bold?: boolean; color?: PdfColor; lineHeight?: number }) {
  const size = options?.size ?? 9;
  const lineHeight = options?.lineHeight ?? size + 3;
  const maxChars = Math.max(8, Math.floor(width / (size * 0.52)));
  const lines = wrapLine(value, maxChars);
  lines.forEach((line, index) => page.commands.push(textCommand(line, x, top + index * lineHeight, size, options?.bold, options?.color)));
  return lines.length * lineHeight;
}

function addPageHeader(page: PdfPage, artifact: ReportArtifact, firstPage: boolean) {
  if (firstPage) {
    page.commands.push(textCommand(artifact.title, PAGE_MARGIN, 48, 20, true, BLUE));
    page.commands.push(textCommand(artifact.subtitle || "Sales CRM report export", PAGE_MARGIN, 75, 10, false, BLACK));
    page.commands.push(lineCommand(PAGE_MARGIN, 96, PAGE_WIDTH - PAGE_MARGIN, 96, BLUE, 1.4));
    page.y = 112;
  } else {
    page.commands.push(textCommand(artifact.title, PAGE_MARGIN, 43, 11, true, BLUE));
    page.commands.push(lineCommand(PAGE_MARGIN, 61, PAGE_WIDTH - PAGE_MARGIN, 61, BLUE, 1));
    page.y = 76;
  }
}

function addSectionHeading(page: PdfPage, title: string) {
  page.commands.push(rectCommand(PAGE_MARGIN, page.y, CONTENT_WIDTH, 25, PALE_BLUE, BLUE));
  page.commands.push(textCommand(title, PAGE_MARGIN + 9, page.y + 7, 11, true, BLUE));
  page.y += 33;
}

function ensureSpace(pages: PdfPage[], artifact: ReportArtifact, needed: number) {
  let page = pages[pages.length - 1];
  if (page.y + needed <= PAGE_HEIGHT - CONTENT_BOTTOM) return page;
  page = newPage();
  addPageHeader(page, artifact, false);
  pages.push(page);
  return page;
}

/** A bordered section that only says there is nothing to show; its heading and message never clip. */
function addEmptySection(pages: PdfPage[], artifact: ReportArtifact, title: string, message: string) {
  let page = ensureSpace(pages, artifact, 90);
  addSectionHeading(page, title);
  const lines = wrapLine(message, Math.floor((CONTENT_WIDTH - 16) / 4.7));
  const height = Math.max(28, lines.length * 12 + 14);
  page = ensureSpace(pages, artifact, height + 4);
  page.commands.push(rectCommand(PAGE_MARGIN, page.y, CONTENT_WIDTH, height));
  addWrappedText(page, message, PAGE_MARGIN + 8, page.y + 9, CONTENT_WIDTH - 16, { size: 9, color: BLACK });
  page.y += height + 12;
}

function addKeyValueTable(pages: PdfPage[], artifact: ReportArtifact, title: string, data?: Record<string, unknown>, emptyMessage?: string) {
  const entries = Object.entries(data || {}).filter(([key, value]) => !hiddenKey(key) && !(typeof value === "string" && (isOpaqueId(value) || isColourValue(value))));
  if (!entries.length) {
    if (emptyMessage) addEmptySection(pages, artifact, title, emptyMessage);
    return;
  }
  let page = ensureSpace(pages, artifact, 70);
  addSectionHeading(page, title);
  const labelWidth = 190;
  for (const [key, rawValue] of entries) {
    const value = displayValue(rawValue);
    const valueLines = wrapLine(value, Math.floor((CONTENT_WIDTH - labelWidth - 16) / 4.7));
    const rowHeight = Math.max(24, valueLines.length * 12 + 10);
    page = ensureSpace(pages, artifact, rowHeight + 4);
    page.commands.push(rectCommand(PAGE_MARGIN, page.y, labelWidth, rowHeight, PALE_BLUE));
    page.commands.push(rectCommand(PAGE_MARGIN + labelWidth, page.y, CONTENT_WIDTH - labelWidth, rowHeight));
    page.commands.push(textCommand(humanizeKey(key), PAGE_MARGIN + 8, page.y + 7, 9, true, BLUE));
    addWrappedText(page, value, PAGE_MARGIN + labelWidth + 8, page.y + 7, CONTENT_WIDTH - labelWidth - 16, { size: 9, color: BLACK });
    page.y += rowHeight;
  }
  page.y += 12;
}

function tableColumns(rows: Record<string, unknown>[]) {
  const columns: string[] = [];
  rows.forEach((row) => Object.keys(row).forEach((key) => { if (!hiddenKey(key) && !columns.includes(key)) columns.push(key); }));
  return columns;
}

function columnWidths(columns: string[]) {
  if (!columns.length) return [];
  const weights = columns.map((column) => Math.min(2.2, Math.max(1, humanizeKey(column).length / 11)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => CONTENT_WIDTH * weight / total);
}

function addTableHeader(page: PdfPage, columns: string[], widths: number[]) {
  const headerHeight = 30;
  let x = PAGE_MARGIN;
  columns.forEach((column, index) => {
    page.commands.push(rectCommand(x, page.y, widths[index], headerHeight, PALE_BLUE, BLUE));
    addWrappedText(page, humanizeKey(column), x + 5, page.y + 7, widths[index] - 10, { size: columns.length > 7 ? 6.5 : 8, bold: true, color: BLUE, lineHeight: 8 });
    x += widths[index];
  });
  page.y += headerHeight;
}

function addDataTable(pages: PdfPage[], artifact: ReportArtifact, title: string, rawRows: Record<string, unknown>[], emptyMessage?: string) {
  const rows = rawRows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, displayValue(value)])));
  const columns = rows.length ? tableColumns(rows) : [];
  if (!rows.length || !columns.length) {
    if (emptyMessage) addEmptySection(pages, artifact, title, emptyMessage);
    return;
  }
  const widths = columnWidths(columns);
  const fontSize = columns.length > 8 ? 6 : columns.length > 6 ? 7 : 8;
  let page = ensureSpace(pages, artifact, 88);
  addSectionHeading(page, title);
  addTableHeader(page, columns, widths);

  for (const row of rows) {
    const cellLines = columns.map((column, index) => wrapLine(displayValue(row[column]), Math.max(6, Math.floor((widths[index] - 10) / (fontSize * 0.52)))));
    const rowHeight = Math.max(24, Math.max(...cellLines.map((lines) => lines.length)) * (fontSize + 3) + 10);
    if (page.y + rowHeight > PAGE_HEIGHT - CONTENT_BOTTOM) {
      page = newPage();
      addPageHeader(page, artifact, false);
      pages.push(page);
      addSectionHeading(page, `${title} (continued)`);
      addTableHeader(page, columns, widths);
    }
    let x = PAGE_MARGIN;
    columns.forEach((column, index) => {
      page.commands.push(rectCommand(x, page.y, widths[index], rowHeight));
      cellLines[index].forEach((line, lineIndex) => {
        page.commands.push(textCommand(line, x + 5, page.y + 7 + lineIndex * (fontSize + 3), fontSize, false, BLACK));
      });
      x += widths[index];
    });
    page.y += rowHeight;
  }
  page.y += 12;
}

function serializePdf(pages: PdfPage[], artifact: ReportArtifact) {
  pages.forEach((page, pageIndex) => {
    page.commands.push(lineCommand(PAGE_MARGIN, PAGE_HEIGHT - 48, PAGE_WIDTH - PAGE_MARGIN, PAGE_HEIGHT - 48, BLUE, 0.7));
    page.commands.push(textCommand("Sales CRM - Confidential", PAGE_MARGIN, PAGE_HEIGHT - 42, 7, false, BLACK));
    page.commands.push(textCommand(`Page ${pageIndex + 1} of ${pages.length}`, PAGE_WIDTH - 93, PAGE_HEIGHT - 42, 7, false, BLACK));
  });

  const pageObjectStart = 3;
  const fontRegularId = pageObjectStart + pages.length * 2;
  const fontBoldId = fontRegularId + 1;
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${pageObjectStart + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  ];
  pages.forEach((page, index) => {
    const contentId = pageObjectStart + index * 2 + 1;
    const stream = page.commands.join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const metadata = `<< /Title (${escapePdfText(pdfSafeText(artifact.title))}) /Author (${escapePdfText(pdfSafeText(artifact.generatedBy || "Sales CRM"))}) /Subject (Sales CRM formal report) >>`;
  objects.push(metadata);
  const infoId = objects.length;

  let output = "%PDF-1.4\n%Sales CRM formal report\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => { output += `${String(offset).padStart(10, "0")} 00000 n \n`; });
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return output;
}

export function buildReportPdf(artifact: ReportArtifact) {
  const generatedAt = artifact.generatedAt || new Date().toISOString();
  const pages = [newPage()];
  addPageHeader(pages[0], artifact, true);
  addKeyValueTable(pages, artifact, "Document Information", {
    generatedAt: formatGeneratedAt(generatedAt),
    generatedBy: artifact.generatedBy || "Sales CRM",
  });
  if (artifact.metadataFirst) {
    addKeyValueTable(pages, artifact, "Report Context", artifact.context);
    addKeyValueTable(pages, artifact, "Applied Filters", artifact.filters);
    addKeyValueTable(pages, artifact, "Executive Summary", artifact.summary);
  } else {
    addKeyValueTable(pages, artifact, "Executive Summary", artifact.summary);
    addKeyValueTable(pages, artifact, "Report Context", artifact.context);
    addKeyValueTable(pages, artifact, "Applied Filters", artifact.filters);
  }
  addKeyValueTable(pages, artifact, "Sort Order", artifact.sort);
  (artifact.sections || []).forEach((section) => {
    if (section.keyValue) addKeyValueTable(pages, artifact, section.title, section.keyValue, section.emptyMessage);
    else addDataTable(pages, artifact, section.title, section.rows, section.emptyMessage);
  });
  return serializePdf(pages, artifact);
}

export async function downloadReportExport(action: ReportExportAction, artifact: ReportArtifact) {
  const baseName = sanitizeFileName(action.fileName || artifact.title);

  if (action.format === "excel") {
    throw new Error("Excel export is disabled until the import/export package is approved. Use PDF export instead.");
  }

  const fileName = `${baseName}.pdf`;
  downloadBlob(new Blob([buildReportPdf(artifact)], { type: "application/pdf" }), fileName);
  return fileName;
}

export async function createSharePackage(action: ReportShareAction, artifact: ReportArtifact) {
  const generatedAt = new Date().toISOString();
  const token = `salescrm-share-${sanitizeFileName(artifact.title).toLowerCase()}-${Date.now()}`;
  const payload = {
    token,
    targetType: action.targetType,
    targetName: action.targetName,
    generatedAt,
    artifact: {
      ...artifact,
      generatedAt: artifact.generatedAt || generatedAt,
    },
  };
  const fileName = `${sanitizeFileName(artifact.title)}_share_package.json`;

  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    fileName,
  );

  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(`${token}\n${JSON.stringify(payload, null, 2)}`);
      copied = true;
    } catch {
      copied = false;
    }
  }

  return { fileName, token, copied };
}

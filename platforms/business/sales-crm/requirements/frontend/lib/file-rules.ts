// Sales CRM Requirements — what a purchase-order file may be, checked in the browser before anything is sent.
// The server checks again (type, size, content, name) and is the authority; this only saves a round trip and explains the rule.

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_FILE_TYPES: ReadonlyArray<{ mime: string; extensions: readonly string[]; label: string }> = [
  { mime: "application/pdf", extensions: ["pdf"], label: "PDF" },
  { mime: "application/msword", extensions: ["doc"], label: "Word" },
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extensions: ["docx"], label: "Word" },
  { mime: "application/vnd.ms-excel", extensions: ["xls"], label: "Excel" },
  { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extensions: ["xlsx"], label: "Excel" },
  { mime: "image/png", extensions: ["png"], label: "PNG" },
  { mime: "image/jpeg", extensions: ["jpg", "jpeg"], label: "JPEG" },
];

/** The `accept` list of the file picker (a hint only). */
export const FILE_ACCEPT = ALLOWED_FILE_TYPES.flatMap((type) => type.extensions.map((extension) => `.${extension}`)).join(",");

export const FILE_RULE_TEXT = "PDF, Word, Excel, PNG or JPEG, up to 10 MB";

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The reason a chosen file cannot be uploaded, or null when it may be. */
export function fileProblem(file: { name: string; size: number; type: string } | null | undefined): string | null {
  if (!file) return "Choose a file to upload";
  if (file.size === 0) return "The file is empty";
  if (file.size > MAX_FILE_BYTES) return "The file is larger than 10 MB";
  const extension = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  const type = ALLOWED_FILE_TYPES.find((item) => item.mime === file.type.toLowerCase());
  if (!type) return `This file type is not allowed. Use ${FILE_RULE_TEXT}`;
  if (!type.extensions.includes(extension)) return "The file extension does not match its type";
  return null;
}

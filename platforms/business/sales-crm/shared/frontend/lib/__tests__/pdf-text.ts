/** The visible text of every string drawn in a generated PDF (test helper; the PDF is plain text objects, so this is exact). */
export const pdfText = (pdf: string): string => [...pdf.matchAll(/\((.*?)\) Tj ET/g)].map((match) => match[1].replace(/\\([()\\])/g, "$1")).join("\n");

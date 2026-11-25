import { ALLOWED_FILE_TYPES, FILE_ACCEPT, MAX_FILE_BYTES, fileProblem, formatFileSize } from "../lib/file-rules";

const f = (name: string, size: number, type: string) => ({ name, size, type });

describe("browser-side file rules (the server decides again)", () => {
  it("allows exactly PDF, Word, Excel, PNG and JPEG", () => {
    expect(ALLOWED_FILE_TYPES.map((t) => t.mime).sort()).toEqual([
      "application/msword", "application/pdf", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png",
    ]);
    expect(FILE_ACCEPT).toBe(".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg");
  });

  it("explains each refusal and accepts a good file at the limit", () => {
    expect(fileProblem(null)).toBe("Choose a file to upload");
    expect(fileProblem(f("a.pdf", 0, "application/pdf"))).toBe("The file is empty");
    expect(fileProblem(f("a.pdf", MAX_FILE_BYTES + 1, "application/pdf"))).toBe("The file is larger than 10 MB");
    expect(fileProblem(f("a.pdf", 10, "application/octet-stream"))).toMatch(/not allowed/);
    expect(fileProblem(f("a.pdf", 10, ""))).toMatch(/not allowed/);
    expect(fileProblem(f("a.exe", 10, "application/pdf"))).toBe("The file extension does not match its type");
    expect(fileProblem(f("noextension", 10, "application/pdf"))).toBe("The file extension does not match its type");
    expect(fileProblem(f("A.PDF", MAX_FILE_BYTES, "Application/PDF"))).toBeNull();
  });

  it("formats sizes", () => {
    expect([formatFileSize(10), formatFileSize(2048), formatFileSize(5 * 1024 * 1024), formatFileSize(-1)]).toEqual(["10 B", "2 KB", "5.0 MB", ""]);
  });
});

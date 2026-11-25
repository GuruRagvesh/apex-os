// Hands a downloaded Blob to the browser as a file. The only place in this package that touches object URLs.

export function saveBlobAsFile(blob: Blob, fileName: string): void {
  const address = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = address;
    link.download = fileName;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Revoked on the next turn so the browser has started the save.
    setTimeout(() => URL.revokeObjectURL(address), 0);
  }
}

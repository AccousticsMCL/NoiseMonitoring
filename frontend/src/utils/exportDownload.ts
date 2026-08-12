/** Trigger a file download in the browser. */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after the browser has picked up the blob (immediate revoke can cancel saves).
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

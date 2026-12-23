/**
 * Browser-side download & printable HTML report helpers.
 */

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Opens a self-contained printable HTML trip report in a new tab.
 * Falls back to downloading the `.html` file if popups are blocked.
 */
export function openPrintableHtmlReport(html: string, fallbackFilename: string): boolean {
  if (typeof window === 'undefined') return false;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) {
    triggerTextDownload(html, fallbackFilename, 'text/html;charset=utf-8');
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return false;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

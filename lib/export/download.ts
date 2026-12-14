/** Saves bytes that were built in this tab as a file. Nothing is sent anywhere. */
export function downloadBytes(bytes: Uint8Array<ArrayBuffer>, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Released after the browser has had time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

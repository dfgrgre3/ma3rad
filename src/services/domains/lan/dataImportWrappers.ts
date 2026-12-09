import { DynamicDataService } from '../../infrastructure/data/DynamicDataService';
import type { ParsedSpreadsheetSheet } from '../../infrastructure/data/SpreadsheetImportService';

/**
 * Workbook imports carry an ArrayBuffer, which JSON cannot transport over the LAN. The client sends
 * it base64-encoded; the Host decodes it and runs the real import (the buffer only feeds the source hash).
 */
export class DynamicImportHostOps {
  importSheets(bufferBase64: string, fileName: string, sheets: ParsedSpreadsheetSheet[], requestedType?: string) {
    const bytes = Uint8Array.from(atob(bufferBase64), (c) => c.charCodeAt(0));
    return new DynamicDataService().importSheets(bytes.buffer as ArrayBuffer, fileName, sheets, requestedType);
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

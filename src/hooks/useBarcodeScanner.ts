import { useEffect, useRef } from 'react';
import { IntegrationHubService } from '../services/shared/IntegrationHubService';

/**
 * Keyboard-wedge barcode scanner listener. USB/Bluetooth scanners type the
 * code fast and finish with Enter/Tab. A burst of printable characters with
 * < maxIntervalMs between keystrokes and total length >= minLength is treated
 * as a scan; slower human typing is ignored. When the burst qualifies, the
 * terminating key is swallowed so forms don't submit mid-scan.
 */
export function useBarcodeScanner(onScan: (code: string) => void, enabled = true): void {
  const callbackRef = useRef(onScan);
  callbackRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    const hub = new IntegrationHubService();
    let buffer = '';
    let lastAt = 0;

    const flush = (e: KeyboardEvent) => {
      const code = buffer;
      buffer = '';
      if (!code) return false;
      const cfg = hub.getScannerConfig();
      if (code.length >= cfg.minLength) {
        e.preventDefault();
        callbackRef.current(code);
        return true;
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) { buffer = ''; return; }
      const now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        flush(e);
        return;
      }
      if (e.key === 'Escape' || e.key === 'Backspace') { buffer = ''; return; }
      if (e.key.length !== 1) return;
      if (now - lastAt > hub.getScannerConfig().maxIntervalMs) buffer = '';
      lastAt = now;
      // In editable fields we still buffer (scan-to-search), but never
      // preventDefault printable keys — the field receives them normally.
      buffer += e.key;
      if (buffer.length > 128) buffer = buffer.slice(-128);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [enabled]);
}

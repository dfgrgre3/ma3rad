import React, { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { IntegrationHubService } from '../../services/shared/IntegrationHubService';
import { useToast } from '../ui/Toast';
import { AuthService } from '../../services/domains/auth/AuthService';

/**
 * Global keyboard-wedge scan bridge: mounted once inside the router. A scan
 * resolves through IntegrationHubService (load unit → product → document
 * number) and navigates to the matching detail page.
 */
export const BarcodeScanBridge: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const hub = React.useMemo(() => new IntegrationHubService(), []);
  const user = AuthService.getCurrentUser();

  const onScan = useCallback((code: string) => {
    try {
      const hit = hub.resolveScannedCode(code);
      if (hit) {
        toast.success(`مسح: ${hit.label}`);
        navigate(hit.to);
      } else {
        toast.warning(`باركود غير معروف: ${code}`);
      }
    } catch {
      // Resolution is best-effort; never break typing because of a scan.
    }
  }, [hub, navigate, toast]);

  useBarcodeScanner(onScan, !!user);
  return null;
};

export default BarcodeScanBridge;

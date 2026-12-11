import { useEffect, useState } from 'react';
import { PlatformControlOverridesService } from '../../../../../services/domains/platform/PlatformControlOverridesService';
import type { CommandHistoryItem } from '../FullControlCommandsTab';

/** Form state + history for the "instant commands to tenants" tab. */
export function useCommandCenter(active: boolean) {
  const [commandTenantId, setCommandTenantId] = useState<string>('GLOBAL');
  const [commandType, setCommandType] = useState<string>('OPEN_PAGE');
  const [commandPath, setCommandPath] = useState<string>('/dashboard');
  const [commandMessage, setCommandMessage] = useState<string>('');
  const [commandTitle, setCommandTitle] = useState<string>('');
  const [commandUrl, setCommandUrl] = useState<string>('');
  const [sendingCommand, setSendingCommand] = useState(false);
  const [commandHistory, setCommandHistory] = useState<CommandHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadCommandHistory = async () => {
    setHistoryLoading(true);
    try {
      setCommandHistory((await PlatformControlOverridesService.fetchCommandHistory()) as CommandHistoryItem[]);
    } catch {
      // السجل عرضي فقط — لا نعطل إرسال الأوامر عند تعذر قراءته.
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (active) void loadCommandHistory();
  }, [active]);

  return {
    commandTenantId,
    setCommandTenantId,
    commandType,
    setCommandType,
    commandPath,
    setCommandPath,
    commandMessage,
    setCommandMessage,
    commandTitle,
    setCommandTitle,
    commandUrl,
    setCommandUrl,
    sendingCommand,
    setSendingCommand,
    commandHistory,
    historyLoading,
    loadCommandHistory,
  };
}

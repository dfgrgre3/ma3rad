import { useEffect, useState } from 'react';
import { ChangeLogService, type ChangeLogEntry } from '../../../../../services/domains/platform/ChangeLogService';

export function useChangelogEntries(active: boolean) {
  const [entries, setEntries] = useState<ChangeLogEntry[]>([]);
  useEffect(() => {
    if (!active) return;
    void ChangeLogService.getMergedRecentEntries(100)
      .then(setEntries)
      .catch(() => setEntries(ChangeLogService.getRecentEntries(100)));
  }, [active]);
  return entries;
}

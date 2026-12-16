import { useLeavePageBase } from './useLeavePageBase';
import { useLeavePagePart2 } from './useLeavePagePart2';
import { useLeavePagePart3 } from './useLeavePagePart3';

export function useLeavePage() {
  const p0 = useLeavePageBase();
  const p1 = useLeavePagePart2({ ...p0 });
  const p2 = useLeavePagePart3({ ...p0, ...p1 });

  return {
    ...p0,
    ...p1,
    ...p2,
  };
}

export type LeavePageContext = ReturnType<typeof useLeavePage>;

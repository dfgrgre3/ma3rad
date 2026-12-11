import { useReturnsPageBase } from './useReturnsPageBase';
import { useReturnsPagePart2 } from './useReturnsPagePart2';
import { useReturnsPagePart3 } from './useReturnsPagePart3';

export function useReturnsPage() {
  const p0 = useReturnsPageBase();
  const p1 = useReturnsPagePart2({ ...p0 });
  const p2 = useReturnsPagePart3({ ...p0, ...p1 });

  return {
    ...p0,
    ...p1,
    ...p2,
  };
}

export type ReturnsPageContext = ReturnType<typeof useReturnsPage>;

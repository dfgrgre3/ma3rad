import { useOrderDetailBase } from './useOrderDetailBase';
import { useOrderDetailPart2 } from './useOrderDetailPart2';
import { useOrderDetailPart3 } from './useOrderDetailPart3';

export function useOrderDetail() {
  const p0 = useOrderDetailBase();
  const p1 = useOrderDetailPart2({ ...p0 });
  const p2 = useOrderDetailPart3({ ...p0, ...p1 });

  return {
    ...p0,
    ...p1,
    ...p2,
  };
}

export type OrderDetailContext = ReturnType<typeof useOrderDetail>;

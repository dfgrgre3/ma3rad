import { useEmployeeContractsBase } from './useEmployeeContractsBase';
import { useEmployeeContractsPart2 } from './useEmployeeContractsPart2';

export function useEmployeeContracts() {
  const p0 = useEmployeeContractsBase();
  const p1 = useEmployeeContractsPart2({ ...p0 });

  return {
    ...p0,
    ...p1,
  };
}

export type EmployeeContractsContext = ReturnType<typeof useEmployeeContracts>;

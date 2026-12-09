import { createRoutedByOps } from '../lan/routedService';
import { CompanyService } from './CompanyService';

/** Company writes also sync identity fields into system_settings, so they execute on the Host (`company.*`). */
export const COMPANY_LAN_OPS = ['createCompany', 'updateCompany', 'deactivateCompany'] as const satisfies readonly (keyof CompanyService)[];
export type RoutedCompanyService = {
  [K in keyof CompanyService]: K extends typeof COMPANY_LAN_OPS[number]
    ? (...args: Parameters<CompanyService[K]>) => Promise<ReturnType<CompanyService[K]>>
    : CompanyService[K];
};
export const createRoutedCompanyService = () => createRoutedByOps(new CompanyService(), 'company', COMPANY_LAN_OPS) as unknown as RoutedCompanyService;

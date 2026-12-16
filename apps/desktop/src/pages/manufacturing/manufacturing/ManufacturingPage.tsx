import React, { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ManufacturingTabShell } from './ManufacturingTabShell';
import { OverviewTab } from './tabs/OverviewTab';
import { isManufacturingTab, manufacturingTabPath } from './manufacturingShared';

export { EMPTY_DATA } from './manufacturingShared';
export type { ManufacturingData, ManufacturingTab } from './manufacturingShared';

/** صفحة النظرة العامة. الروابط القديمة /manufacturing?tab=x تُحوَّل إلى صفحة التبويب المستقلة. */
export const ManufacturingPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const legacy = searchParams.get('tab');
  useEffect(() => {
    if (isManufacturingTab(legacy) && legacy !== 'overview') {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      const qs = next.toString();
      navigate(manufacturingTabPath(legacy) + (qs ? `?${qs}` : ''), { replace: true });
    }
  }, [legacy, searchParams, navigate]);
  return <ManufacturingTabShell tab="overview">{(shared) => <OverviewTab {...shared} />}</ManufacturingTabShell>;
};

import React from 'react';
import { AlertTriangle, CalendarClock, MapPin, Wrench } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { formatNumber, amountLabel } from '../facilityHelpers';
import { Summary } from './Summary';

interface Props {
  ctx: FacilityContext;
}

export const FacilitySummaryCards: React.FC<Props> = ({ ctx }) => {
  const { contracts, dueSafety, locations, maintenanceSchedules, maintenanceSpend, openCount, overdueContracts } = ctx;
  return (
    <>
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Summary icon={MapPin} label="المواقع النشطة" value={formatNumber(locations.filter((i) => !i.archivedAt).length)} accent="teal" />
        <Summary icon={Wrench} label="أوامر عمل مفتوحة" value={formatNumber(openCount)} sub={`${formatNumber(maintenanceSchedules.filter((item) => item.nextDueDate <= new Date().toISOString().slice(0, 10)).length)} صيانة وقائية مستحقة`} accent="amber" />
        <Summary icon={CalendarClock} label="عقود تحتاج متابعة" value={formatNumber(overdueContracts)} sub={`${contracts.filter((item) => item.nextPaymentDate && item.nextPaymentDate <= new Date().toISOString().slice(0, 10)).length} دفعة مستحقة`} accent="blue" />
        <Summary icon={AlertTriangle} label="ملاحظات سلامة مفتوحة" value={formatNumber(dueSafety)} sub={`تكلفة الصيانة المسجلة ${amountLabel(maintenanceSpend)}`} accent="rose" />
      </section>
    </>
  );
};

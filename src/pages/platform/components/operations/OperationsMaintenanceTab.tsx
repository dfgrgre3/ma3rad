import React from 'react';
import { X } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { EmptyState } from '../../../../components/ui/StateViews';

interface OperationsMaintenanceTabProps {
  maintenanceWindows: any[];
  getMaintStatusBadge: (status: any) => React.ReactNode;
  formatDateTime: (iso: string) => string;
  canManageOperations: boolean;
  handleCancelMaintenance: (id: string) => void;
}

export const OperationsMaintenanceTab: React.FC<OperationsMaintenanceTabProps> = ({
  maintenanceWindows,
  getMaintStatusBadge,
  formatDateTime,
  canManageOperations,
  handleCancelMaintenance,
}) => {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {maintenanceWindows.length === 0 ? (
          <div className="col-span-full py-12 text-center bg-primary/30 rounded-lg border border-line-strong">
            <EmptyState title="لا توجد نوافذ صيانة مجدولة حالياً" />
          </div>
        ) : (
          maintenanceWindows.map((mw) => (
            <div key={mw.id} className="bg-primary/60 p-4 rounded-lg border border-line-strong space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-semibold text-muted">{mw.title}</h4>
                  <div className="text-xs text-muted mt-0.5">أنشئت بواسطة: {mw.createdBy}</div>
                </div>
                {getMaintStatusBadge(mw.status)}
              </div>
              {mw.description && <p className="text-xs text-muted leading-relaxed">{mw.description}</p>}
              <div className="bg-primary p-2.5 rounded border border-line-strong/80 text-xs space-y-1 text-muted">
                <div>من: <span className="font-semibold text-muted">{formatDateTime(mw.startsAt)}</span></div>
                <div>إلى: <span className="font-semibold text-muted">{formatDateTime(mw.endsAt)}</span></div>
              </div>
              <div>
                <div className="text-xs text-muted mb-1">الخدمات المتأثرة:</div>
                <div className="flex flex-wrap gap-1">
                  {mw.affectedServices.map((srv: string, idx: number) => (
                    <span key={idx} className="px-2 py-0.5 rounded text-[11px] bg-primary text-muted font-mono">
                      {srv}
                    </span>
                  ))}
                </div>
              </div>
              {mw.status === 'SCHEDULED' && canManageOperations && (
                <div className="pt-2 border-t border-line-strong/60 flex justify-end">
                  <Button variant="danger" size="sm" onClick={() => handleCancelMaintenance(mw.id)}>
                    <X className="w-3.5 h-3.5 ml-1" />
                    إلغاء نافذة الصيانة
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

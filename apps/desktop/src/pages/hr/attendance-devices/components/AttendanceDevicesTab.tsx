import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { AttendanceDeviceService } from '../../../../services/domains/hr/AttendanceDeviceService';

interface AttendanceDevicesTabProps {
  devices: any[];
  branches: any[];
  setMapCodeOpen: (open: boolean) => void;
  run: (fn: () => void | Promise<void>, successMessage?: string) => void;
  routedAttendanceDeviceService: any;
  setNotice: (msg: string) => void;
  deviceTypeLabel: Record<string, string>;
  syncStatusLabel: Record<string, string>;
  money: (n: number) => string;
  startEditDevice: (device: any) => void;
  setErrorLogDevice: (device: any) => void;
  editingDeviceId: string | null;
  resetDeviceForm: () => void;
  deviceForm: any;
  setDeviceForm: React.Dispatch<React.SetStateAction<any>>;
  saveDevice: () => void;
}

export const AttendanceDevicesTab: React.FC<AttendanceDevicesTabProps> = ({
  devices,
  branches,
  setMapCodeOpen,
  run,
  routedAttendanceDeviceService,
  setNotice,
  deviceTypeLabel,
  syncStatusLabel,
  money,
  startEditDevice,
  setErrorLogDevice,
  editingDeviceId,
  resetDeviceForm,
  deviceForm,
  setDeviceForm,
  saveDevice,
}) => {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_380px]">
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm font-black">الأجهزة ({devices.length})</h2>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setMapCodeOpen(true)}
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted"
            >
              ربط كود الجهاز بالموظف
            </button>
            <button
              onClick={() => run(async () => {
                const res = await routedAttendanceDeviceService.retryUnsyncedRecords();
                setNotice(`تمت إعادة إرسال غير المزامن: ${res.processed} معالَج، ${res.errors} أخطاء.`);
              })}
              className="rounded-lg border border-accent-border bg-accent-soft px-3 py-1.5 text-xs font-bold text-primary hover:bg-accent-soft/80"
            >
              إعادة إرسال غير المزامن
            </button>
          </div>
        </div>
        <DataTable
          ariaLabel="الأجهزة"
          rows={devices}
          rowKey={(device) => device.id}
          dense
          columns={[
            {
              key: 'device', header: 'الجهاز',
              render: (device) => (
                <span>
                  <span className="font-bold block">{device.deviceName}</span>
                  <span className="font-mono text-[10px] text-muted">{device.deviceCode}</span>
                </span>
              ),
            },
            { key: 'type', header: 'النوع', render: (device) => deviceTypeLabel[device.deviceType] || device.deviceType },
            { key: 'branch', header: 'الفرع', render: (device) => device.branchName },
            {
              key: 'conn', header: 'الاتصال',
              render: (device) => (
                <span>
                  <span className="block">{device.ipAddress || '—'}{device.port ? `:${device.port}` : ''}</span>
                  {device.geoFenceRadiusMeters > 0 && <span className="text-muted">نطاق {money(device.geoFenceRadiusMeters)} م</span>}
                </span>
              ),
            },
            {
              key: 'status', header: 'الحالة',
              render: (device) => (
                <span>
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${device.isActive ? 'border-success-border bg-success-soft text-success' : 'border-line bg-surface-muted text-muted'}`}>{device.isActive ? 'نشط' : 'موقوف'}</span>
                  <span className={`mt-1 block text-[10px] font-bold ${device.syncStatus === 'ERROR' ? 'text-danger' : 'text-muted'}`}>{syncStatusLabel[device.syncStatus]}</span>
                  {device.lastError && <span className="mt-0.5 block max-w-[140px] truncate text-[10px] text-danger" title={device.lastError}>{device.lastError}</span>}
                </span>
              ),
            },
            { key: 'sync', header: 'آخر مزامنة', render: (device) => <span className="tabular-nums">{device.lastSyncAt ? device.lastSyncAt.slice(0, 16).replace('T', ' ') : '—'}</span> },
            {
              key: 'actions', header: 'إجراءات',
              render: (device) => (
                <div className="flex flex-wrap gap-1">
                  <button onClick={() => startEditDevice(device)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">تعديل</button>
                  <button
                    onClick={() => run(() => {
                      const res = AttendanceDeviceService.testDeviceConnection(device.id);
                      if (!res.ok) throw new Error(res.message);
                      setNotice(`${res.message} (${res.latencyMs}ms)`);
                    })}
                    className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted"
                  >
                    اختبار الاتصال
                  </button>
                  <button
                    onClick={() => run(async () => {
                      const res = await routedAttendanceDeviceService.retryUnsyncedRecords(device.id);
                      setNotice(`مزامنة ${device.deviceName}: ${res.processed} معالَج.`);
                    })}
                    className="rounded border border-accent-border px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent-soft"
                  >
                    مزامنة
                  </button>
                  <button
                    onClick={() => setErrorLogDevice(device)}
                    className="rounded border border-line px-2 py-1 text-[10px] font-bold text-muted hover:text-ink"
                  >
                    سجل الأعطال
                  </button>
                  <button onClick={() => run(() => routedAttendanceDeviceService.updateAttendanceDevice(device.id, { isActive: !device.isActive }), device.isActive ? 'تم تعطيل الجهاز.' : 'تم تفعيل الجهاز.')} className="rounded border border-accent-border px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent-soft">{device.isActive ? 'تعطيل' : 'تفعيل'}</button>
                  <button onClick={() => { if (window.confirm('حذف الجهاز؟')) run(() => routedAttendanceDeviceService.deleteAttendanceDevice(device.id), 'تم حذف الجهاز.'); }} className="rounded border border-danger-border px-2 py-1 text-[10px] font-bold text-danger hover:bg-danger-soft" aria-label="حذف"><Trash2 className="h-3 w-3" /></button>
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد أجهزة مسجلة."
        />
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black">{editingDeviceId ? 'تعديل جهاز' : 'جهاز جديد'}</h2>
          {editingDeviceId && <button onClick={resetDeviceForm} className="text-[10px] font-bold text-muted hover:text-ink">إلغاء</button>}
        </div>
        <label className="block text-[10px] font-bold text-muted">الفرع
          <select value={deviceForm.branchId} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, branchId: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm">
            <option value="">اختر الفرع</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-[10px] font-bold text-muted">اسم الجهاز
            <input value={deviceForm.deviceName} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, deviceName: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <label className="block text-[10px] font-bold text-muted">رمز الجهاز
            <input value={deviceForm.deviceCode} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, deviceCode: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm font-mono" />
          </label>
          <label className="block text-[10px] font-bold text-muted">النوع
            <select value={deviceForm.deviceType} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, deviceType: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm">
              {Object.keys(deviceTypeLabel).map((type) => <option key={type} value={type}>{deviceTypeLabel[type]}</option>)}
            </select>
          </label>
          <label className="block text-[10px] font-bold text-muted">المنفذ
            <input type="number" min="0" value={deviceForm.port ?? ''} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, port: e.target.value ? Number(e.target.value) : null }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <label className="block text-[10px] font-bold text-muted">عنوان IP
            <input value={deviceForm.ipAddress || ''} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, ipAddress: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm font-mono" />
          </label>
          <label className="block text-[10px] font-bold text-muted">نطاق الموقع (متر)
            <input type="number" min="0" value={deviceForm.geoFenceRadiusMeters ?? 0} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, geoFenceRadiusMeters: Number(e.target.value) || 0 }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <label className="block text-[10px] font-bold text-muted">خط العرض
            <input value={deviceForm.locationLat || ''} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, locationLat: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm font-mono" />
          </label>
          <label className="block text-[10px] font-bold text-muted">خط الطول
            <input value={deviceForm.locationLng || ''} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, locationLng: e.target.value }))} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm font-mono" />
          </label>
        </div>
        <label className="flex items-center gap-2 text-[11px] font-bold text-ink-secondary">
          <input type="checkbox" checked={deviceForm.isActive !== false} onChange={(e) => setDeviceForm((prev: any) => ({ ...prev, isActive: e.target.checked }))} className="h-4 w-4 rounded border-line-strong" />
          جهاز نشط
        </label>
        <button onClick={saveDevice} className="flex w-full items-center justify-center gap-1 rounded-lg bg-primary px-4 py-2.5 text-xs font-bold text-white hover:bg-primary">
          <Plus className="h-3.5 w-3.5" /> {editingDeviceId ? 'حفظ التعديلات' : 'إضافة الجهاز'}
        </button>
      </div>
    </div>
  );
};

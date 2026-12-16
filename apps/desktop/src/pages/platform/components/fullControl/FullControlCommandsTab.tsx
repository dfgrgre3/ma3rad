import React from 'react';
import { Button } from '../../../../components/ui/Button';
import type { PlatformTenant } from '../../../../services/domains/platform/platformTypes';
import { PlatformControlOverridesService } from '../../../../services/domains/platform/PlatformControlOverridesService';

export interface CommandHistoryItem {
  id: string;
  tenantId: string;
  command: string;
  status: string;
  createdBy?: string;
  createdAt: string;
  completedAt?: string | null;
  targetCount?: number;
  reported?: number;
  expiresAt?: string | null;
  results?: Array<{ deviceId: string; deviceName: string | null; ok: boolean; message: string | null; reportedAt: string }>;
}

interface FullControlCommandsTabProps {
  tenants: PlatformTenant[];
  commandTenantId: string;
  setCommandTenantId: (id: string) => void;
  commandType: string;
  setCommandType: (type: string) => void;
  commandPath: string;
  setCommandPath: (path: string) => void;
  commandMessage: string;
  setCommandMessage: (msg: string) => void;
  commandTitle: string;
  setCommandTitle: (title: string) => void;
  commandUrl: string;
  setCommandUrl: (url: string) => void;
  sendingCommand: boolean;
  setSendingCommand: (sending: boolean) => void;
  commandHistory: CommandHistoryItem[];
  historyLoading: boolean;
  loadCommandHistory: () => Promise<void>;
  refreshControls: () => Promise<void>;
  toast: { success: (msg: string) => void; error: (msg: string) => void };
}

export const FullControlCommandsTab: React.FC<FullControlCommandsTabProps> = ({
  tenants,
  commandTenantId,
  setCommandTenantId,
  commandType,
  setCommandType,
  commandPath,
  setCommandPath,
  commandMessage,
  setCommandMessage,
  commandTitle,
  setCommandTitle,
  commandUrl,
  setCommandUrl,
  sendingCommand,
  setSendingCommand,
  commandHistory,
  historyLoading,
  loadCommandHistory,
  refreshControls,
  toast,
}) => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-1 text-sm font-black text-ink">إرسال أمر فوري إلى برنامج العميل</h3>
        <p className="mb-4 text-[11px] text-muted">
          يصل الأمر إلى الكمبيوتر المكتبي للعميل في الحال (داخل دورة التحديث الحية) وينفّذ مباشرة.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted">العميل المستهدف</label>
            <select
              value={commandTenantId}
              onChange={(e) => setCommandTenantId(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
            >
              <option value="GLOBAL">جميع العملاء</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted">نوع الأمر</label>
            <select
              value={commandType}
              onChange={(e) => setCommandType(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
            >
              <option value="OPEN_PAGE">فتح صفحة</option>
              <option value="RELOAD">إعادة تحميل الواجهة</option>
              <option value="RELAUNCH">إعادة تشغيل البرنامج</option>
              <option value="LOCK">قفل البرنامج</option>
              <option value="UNLOCK">فتح القفل</option>
              <option value="MESSAGE">عرض رسالة</option>
              <option value="CHECK_UPDATE">فحص التحديثات</option>
              <option value="INSTALL_UPDATE">تثبيت التحديث</option>
              <option value="RUN_DIAGNOSTICS">تشغيل تشخيص الجهاز</option>
              <option value="SHOW_NOTIFICATION">عرض إشعار</option>
              <option value="OPEN_URL">فتح رابط</option>
              <option value="CLEAR_CACHE">مسح ذاكرة التخزين المؤقت</option>
              <option value="RESTART_SYNC">إعادة تشغيل المزامنة</option>
              <option value="EXPORT_DATA">تصدير البيانات</option>
              <option value="IMPORT_CONFIG">استيراد الإعدادات</option>
              <option value="TAKE_SCREENSHOT">أخذ لقطة شاشة</option>
            </select>
          </div>
          {commandType === 'OPEN_PAGE' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted">مسار الصفحة</label>
              <input
                type="text"
                value={commandPath}
                onChange={(e) => setCommandPath(e.target.value)}
                placeholder="/sales"
                className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
          )}
          {commandType === 'MESSAGE' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted">نص الرسالة</label>
              <input
                type="text"
                value={commandMessage}
                onChange={(e) => setCommandMessage(e.target.value)}
                placeholder="رسالة للعميل"
                className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
          )}
          {commandType === 'SHOW_NOTIFICATION' && (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">عنوان الإشعار</label>
                <input
                  type="text"
                  value={commandTitle}
                  onChange={(e) => setCommandTitle(e.target.value)}
                  placeholder="عنوان الإشعار"
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">نص الإشعار</label>
                <input
                  type="text"
                  value={commandMessage}
                  onChange={(e) => setCommandMessage(e.target.value)}
                  placeholder="نص الإشعار"
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                />
              </div>
            </>
          )}
          {commandType === 'OPEN_URL' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted">الرابط</label>
              <input
                type="text"
                value={commandUrl}
                onChange={(e) => setCommandUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
          )}
          {commandType === 'EXPORT_DATA' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted">مسار التصدير</label>
              <input
                type="text"
                value={commandPath}
                onChange={(e) => setCommandPath(e.target.value)}
                placeholder="C:\\exports\\data.json"
                className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
          )}
          {commandType === 'IMPORT_CONFIG' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted">مسار ملف الإعدادات</label>
              <input
                type="text"
                value={commandPath}
                onChange={(e) => setCommandPath(e.target.value)}
                placeholder="C:\\config\\settings.json"
                className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
          )}
          {commandType === 'TAKE_SCREENSHOT' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted">مسار حفظ اللقطة</label>
              <input
                type="text"
                value={commandPath}
                onChange={(e) => setCommandPath(e.target.value)}
                placeholder="C:\\screenshots\\screenshot.png"
                className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
          )}
          <div className="flex items-end">
            <Button
              variant="primary"
              size="sm"
              className="w-full"
              disabled={sendingCommand}
              onClick={async () => {
                setSendingCommand(true);
                const payload: Record<string, unknown> = {};
                if (commandType === 'OPEN_PAGE') payload.path = commandPath;
                if (commandType === 'MESSAGE') payload.message = commandMessage;
                if (commandType === 'SHOW_NOTIFICATION') {
                  payload.title = commandTitle;
                  payload.message = commandMessage;
                }
                if (commandType === 'OPEN_URL') payload.url = commandUrl;
                if (commandType === 'EXPORT_DATA' || commandType === 'IMPORT_CONFIG' || commandType === 'TAKE_SCREENSHOT') {
                  payload.path = commandPath;
                }
                const targets = commandTenantId === 'GLOBAL' ? tenants.map((t) => t.id) : [commandTenantId];
                let allOk = true;
                for (const target of targets) {
                  const res = await PlatformControlOverridesService.sendCommand(target, commandType, payload);
                  if (!res.ok) allOk = false;
                }
                setSendingCommand(false);
                if (allOk) {
                  toast.success('تم إرسال الأمر إلى العميل بنجاح');
                  void refreshControls();
                  void loadCommandHistory();
                } else {
                  toast.error('تعذر إرسال الأمر — تحقق من اتصال السيرفر المركزي');
                }
              }}
            >
              إرسال الأمر الآن
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-ink">سجل تنفيذ الأوامر</h3>
            <p className="mt-0.5 text-[11px] text-muted">
              PENDING = بانتظار الجهاز · CLAIMED = مستلم · DONE = نفّذ · FAILED = فشل
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={historyLoading}
            onClick={() => void loadCommandHistory()}
          >
            {historyLoading ? 'جارٍ التحديث...' : 'تحديث السجل'}
          </Button>
        </div>
        {commandHistory.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">لا توجد أوامر مرسلة بعد.</p>
        ) : (
          <div className="max-h-72 overflow-auto rounded-lg border border-line">
            <table className="w-full text-right text-xs">
              <thead className="sticky top-0 bg-surface-sunken text-[10px] font-black text-muted">
                <tr>
                  <th className="px-3 py-2">العميل</th>
                  <th className="px-3 py-2">الأمر</th>
                  <th className="px-3 py-2">الحالة</th>
                  <th className="px-3 py-2">نتائج الأجهزة</th>
                  <th className="px-3 py-2">المنفّذ</th>
                  <th className="px-3 py-2">الوقت</th>
                </tr>
              </thead>
              <tbody>
                {commandHistory.map((cmd) => (
                  <tr key={cmd.id} className="border-t border-line">
                    <td className="px-3 py-2 font-mono text-[10px]">{cmd.tenantId}</td>
                    <td className="px-3 py-2 font-bold">{cmd.command}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          cmd.status === 'DONE'
                            ? 'bg-success/15 text-success'
                            : cmd.status === 'FAILED' || cmd.status === 'EXPIRED'
                            ? 'bg-danger/15 text-danger'
                            : cmd.status === 'CLAIMED' || cmd.status === 'PARTIAL'
                            ? 'bg-warning/15 text-warning'
                            : 'bg-surface-sunken text-muted'
                        }`}
                      >
                        {cmd.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[10px]">
                      {cmd.results && cmd.results.length > 0 ? (
                        <details>
                          <summary className="cursor-pointer font-bold">
                            {cmd.reported}/{cmd.targetCount ?? 1} أجهزة ردّت
                          </summary>
                          <ul className="mt-1 space-y-0.5">
                            {cmd.results.map((r) => (
                              <li key={r.deviceId} className={r.ok ? 'text-success' : 'text-danger'}>
                                {r.ok ? '✓' : '✗'} {r.deviceName || r.deviceId}{r.message ? ` — ${r.message}` : ''}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : (
                        <span className="text-muted">
                          {cmd.status === 'EXPIRED' ? 'انتهت المهلة دون رد' : `بانتظار الرد (0/${cmd.targetCount ?? 1})`}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[10px]">{cmd.createdBy || '—'}</td>
                    <td className="px-3 py-2 text-[10px] text-muted">
                      {new Date(cmd.createdAt).toLocaleString('ar')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

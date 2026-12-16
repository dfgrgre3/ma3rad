import { EmergencyIncidentLogPanel } from './components/CentralExtraPanels';
import React, { useState, useEffect, useCallback } from 'react';
import {
  AlertOctagon,
  Ban,
  ShieldAlert,
  Power,
  AlertTriangle,
  Lock,
  KeyRound,
  Building2,
  Boxes,
} from 'lucide-react';
import { platformAdminService } from '../../services/domains/platform/PlatformAdminService';
import { CentralUnsupportedNotice } from './components/CentralUnsupportedNotice';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../hooks/platform/useCentralDataSource'; 
import { canPlatform } from '../../hooks/platform/usePlatformPermission';
import type {
  PlatformTenant,
  PlatformApiKey,
  PlatformRelease,
} from '../../services/domains/platform/platformTypes';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import {
  formatDateTime,
  inputClass,
} from './components/PlatformUI';

import { useToast } from '../../components/ui/Toast';
export const PlatformEmergencyCenterPage: React.FC = () => {
  const toast = useToast();
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [apiKeys, setApiKeys] = useState<PlatformApiKey[]>([]);
  const [releases, setReleases] = useState<PlatformRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Confirm Modal state
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmationKeyword: string;
    inputVal: string;
    onExecute: () => void;
  }>({
    open: false,
    title: '',
    description: '',
    confirmationKeyword: '',
    inputVal: '',
    onExecute: () => {},
  });

  const canManageEmergency = canPlatform('emergency');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const centralState = getCentralDataSourceState();
      if (centralState.active) {
        const [t, k, r] = await Promise.all([
          centralPlatformClient.listTenants(),
          centralPlatformClient.listApiKeys(),
          centralPlatformClient.listReleases(),
        ]);
        setTenants(t);
        setApiKeys(k as PlatformApiKey[]);
        setReleases(r as PlatformRelease[]);
      } else {
        const t = platformAdminService.listTenants();
        const k = platformAdminService.listApiKeys();
        const r = platformAdminService.listReleases();
        setTenants(t);
        setApiKeys(k);
        setReleases(r);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر تحميل بيانات مركز الطوارئ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const requestAction = (
    title: string,
    description: string,
    keyword: string,
    action: () => void | Promise<void>
  ) => {
    if (!canManageEmergency) {
      toast.warning('لا تملك صلاحية تنفيذ إجراءات الطوارئ.');
      return;
    }
    setConfirmModal({
      open: true,
      title,
      description,
      confirmationKeyword: keyword,
      inputVal: '',
      onExecute: () => {
        void (async () => {
          try {
            await action();
            setConfirmModal((prev) => ({ ...prev, open: false }));
            await loadData();
            toast.success('تم تنفيذ الإجراء الطارئ بنجاح.');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'فشل تنفيذ الإجراء الطارئ.');
          }
        })();
      },
    });
  };

  // Actions — routed to the same data source that feeds this page.
  const handleEmergencySuspendTenant = (t: PlatformTenant) => {
    requestAction(
      `إيقاف طارئ للعميل: ${t.name}`,
      `سيتم فوراً قطع الاتصال، تجميد الحسابات، وإلغاء ترخيص المستأجر لحين التحقيق في الانتهاك أو الحادث الأمني.`,
      'SUSPEND-TENANT',
      async () => {
        if (getCentralDataSourceState().active) {
          await centralPlatformClient.setTenantStatus(t.id, 'SUSPENDED');
        } else {
          platformAdminService.setTenantStatus(t.id, 'SUSPENDED');
        }
      }
    );
  };

  const handleEmergencyRevokeKey = (k: PlatformApiKey) => {
    requestAction(
      `إلغاء فوري لمفتاح API: ${k.name}`,
      `سيتم إبطال المفتاح (${k.keyPrefix}...) فوراً وقطع أي خدمات خارجية متصلة به.`,
      'REVOKE-KEY',
      async () => {
        if (getCentralDataSourceState().active) {
          await centralPlatformClient.revokeApiKey(k.id);
        } else {
          platformAdminService.revokeApiKey(k.id);
        }
      }
    );
  };

  const handleEmergencyRevokeAllStaffSessions = () => {
    requestAction(
      'إنهاء فوري لجميع جلسات موظفي المنصة (Global Killswitch)',
      'سيتم تسجيل خروج قسري لكافة موظفي الدعم والعمليات والمديرين في المنصة فوراً.',
      'KILL-ALL-SESSIONS',
      async () => {
        if (getCentralDataSourceState().active) {
          // No bulk endpoint server-side — revoke every active staff session.
          const sessions = await centralPlatformClient.listStaffSessions();
          await Promise.all(
            sessions.map((s) => centralPlatformClient.revokeStaffSession(String((s as { id?: unknown }).id)))
          );
        } else {
          platformAdminService.revokeAllOtherStaffSessions();
        }
      }
    );
  };

  const handleEmergencyDisableRelease = (rel: PlatformRelease) => {
    requestAction(
      `حظر وإيقاف الإصدار: ${rel.version}`,
      `سيتم إيقاف تداول الإصدار وتوجيه العملاء للتراجع للإصدار الآمن.`,
      'KILL-RELEASE',
      async () => {
        if (getCentralDataSourceState().active) {
          // Central has no "disable" — rollback is the equivalent kill switch
          // for a published release (PUBLISHED → ROLLED_BACK).
          await centralPlatformClient.rollbackRelease(rel.id);
        } else {
          platformAdminService.disableRelease(rel.id);
        }
      }
    );
  };

  const handleEmergencyMaintenance = () => {
    requestAction(
      'تفعيل بروتوكول الصيانة الطارئة',
      'سيتم إرسال إشعار صيانة طارئة رسمية لجميع العملاء وإدخال المنصة في وضع الاستجابة للحوادث.',
      'MAINTENANCE-ALERT',
      async () => {
        if (getCentralDataSourceState().active) {
          // Real broadcast via the central notifications endpoint.
          await centralPlatformClient.sendNotification({
            audience: 'ALL',
            channel: 'IN_APP',
            subject: 'صيانة طارئة — إشعار أمني',
            message:
              'تم تفعيل بروتوكول الصيانة الطارئة من مركز إجراءات الطوارئ في المنصة. قد تطرأ انقطاعات أو قيود مؤقتة على الخدمات. سنوافيكم بالتحديثات.',
          });
        } else {
          const now = new Date();
          const ends = new Date(now.getTime() + 2 * 60 * 60 * 1000);
          platformAdminService.createMaintenanceWindow({
            title: 'صيانة طارئة — بروتوكول الطوارئ',
            description: 'تم إنشاء هذه النافذة تلقائياً من مركز إجراءات الطوارئ. يمكن تعديلها أو إلغاؤها من صفحة الصيانة.',
            startsAt: now.toISOString(),
            endsAt: ends.toISOString(),
            affectedServices: ['جميع الخدمات'],
          });
        }
      }
    );
  };

  return (
    <div className="space-y-4 text-right">
      <CentralUnsupportedNotice feature="مركز الطوارئ (إجراءات الطوارئ)" />
      <PageHeader
        title="مركز إجراءات الطوارئ والحماية (Emergency Response & Killswitch)"
        description="إجراءات العزل السريع: إيقاف العملاء المنتهكين، سحب المفاتيح المخترقة، إيقاف الإصدارات، وفصل الجلسات المشبوهة."
        icon={<AlertOctagon className="h-5 w-5 text-danger" />}
      />

      {/* Warning Banner */}
      <div className="p-4 bg-danger/10 border border-danger/30 rounded-xl flex items-start gap-3">
        <ShieldAlert className="h-6 w-6 text-danger shrink-0 mt-0.5" />
        <div className="text-xs text-danger space-y-1">
          <strong className="font-bold text-sm text-danger block">منطقة العمليات الحرجة والحماية الفورية:</strong>
          الإجراءات في هذه الصفحة تؤدي إلى إيقاف فوري للخدمات أو التراخيص أو الجلسات. جميع الإجراءات تتطلب إدخال كلمة تأكيد دقيقة وتوثق في سجل التدقيق الأمني بأعلى مستوى خطورة (CRITICAL).
        </div>
      </div>

      {loadError && (
        <div role="alert" className="p-3 bg-danger/10 border border-danger/30 rounded-xl flex items-center justify-between gap-3 text-xs font-bold text-danger">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {loadError}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void loadData()}>
            إعادة المحاولة
          </Button>
        </div>
      )}

      {/* Global Actions Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 bg-primary/70 border border-line-strong rounded-xl space-y-3">
          <div className="flex items-center gap-2 text-danger font-bold text-xs">
            <Power className="h-4 w-4" />
            عزل جلسات موظفي المنصة (Staff Sessions)
          </div>
          <p className="text-[11px] text-muted">
            في حال الاشتباه في اختراق بيانات اعتماد أو جهاز لأحد موظفي الدعم أو المشغلين، يمكنك إنهاء جميع الجلسات المفتوحة فوراً.
          </p>
          <Button
            size="sm"
            variant="danger"
            onClick={handleEmergencyRevokeAllStaffSessions}
            disabled={!canManageEmergency}
            leadingIcon={<Ban className="h-3.5 w-3.5" />}
          >
            إنهاء وتسجيل خروج كافة الموظفين فوراً
          </Button>
        </div>

        <div className="p-4 bg-primary/70 border border-line-strong rounded-xl space-y-3">
          <div className="flex items-center gap-2 text-warning font-bold text-xs">
            <Lock className="h-4 w-4" />
            تفعيل بروتوكول الصيانة الطارئة
          </div>
          <p className="text-[11px] text-muted">
            إدخال المنصة في وضع القراءة فقط وإيقاف العمليات الحساسة لجميع العملاء أثناء التعامل مع تهديد أمني.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleEmergencyMaintenance}
            disabled={!canManageEmergency}
            leadingIcon={<AlertTriangle className="h-3.5 w-3.5" />}
          >
            إعلان نافذة صيانة أمنية طارئة
          </Button>
        </div>
      </div>

      {/* Emergency Tenant Isolation */}
      <div className="p-4 bg-primary/70 border border-line-strong rounded-xl space-y-3">
        <h3 className="text-xs font-bold text-muted flex items-center gap-2">
          <Building2 className="h-4 w-4 text-primary" />
          إيقاف وعزل عميل فوري (Tenant Killswitch)
        </h3>
        <p className="text-[11px] text-muted">
          اختر عميلاً لقطع وصوله فوراً في حال رصد سلوك ضار أو تلاعب مالي أو انتهاك حقوق التراخيص:
        </p>

        <div className="max-h-56 overflow-y-auto divide-y divide-primary border border-line-strong rounded-lg bg-primary/40">
          {tenants.map((t) => (
            <div key={t.id} className="flex items-center justify-between p-2.5 text-xs">
              <div>
                <span className="font-bold text-muted">{t.name}</span>
                <span className="font-mono text-[10px] text-muted mr-2">({t.code})</span>
                <span className="text-[10px] text-muted mr-2">الحالة: {t.status}</span>
              </div>

              {t.status !== 'SUSPENDED' ? (
                canManageEmergency ? (
                  <button
                    onClick={() => handleEmergencySuspendTenant(t)}
                    className="bg-danger/10 hover:bg-danger/20 text-danger border border-danger/20 px-2.5 py-1 rounded font-bold text-[11px]"
                  >
                    إيقاف وتجميد العميل فوراً
                  </button>
                ) : null
              ) : (
                <span className="text-danger font-bold text-[11px]">موقوف حالياً</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Emergency API Keys Revocation */}
      <div className="p-4 bg-primary/70 border border-line-strong rounded-xl space-y-3">
        <h3 className="text-xs font-bold text-muted flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-warning" />
          الإلغاء السريع لمفاتيح API المسربة
        </h3>

        <div className="max-h-48 overflow-y-auto divide-y divide-primary border border-line-strong rounded-lg bg-primary/40">
          {apiKeys.filter((k) => k.isActive).length === 0 ? (
            <p className="p-4 text-center text-xs text-muted">لا توجد مفاتيح API نشطة حالياً.</p>
          ) : (
            apiKeys
              .filter((k) => k.isActive)
              .map((k) => (
                <div key={k.id} className="flex items-center justify-between p-2.5 text-xs">
                  <div>
                    <span className="font-bold text-muted">{k.name}</span>
                    <span className="font-mono text-[11px] text-muted mr-2">
                      ({k.keyPrefix}...)
                    </span>
                  </div>
                  {canManageEmergency && (
                    <button
                      onClick={() => handleEmergencyRevokeKey(k)}
                      className="text-danger hover:text-danger font-bold text-[11px]"
                    >
                      إلغاء فوري
                    </button>
                  )}
                </div>
              ))
          )}
        </div>
      </div>

      {/* Emergency Releases Kill-switch */}
      <div className="p-4 bg-primary/70 border border-line-strong rounded-xl space-y-3">
        <h3 className="text-xs font-bold text-muted flex items-center gap-2">
          <Boxes className="h-4 w-4 text-danger" />
          إيقاف الإصدارات الجارية (Releases Kill-switch)
        </h3>
        <p className="text-[11px] text-muted">
          في الوضع المركزي يُنفَّذ الإيقاف عبر «التراجع» (Rollback) للإصدارات المنشورة فقط؛
          الإصدارات المسودة لا يتم تداولها أصلاً.
        </p>
        <div className="max-h-48 overflow-y-auto divide-y divide-primary border border-line-strong rounded-lg bg-primary/40">
          {releases.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted">لا توجد إصدارات مسجلة.</p>
          ) : (
            releases.map((rel) => {
              const centralActive = getCentralDataSourceState().active;
              const canKill = centralActive ? rel.status === 'PUBLISHED' : rel.status !== 'DEPRECATED';
              return (
                <div key={rel.id} className="flex items-center justify-between p-2.5 text-xs">
                  <div>
                    <span className="font-bold text-muted font-mono" dir="ltr">v{rel.version}</span>
                    <span className="text-[10px] text-muted mr-2">{rel.channel}</span>
                    <span className="text-[10px] text-muted mr-2">الحالة: {rel.status ?? '—'}</span>
                  </div>
                  {canManageEmergency && canKill ? (
                    <button
                      onClick={() => handleEmergencyDisableRelease(rel)}
                      className="bg-danger/10 hover:bg-danger/20 text-danger border border-danger/20 px-2.5 py-1 rounded font-bold text-[11px]"
                    >
                      إيقاف طارئ للإصدار
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted">{canKill ? '' : 'غير قابل للإيقاف في هذه الحالة'}</span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Confirm Modal */}
      <EmergencyIncidentLogPanel />

      <Modal
        open={confirmModal.open}
        onClose={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
        title={confirmModal.title}
      >
        <div className="space-y-3.5 text-right">
          <p className="text-xs text-muted leading-relaxed">{confirmModal.description}</p>

          <div className="p-3 bg-danger/10 border border-danger/20 rounded-lg text-xs text-danger">
            للتأكيد، اكتب الكلمة التالية بدقة في الحقل أدناه:
            <div className="font-mono font-bold text-center text-sm text-danger mt-1">
              {confirmModal.confirmationKeyword}
            </div>
          </div>

          <div>
            <input
              type="text"
              value={confirmModal.inputVal}
              onChange={(e) => setConfirmModal({ ...confirmModal, inputVal: e.target.value })}
              placeholder="اكتب كلمة التأكيد هنا..."
              className={inputClass}
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line-strong">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
            >
              إلغاء وتراجع
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!canManageEmergency || confirmModal.inputVal.trim() !== confirmModal.confirmationKeyword}
              onClick={confirmModal.onExecute}
            >
              تنفيذ الإجراء الطارئ
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default PlatformEmergencyCenterPage;

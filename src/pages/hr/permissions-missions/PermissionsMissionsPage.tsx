import React, { useEffect, useState } from 'react';
import { Briefcase, DoorOpen } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { PermissionsTab } from './PermissionsTab';
import { MissionsTab } from './MissionsTab';
import { loadMissions, loadPermissions, saveMissions, savePermissions } from './store';
import type { MissionRecord, PermissionRecord } from './types';

type ActiveTab = 'permissions' | 'missions';

export const PermissionsMissionsPage: React.FC = () => {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>('permissions');
  const [permissions, setPermissions] = useState<PermissionRecord[]>(() => loadPermissions());
  const [missions, setMissions] = useState<MissionRecord[]>(() => loadMissions());
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    let mounted = true;
    EmployeeService.getAllAsync()
      .then((list) => {
        if (!mounted) return;
        setEmployees(
          list.map((e) => ({
            id: String(e.id),
            name: e.name || `موظف #${e.id}`,
          }))
        );
      })
      .catch(() => {
        // fallback to manual input if employee list is unavailable
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handlePermissionsChange = (next: PermissionRecord[]) => {
    setPermissions(next);
    savePermissions(next);
  };

  const handleMissionsChange = (next: MissionRecord[]) => {
    setMissions(next);
    saveMissions(next);
  };

  const notify = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (type === 'success') toast.success(msg);
    else if (type === 'error') toast.error(msg);
    else toast.info(msg);
  };

  return (
    <div className="space-y-6 p-4 md:p-6" dir="rtl">
      <PageHeader
        title="إدارة الأذونات والمأموريات"
        description="وحدة مستقلة عن الإجازات لإدارة أذونات الخروج والدخول ومأموريات العمل والربط مع بوابة الأمن والمالية."
      />

      {/* التبويبات */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('permissions')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'permissions'
              ? 'bg-primary text-white'
              : 'bg-surface text-muted hover:bg-surface-sunken hover:text-main'
          }`}
        >
          <DoorOpen className="h-4 w-4" />
          شاشة الأذونات ({permissions.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('missions')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'missions'
              ? 'bg-primary text-white'
              : 'bg-surface text-muted hover:bg-surface-sunken hover:text-main'
          }`}
        >
          <Briefcase className="h-4 w-4" />
          شاشة المأموريات ({missions.length})
        </button>
      </div>

      {activeTab === 'permissions' ? (
        <PermissionsTab
          records={permissions}
          onChange={handlePermissionsChange}
          employees={employees}
          onNotify={notify}
        />
      ) : (
        <MissionsTab
          records={missions}
          onChange={handleMissionsChange}
          employees={employees}
          onNotify={notify}
        />
      )}
    </div>
  );
};

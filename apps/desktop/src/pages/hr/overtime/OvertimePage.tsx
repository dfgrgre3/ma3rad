import React, { useEffect, useState } from 'react';
import { ClipboardList, Clock } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { OvertimeRequestsTab } from './OvertimeRequestsTab';
import { OvertimeExecutionTab } from './OvertimeExecutionTab';
import { loadOvertimeRequests, saveOvertimeRequests } from './store';
import type { OvertimeRequestRecord } from './types';

type ActiveTab = 'requests' | 'execution';

export const OvertimePage: React.FC = () => {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>('requests');
  const [requests, setRequests] = useState<OvertimeRequestRecord[]>([]);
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
        // fallback to manual input
      });
    return () => {
      mounted = false;
    };
  }, []);

  const reload = () => loadOvertimeRequests().then(setRequests).catch(() => setRequests([]));

  useEffect(() => { void reload(); }, []);

  const handleChange = async (next: OvertimeRequestRecord[]) => {
    const previous = requests;
    setRequests(next);
    try {
      await saveOvertimeRequests(next);
    } catch (error: any) {
      setRequests(previous);
      toast.error(error?.message || 'تعذر حفظ طلبات العمل الإضافي.');
    }
  };

  const notify = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (type === 'success') toast.success(msg);
    else if (type === 'error') toast.error(msg);
    else toast.info(msg);
  };

  return (
    <div className="space-y-6 p-4 md:p-6" dir="rtl">
      <PageHeader
        title="نظام العمل الإضافي (Overtime)"
        description="وحدة مستقلة لإدارة طلبات العمل الإضافي ومطابقة التنفيذ الفعلي وتحميل التكلفة على أوامر الإنتاج (Production Order ID)."
      />

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'requests'
              ? 'bg-primary text-white'
              : 'bg-surface text-muted hover:bg-surface-sunken hover:text-main'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          طلبات العمل الإضافي ({requests.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('execution')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'execution'
              ? 'bg-primary text-white'
              : 'bg-surface text-muted hover:bg-surface-sunken hover:text-main'
          }`}
        >
          <Clock className="h-4 w-4" />
          تنفيذ الإضافي والمطابقة
        </button>
      </div>

      {activeTab === 'requests' ? (
        <OvertimeRequestsTab
          records={requests}
          onChange={handleChange}
          employees={employees}
          onNotify={notify}
        />
      ) : (
        <OvertimeExecutionTab records={requests} onChange={handleChange} onNotify={notify} />
      )}
    </div>
  );
};

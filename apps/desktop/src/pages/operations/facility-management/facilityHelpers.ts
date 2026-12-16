import React from 'react';
import { Building2, ClipboardCheck, Cog, FileText, ShieldCheck, Wrench } from 'lucide-react';
import { FacilityManagementService } from '../../../services/domains/operations/FacilityManagementService';

export type TabKey = 'locations' | 'assets' | 'machines' | 'maintenance' | 'contracts' | 'safety';

export type LocationRow = ReturnType<FacilityManagementService['getLocations']>[number];

export type AssetRow = ReturnType<FacilityManagementService['getAssets']>[number];

export type WorkOrderRow = ReturnType<FacilityManagementService['getWorkOrders']>[number];

export type ContractRow = ReturnType<FacilityManagementService['getContracts']>[number];

export type SafetyRow = ReturnType<FacilityManagementService['getSafetyRecords']>[number];

export type FormField = { key: string; label: string; type?: 'text' | 'date' | 'number' | 'textarea' | 'select'; required?: boolean; options?: { value: string; label: string }[]; placeholder?: string };

export const tabs: { key: TabKey; label: string; icon: React.ElementType }[] = [
  { key: 'locations', label: 'المواقع والمنشآت', icon: Building2 },
  { key: 'assets', label: 'الأصول التشغيلية', icon: Wrench },
  { key: 'machines', label: 'الماكينات', icon: Cog },
  { key: 'maintenance', label: 'الصيانة وأوامر العمل', icon: ClipboardCheck },
  { key: 'contracts', label: 'العقود والخدمات', icon: FileText },
  { key: 'safety', label: 'التفتيش والسلامة', icon: ShieldCheck },
];

export const locationTypes = [
  ['BUILDING', 'مبنى'], ['FLOOR', 'طابق'], ['ROOM', 'غرفة'], ['SHOWROOM', 'معرض'],
  ['OFFICE', 'مكتب'], ['FACTORY', 'مصنع'], ['PRODUCTION_AREA', 'منطقة إنتاج'], ['WAREHOUSE', 'مخزن'], ['OTHER', 'أخرى'],
].map(([value, label]) => ({ value, label }));

export const typeLabels: Record<string, string> = {
  BUILDING: 'مبنى', FLOOR: 'طابق', ROOM: 'غرفة', SHOWROOM: 'معرض', OFFICE: 'مكتب', FACTORY: 'مصنع',
  PRODUCTION_AREA: 'منطقة إنتاج', WAREHOUSE: 'مخزن', OTHER: 'أخرى', EQUIPMENT: 'معدات',
  PREVENTIVE: 'وقائية', CORRECTIVE: 'تصحيحية', PREDICTIVE: 'تنبؤية', LEASE: 'إيجار', MAINTENANCE: 'صيانة',
  CLEANING: 'نظافة', SECURITY: 'حراسة', UTILITY: 'مرافق', INSPECTION: 'تفتيش', INCIDENT: 'حادث', RISK: 'مخاطر',
  ONE_TIME: 'مرة واحدة', MONTHLY: 'شهري', QUARTERLY: 'ربع سنوي', YEARLY: 'سنوي',
};

export const statusLabels: Record<string, string> = {
  ACTIVE: 'ساري', MAINTENANCE: 'تحت الصيانة', OUT_OF_SERVICE: 'خارج الخدمة', RETIRED: 'مستبعد',
  OPEN: 'جديد', APPROVED: 'معتمد', IN_PROGRESS: 'قيد التنفيذ', COMPLETED: 'مكتمل', CANCELLED: 'ملغي',
  EXPIRED: 'منتهي', PASS: 'مطابق', OBSERVATION: 'ملاحظة', FAIL: 'غير مطابق', CLOSED: 'مغلق',
};

export const formatNumber = (value: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(value || 0);

export const formatDate = (value?: string | null) => value ? new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('ar-EG') : 'غير محدد';

export const amountLabel = (value: number) => `${formatNumber(value)} ج`;

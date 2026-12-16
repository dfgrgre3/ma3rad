import React from 'react';
import { Building2, Factory } from 'lucide-react';

interface HrOrgCompaniesTabProps {
  companies: any[];
  plants: any[];
  setPlants: React.Dispatch<React.SetStateAction<any[]>>;
  expandedCompanyId: string | null;
  setExpandedCompanyId: (id: string | null) => void;
  companyDetailsId: string | null;
  setCompanyDetailsId: (id: string | null) => void;
  companyName: (id: string | null | undefined) => string;
  deactivateCompany: (company: any) => void;
  updateCompany: (company: any) => void;
  companyForm: any;
  setCompanyForm: React.Dispatch<React.SetStateAction<any>>;
  createCompany: () => void;
  editingPlantId: string | null;
  setEditingPlantId: (id: string | null) => void;
  togglePlantActive: (plant: any) => void;
  savePlant: (plant: any) => void;
  plantForm: any;
  setPlantForm: React.Dispatch<React.SetStateAction<any>>;
  createPlant: () => void;
  employeeSelect: (value: string, onChange: (v: string) => void) => React.ReactNode;
  cardCls: string;
  inputCls: string;
  btnCls: string;
}

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1 text-xs">
    <span className="font-bold text-muted">{label}</span>
    {children}
  </label>
);

export const HrOrgCompaniesTab: React.FC<HrOrgCompaniesTabProps> = ({
  companies,
  plants,
  setPlants,
  expandedCompanyId,
  setExpandedCompanyId,
  companyDetailsId,
  setCompanyDetailsId,
  companyName,
  deactivateCompany,
  updateCompany,
  companyForm,
  setCompanyForm,
  createCompany,
  editingPlantId,
  setEditingPlantId,
  togglePlantActive,
  savePlant,
  plantForm,
  setPlantForm,
  createPlant,
  employeeSelect,
  cardCls,
  inputCls,
  btnCls,
}) => {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <div className={cardCls}>
          <h3 className="text-sm font-black flex items-center gap-2"><Building2 className="h-4 w-4" /> الشركات</h3>
          {companies.map((company) => {
            const companyPlants = plants.filter((p) => p.companyId === company.id);
            const details = companyDetailsId === company.id ? company : null;
            return (
              <div key={company.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => setExpandedCompanyId(expandedCompanyId === company.id ? null : company.id)} className="font-bold text-ink text-right">
                    {company.name} <span className="text-muted">({company.code})</span>
                    {!company.isActive && <span className="mr-1 text-danger font-bold">• معطلة</span>}
                  </button>
                  <div className="flex gap-2">
                    <button onClick={() => setCompanyDetailsId(companyDetailsId === company.id ? null : company.id)} className="text-primary font-bold">التفاصيل</button>
                    {company.isActive
                      ? <button onClick={() => deactivateCompany(company)} className="text-danger font-bold">تعطيل</button>
                      : <button onClick={() => updateCompany({ ...company, isActive: true })} className="text-success font-bold">تفعيل</button>}
                  </div>
                </div>
                <div className="text-muted">
                  {company.country || '—'} • {company.city || '—'} • {company.phone || '—'} • ضريبي: {company.taxNumber || '—'}
                </div>
                {company.parentCompanyId && <div className="text-muted">التابعة لـ: {companyName(company.parentCompanyId)}</div>}
                {expandedCompanyId === company.id && (
                  <div className="pt-1 border-t border-line space-y-1">
                    <div className="font-bold text-[11px] text-muted">المصانع التابعة ({companyPlants.length})</div>
                    {companyPlants.map((plant) => (
                      <div key={plant.id} className="flex items-center justify-between rounded border border-line px-2 py-1">
                        <span>{plant.name} <span className="text-muted">({plant.code})</span>{!plant.isActive && <span className="text-danger"> • متوقف</span>}</span>
                        <span className="text-muted">{plant.managerEmployeeName || '—'}</span>
                      </div>
                    ))}
                    {!companyPlants.length && <div className="text-muted">لا توجد مصانع تابعة.</div>}
                  </div>
                )}
                {details && (
                  <div className="pt-1 border-t border-line grid grid-cols-2 gap-1 text-[11px] text-muted">
                    <span>الاسم الإنجليزي: {details.englishName || '—'}</span>
                    <span>السجل التجاري: {details.commercialRecord || '—'}</span>
                    <span>البريد: {details.email || '—'}</span>
                    <span>العنوان: {details.address || '—'}</span>
                    <span>العملة: {details.currency || '—'}</span>
                    <span>التوقيت: {details.timeZone || '—'} • أيام العمل/الشهر: {details.workingDaysPerMonth ?? '—'}</span>
                  </div>
                )}
              </div>
            );
          })}
          {!companies.length && <div className="text-xs text-muted">لا توجد شركات.</div>}
        </div>

        <div className={cardCls}>
          <h3 className="text-sm font-black">إضافة شركة</h3>
          <div className="grid grid-cols-2 gap-2">
            <Field label="كود الشركة"><input value={companyForm.code} onChange={(e) => setCompanyForm((p: any) => ({ ...p, code: e.target.value }))} placeholder="مثال: HQ" className={inputCls} /></Field>
            <Field label="اسم الشركة"><input value={companyForm.name} onChange={(e) => setCompanyForm((p: any) => ({ ...p, name: e.target.value }))} className={inputCls} /></Field>
            <Field label="الاسم الإنجليزي"><input value={companyForm.englishName} onChange={(e) => setCompanyForm((p: any) => ({ ...p, englishName: e.target.value }))} className={inputCls} /></Field>
            <Field label="الاسم القانوني"><input value={companyForm.legalName} onChange={(e) => setCompanyForm((p: any) => ({ ...p, legalName: e.target.value }))} className={inputCls} /></Field>
            <Field label="الرقم الضريبي"><input value={companyForm.taxNumber} onChange={(e) => setCompanyForm((p: any) => ({ ...p, taxNumber: e.target.value }))} className={inputCls} /></Field>
            <Field label="السجل التجاري"><input value={companyForm.commercialRecord} onChange={(e) => setCompanyForm((p: any) => ({ ...p, commercialRecord: e.target.value }))} className={inputCls} /></Field>
            <Field label="الدولة"><input value={companyForm.country} onChange={(e) => setCompanyForm((p: any) => ({ ...p, country: e.target.value }))} className={inputCls} /></Field>
            <Field label="المحافظة / المدينة"><input value={companyForm.city} onChange={(e) => setCompanyForm((p: any) => ({ ...p, city: e.target.value }))} className={inputCls} /></Field>
            <Field label="الهاتف"><input value={companyForm.phone} onChange={(e) => setCompanyForm((p: any) => ({ ...p, phone: e.target.value }))} className={inputCls} /></Field>
            <Field label="البريد الإلكتروني"><input value={companyForm.email} onChange={(e) => setCompanyForm((p: any) => ({ ...p, email: e.target.value }))} className={inputCls} /></Field>
            <Field label="الشركة الأم"><select value={companyForm.parentCompanyId} onChange={(e) => setCompanyForm((p: any) => ({ ...p, parentCompanyId: e.target.value }))} className={inputCls}><option value="">— بدون —</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="المنطقة الزمنية"><input value={companyForm.timeZone} onChange={(e) => setCompanyForm((p: any) => ({ ...p, timeZone: e.target.value }))} placeholder="Africa/Cairo" className={inputCls} /></Field>
            <Field label="أيام العمل / الشهر"><input type="number" value={companyForm.workingDaysPerMonth} onChange={(e) => setCompanyForm((p: any) => ({ ...p, workingDaysPerMonth: e.target.value }))} className={inputCls} /></Field>
          </div>
          <Field label="العنوان"><input value={companyForm.address} onChange={(e) => setCompanyForm((p: any) => ({ ...p, address: e.target.value }))} className={inputCls} /></Field>
          <button onClick={createCompany} className={btnCls}>إضافة شركة</button>
        </div>
      </div>

      <div className="space-y-3">
        <div className={cardCls}>
          <h3 className="text-sm font-black flex items-center gap-2"><Factory className="h-4 w-4" /> المصانع</h3>
          {plants.map((plant) => (
            <div key={plant.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{plant.name} <span className="text-muted">({plant.code})</span>{!plant.isActive && <span className="text-danger"> • متوقف</span>}</span>
                <div className="flex gap-2">
                  <button onClick={() => setEditingPlantId(editingPlantId === plant.id ? null : plant.id)} className="text-primary font-bold">تعديل</button>
                  <button onClick={() => togglePlantActive(plant)} className={plant.isActive ? 'text-danger font-bold' : 'text-success font-bold'}>{plant.isActive ? 'تعطيل' : 'تفعيل'}</button>
                </div>
              </div>
              <div className="text-muted">
                {companyName(plant.companyId)} • {plant.city || '—'} • مدير: {plant.managerEmployeeName || '—'} • {plant.timeZone || ''} {plant.workSchedule ? `• ${plant.workSchedule}` : ''}
              </div>
              {editingPlantId === plant.id && (
                <div className="pt-2 border-t border-line grid grid-cols-2 gap-2">
                  <Field label="اسم المصنع"><input value={plant.name} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, name: e.target.value } : p))} className={inputCls} /></Field>
                  <Field label="كود المصنع"><input value={plant.code || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, code: e.target.value } : p))} className={inputCls} /></Field>
                  <Field label="الشركة"><select value={plant.companyId || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, companyId: e.target.value } : p))} className={inputCls}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                  <Field label="مدير المصنع (موظف)">{employeeSelect(plant.managerEmployeeId || '', (v) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, managerEmployeeId: v || null } : p)))}</Field>
                  <Field label="المحافظة / المدينة"><input value={plant.city || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, city: e.target.value } : p))} className={inputCls} /></Field>
                  <Field label="الهاتف"><input value={plant.phone || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, phone: e.target.value } : p))} className={inputCls} /></Field>
                  <Field label="المنطقة الزمنية"><input value={plant.timeZone || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, timeZone: e.target.value } : p))} className={inputCls} /></Field>
                  <Field label="نظام العمل"><input value={plant.workSchedule || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, workSchedule: e.target.value } : p))} placeholder="مثال: 3 ورديات × 8 ساعات" className={inputCls} /></Field>
                  <div className="col-span-2"><button onClick={() => savePlant(plant)} className={btnCls}>حفظ المصنع</button></div>
                </div>
              )}
            </div>
          ))}
          {!plants.length && <div className="text-xs text-muted">لا توجد مصانع.</div>}
        </div>

        <div className={cardCls}>
          <h3 className="text-sm font-black">إضافة مصنع</h3>
          <div className="grid grid-cols-2 gap-2">
            <Field label="اسم المصنع"><input value={plantForm.name} onChange={(e) => setPlantForm((p: any) => ({ ...p, name: e.target.value }))} className={inputCls} /></Field>
            <Field label="الكود"><input value={plantForm.code} onChange={(e) => setPlantForm((p: any) => ({ ...p, code: e.target.value }))} className={inputCls} /></Field>
            <Field label="الشركة التابعة"><select value={plantForm.companyId} onChange={(e) => setPlantForm((p: any) => ({ ...p, companyId: e.target.value }))} className={inputCls}><option value="">— اختر —</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="مدير المصنع (موظف)">{employeeSelect(plantForm.managerEmployeeId, (v) => setPlantForm((p: any) => ({ ...p, managerEmployeeId: v })))}</Field>
            <Field label="المحافظة / المدينة"><input value={plantForm.city} onChange={(e) => setPlantForm((p: any) => ({ ...p, city: e.target.value }))} className={inputCls} /></Field>
            <Field label="الهاتف"><input value={plantForm.phone} onChange={(e) => setPlantForm((p: any) => ({ ...p, phone: e.target.value }))} className={inputCls} /></Field>
            <Field label="الرقم الضريبي"><input value={plantForm.taxNumber} onChange={(e) => setPlantForm((p: any) => ({ ...p, taxNumber: e.target.value }))} className={inputCls} /></Field>
            <Field label="المنطقة الزمنية"><input value={plantForm.timeZone} onChange={(e) => setPlantForm((p: any) => ({ ...p, timeZone: e.target.value }))} className={inputCls} /></Field>
            <Field label="نظام العمل / التوقيت"><input value={plantForm.workSchedule} onChange={(e) => setPlantForm((p: any) => ({ ...p, workSchedule: e.target.value }))} placeholder="مثال: 3 ورديات × 8 ساعات" className={inputCls} /></Field>
          </div>
          <Field label="العنوان"><input value={plantForm.address} onChange={(e) => setPlantForm((p: any) => ({ ...p, address: e.target.value }))} className={inputCls} /></Field>
          <button onClick={createPlant} className={btnCls}>إضافة مصنع</button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { Save, Download, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PageControlConfig, PageTemplate } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface FullControlTemplatesTabProps {
  activePage: PageControlConfig | undefined;
  newTemplateName: string;
  setNewTemplateName: (name: string) => void;
  newTemplateDescription: string;
  setNewTemplateDescription: (desc: string) => void;
  templates: PageTemplate[];
  handleSaveAsTemplate: () => void;
  handleApplyTemplate: (templateId: string) => void;
  handleDeleteTemplate: (templateId: string) => void;
}

export const FullControlTemplatesTab: React.FC<FullControlTemplatesTabProps> = ({
  activePage,
  newTemplateName,
  setNewTemplateName,
  newTemplateDescription,
  setNewTemplateDescription,
  templates,
  handleSaveAsTemplate,
  handleApplyTemplate,
  handleDeleteTemplate,
}) => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-black text-ink">إدارة قوالب الصفحات</h3>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={newTemplateName}
            onChange={(e) => setNewTemplateName(e.target.value)}
            placeholder="اسم القالب..."
            className="rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
          />
          <input
            type="text"
            value={newTemplateDescription}
            onChange={(e) => setNewTemplateDescription(e.target.value)}
            placeholder="وصف القالب (اختياري)..."
            className="rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={handleSaveAsTemplate}
            disabled={!activePage || !newTemplateName.trim()}
          >
            <Save className="h-3.5 w-3.5 ml-1" />
            حفظ الصفحة الحالية كقالب
          </Button>
        </div>
      </div>

      <div className="space-y-3">
        {templates.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted">لا توجد قوالب محفوظة حالياً.</p>
        ) : (
          templates.map((template) => (
            <div
              key={template.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-sunken p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black text-ink">{template.name}</p>
                {template.description && (
                  <p className="text-[11px] text-muted">{template.description}</p>
                )}
                <p className="text-[10px] text-muted mt-1">
                  تم الإنشاء: {new Date(template.createdAt).toLocaleDateString('ar-SA')}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (activePage) {
                      handleApplyTemplate(template.id);
                    }
                  }}
                  disabled={!activePage}
                >
                  <Download className="h-3.5 w-3.5 ml-1" />
                  تطبيق على الصفحة الحالية
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => handleDeleteTemplate(template.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

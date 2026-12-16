import { useEffect, useState } from 'react';
import { getCentralDataSourceState } from '../../../../../hooks/platform/useCentralDataSource';
import {
  PlatformControlOverridesService,
  type PageControlConfig,
  type PageTemplate,
} from '../../../../../services/domains/platform/PlatformControlOverridesService';

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
}

interface Options {
  activePage: PageControlConfig | null;
  scopeTenantId: string;
  setPages: (pages: PageControlConfig[]) => void;
  toast: ToastApi;
}

const isCentral = () => getCentralDataSourceState().active;

/** Page templates: local store, or the central server when it is the active data source. */
export function usePageTemplates({ activePage, scopeTenantId, setPages, toast }: Options) {
  const [templates, setTemplates] = useState<PageTemplate[]>([]);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateDescription, setNewTemplateDescription] = useState('');

  useEffect(() => {
    setTemplates(PlatformControlOverridesService.listPageTemplates());
    if (isCentral()) {
      void PlatformControlOverridesService.fetchTemplatesFromServer()
        .then(setTemplates)
        .catch(() => toast.error('تعذر تحميل القوالب المركزية — يُعرض آخر نسخة محفوظة محليًا.'));
    }
  }, []);

  const handleSaveAsTemplate = async () => {
    if (!newTemplateName.trim() || !activePage) return;
    const template: PageTemplate = {
      id: `template-${Date.now()}`,
      name: newTemplateName.trim(),
      description: newTemplateDescription.trim() || undefined,
      config: activePage,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    try {
      if (isCentral()) {
        await PlatformControlOverridesService.saveTemplateToServer(template);
        setTemplates(await PlatformControlOverridesService.fetchTemplatesFromServer());
      } else {
        PlatformControlOverridesService.savePageTemplate(template);
        setTemplates(PlatformControlOverridesService.listPageTemplates());
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر حفظ القالب');
      return;
    }
    setNewTemplateName('');
    setNewTemplateDescription('');
    toast.success(isCentral() ? 'تم حفظ القالب مركزيًا' : 'تم حفظ القالب بنجاح');
  };

  const handleApplyTemplate = (templateId: string) => {
    if (!activePage) return;
    const success = PlatformControlOverridesService.applyTemplateToPage(
      activePage.route,
      templateId,
      scopeTenantId,
      isCentral() ? templates : undefined,
    );
    if (success) {
      setPages(PlatformControlOverridesService.listPageConfigs(scopeTenantId));
      toast.success('تم تطبيق القالب على الصفحة');
    } else {
      toast.error('فشل في تطبيق القالب');
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    try {
      if (isCentral()) {
        await PlatformControlOverridesService.deleteTemplateFromServer(templateId);
        setTemplates(await PlatformControlOverridesService.fetchTemplatesFromServer());
      } else {
        PlatformControlOverridesService.deletePageTemplate(templateId);
        setTemplates(PlatformControlOverridesService.listPageTemplates());
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر حذف القالب');
      return;
    }
    toast.success('تم حذف القالب');
  };

  return {
    templates,
    newTemplateName,
    setNewTemplateName,
    newTemplateDescription,
    setNewTemplateDescription,
    handleSaveAsTemplate,
    handleApplyTemplate,
    handleDeleteTemplate,
  };
}

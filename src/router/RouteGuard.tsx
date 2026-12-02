import React, { Suspense, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { SettingsService } from '../services/domains/config/SettingsService';
import { getEffectiveBusinessType } from '../services/domains/config/BusinessTypeService';
import { AppConfigService } from '../services/domains/config/AppConfigService';
import { ConfigText } from '../components/config/ConfigText';
import { getBusinessModuleForPath, parseBusinessConfiguration, parseEnabledModules } from '../config/businessProfiles';
import { getModulePathOwner, withModuleDependencies } from '../config/moduleRegistry';
import { DEPLOYMENT_MODULES } from '../modules/featureModuleLoader';
import { OPEN_ALL_PAGES } from '../config/setupLifecycle';
import { isActivityPathHidden, getActivityHomePath } from '../config/activityPageVisibility';
import { CentralLicenseService } from '../services/domains/licensing/CentralLicenseService';
import { CentralFeaturePermissionService } from '../services/domains/licensing/CentralFeaturePermissionService';
import { PermissionService } from '../services/domains/auth/PermissionService';
import { useCentralConfigVersion } from '../hooks/useCentralConfig';
import type { User } from '../types';

export const PageLoader: React.FC = () => (
  <div className="flex-1 flex items-center justify-center h-full">
    <div className="flex flex-col items-center gap-3">
      <div className="w-7 h-7 border-2 border-line border-primary rounded-full animate-spin" />
      <p className="text-xs text-muted font-medium">
        <ConfigText k="shell.loading" fallback="جاري التحميل..." />
      </p>
    </div>
  </div>
);

interface ModuleGuardProps {
  currentUser: User;
  children: React.ReactNode;
}

export const ModuleGuard: React.FC<ModuleGuardProps> = ({ currentUser, children }) => {
  useCentralConfigVersion();
  const { pathname } = useLocation();
  const businessType = getEffectiveBusinessType();
  const modules = withModuleDependencies(parseEnabledModules(SettingsService.getValue('enabledModules'), businessType));
  const businessConfig = parseBusinessConfiguration(SettingsService.getValue('businessProfileConfig'), businessType);
  const moduleId = getBusinessModuleForPath(pathname);

  // يحدّث المسار الحالي لطبقة الصلاحيات غير المرتبطة بـ React (أزرار/إجراءات).
  // يُضبط أثناء الرسم حتى تُقيَّم صلاحيات أبناء الصفحة في نفس الدورة، ويُثبَّت
  // بعد الالتزام (useEffect) ليبقى صحيحًا مع التنقل/الإعادة.
  CentralFeaturePermissionService.setCurrentPath(pathname);
  useEffect(() => {
    CentralFeaturePermissionService.setCurrentPath(pathname);
  }, [pathname]);

  if (!PermissionService.canAccessPage(currentUser, pathname)) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-6 text-sm font-semibold text-ink-secondary">
        ليس لديك صلاحية للوصول إلى هذه الصفحة.
      </div>
    );
  }

  // Central license/config gating (best-effort, cached)
  const centralCfg = CentralLicenseService.getCachedConfig();
  const allowedModules = centralCfg?.config?.allowedModules;

  // Landing target for every redirect below. The activity home (e.g. the
  // restaurant dashboard) wins, but only when it would itself pass the same
  // guards — otherwise we fall back to /dashboard, then /settings, so a
  // redirect can never loop back onto a hidden or disabled page.
  const homePath = [getActivityHomePath(businessType), '/dashboard', '/settings'].find((candidate) => {
    if (isActivityPathHidden(candidate, businessType)) return false;
    if (!CentralFeaturePermissionService.isPageVisible(candidate)) return false;
    if (!AppConfigService.isPageEnabled(candidate)) return false;
    const candidateModule = getBusinessModuleForPath(candidate);
    if (candidateModule && !modules.includes(candidateModule)) return false;
    const candidateOwner = getModulePathOwner(candidate);
    if (candidateOwner && !DEPLOYMENT_MODULES.enabled.includes(candidateOwner)) return false;
    if (allowedModules && Array.isArray(allowedModules) && candidateModule && !allowedModules.includes(candidateModule)) return false;
    return true;
  }) ?? '/dashboard';

  // Feature-based deployment: a module that this build does not include is never
  // routed, even in open-pages mode. Core pages (no owning module) are always included.
  const deploymentOwner = getModulePathOwner(pathname);
  if (deploymentOwner && !DEPLOYMENT_MODULES.enabled.includes(deploymentOwner)) {
    return <Navigate to={homePath} replace />;
  }

  // وضع التشغيل المحلي: فتح كل الصفحات دون أي بوابة (وحدات/مظهر/قيود مركزية).
  if (OPEN_ALL_PAGES) {
    return <Suspense fallback={<PageLoader />}><div key={pathname} className="page-transition-wrapper min-h-full w-full">{children}</div></Suspense>;
  }

  if (!CentralFeaturePermissionService.isPageVisible(pathname)) {
    return <Navigate to={homePath} replace />;
  }
  if (allowedModules && Array.isArray(allowedModules) && moduleId && !allowedModules.includes(moduleId)) {
    return <Navigate to={homePath} replace />;
  }

  if (!AppConfigService.isPageEnabled(pathname)) {
    return <Navigate to={homePath} replace />;
  }
  if (isActivityPathHidden(pathname, businessType)) {
    return <Navigate to={homePath} replace />;
  }
  if (moduleId && (!modules.includes(moduleId) || (moduleId === 'inventory' && !businessConfig.trackInventory))) {
    return <Navigate to={homePath} replace />;
  }

  return <Suspense fallback={<PageLoader />}><div key={pathname} className="page-transition-wrapper min-h-full w-full">{children}</div></Suspense>;
};

// Shorthand alias for concise route definitions
export const S = ModuleGuard;

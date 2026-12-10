import React from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { getCentralDataSourceState } from '../../../hooks/platform/useCentralDataSource';

/**
 * يراقب حالة مصدر البيانات (محلي/مركزي) ويتفاعل مع تغيّرها.
 * الإعداد `platform.dataSource` لا يُصدر حدثًا، لذلك نعيد الفحص دوريًا وعند التركيز.
 */
export function useCentralConnectionState() {
  const [state, setState] = React.useState(() => getCentralDataSourceState());
  const refresh = React.useCallback(() => setState(getCentralDataSourceState()), []);
  React.useEffect(() => {
    const timer = window.setInterval(refresh, 3000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  return { state, refresh };
}

interface CentralConnectionGuardProps {
  /** مسارات تبقى متاحة رغم انقطاع الاتصال المركزي (مثل الإعدادات للرجوع إلى Local صراحةً). */
  allowPaths?: string[];
  pathname: string;
  children: React.ReactNode;
}

/**
 * يمنع الرجوع الصامت إلى البيانات المحلية عند اختيار الوضع المركزي:
 * إذا كان Central مُختارًا لكن الجسر غير متاح، تُحجب صفحات البيانات
 * (قراءة وكتابة) وتظهر رسالة صريحة بدل عرض بيانات محلية على أنها مركزية.
 */
export const CentralConnectionGuard: React.FC<CentralConnectionGuardProps> = ({
  allowPaths = ['/platform/settings'],
  pathname,
  children,
}) => {
  const { state, refresh } = useCentralConnectionState();

  if (!state.misconfigured || allowPaths.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return <>{children}</>;
  }

  return (
    <div
      role="alert"
      className="mx-auto mt-10 max-w-xl rounded-2xl border border-danger-border bg-danger-soft p-6 text-center"
    >
      <CloudOff className="mx-auto h-10 w-10 text-danger" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-extrabold text-danger">الاتصال بالسيرفر المركزي غير متاح</h2>
      <p className="mt-2 text-sm font-semibold text-ink-secondary">
        مصدر البيانات مضبوط على «مركزي» لكن بوابة الاتصال غير موجودة في هذا التشغيل. لن يتم عرض
        بيانات محلية بدلاً منها، وتم تعطيل القراءة والكتابة في هذه الصفحة حتى يعود الاتصال.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={refresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink hover:border-line-strong"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          إعادة فحص الاتصال
        </button>
        <a
          href="#/platform/settings"
          className="inline-flex items-center rounded-lg bg-surface px-3 py-2 text-xs font-bold text-ink-secondary border border-line hover:border-line-strong"
        >
          فتح الإعدادات لتغيير المصدر
        </a>
      </div>
    </div>
  );
};

export default CentralConnectionGuard;

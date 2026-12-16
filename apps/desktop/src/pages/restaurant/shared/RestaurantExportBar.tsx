import React from 'react';
import { FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { ExportService } from '../../../services/shared/ExportService';
import {
  buildExportHtml,
  exportToExcel,
  exportToPdf,
  printHtml,
  type ExportColumn,
} from '../../../utils/export/export';

export const RESTAURANT_EXPORT_PERMISSION = 'restaurant.reports.export';

export interface RestaurantExportBarProps {
  title: string;
  subtitle?: string;
  fileName: string;
  columns: ExportColumn[];
  rows: Array<Record<string, unknown>>;
  kpis?: Array<{ label: string; value: string | number; hint?: string }>;
  disabled?: boolean;
}

/** Excel / PDF export + print buttons shared by every restaurant list/report page. */
export const RestaurantExportBar: React.FC<RestaurantExportBarProps> = ({
  title, subtitle, fileName, columns, rows, kpis, disabled,
}) => {
  const toast = useToast();
  if (!ExportService.canExport(RESTAURANT_EXPORT_PERMISSION)) return null;

  const options = () => ({
    title, subtitle, fileName, columns, rows, kpis, permission: RESTAURANT_EXPORT_PERMISSION,
  });
  const run = (fn: () => void) => {
    try { fn(); } catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر التصدير.'); }
  };
  const empty = disabled || rows.length === 0;

  return (
    <>
      <Button size="sm" variant="secondary" disabled={empty} leadingIcon={<FileSpreadsheet size={14} />}
        onClick={() => run(() => exportToExcel(options()))}>Excel</Button>
      <Button size="sm" variant="secondary" disabled={empty} leadingIcon={<FileText size={14} />}
        onClick={() => run(() => exportToPdf(options()))}>PDF</Button>
      <Button size="sm" variant="secondary" disabled={empty} leadingIcon={<Printer size={14} />}
        onClick={() => run(() => printHtml(buildExportHtml(options())))}>طباعة</Button>
    </>
  );
};

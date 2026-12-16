import React, { useEffect, useMemo } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ExternalLink } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { CustomizationService } from '../../services/domains/config/CustomizationService';
import type { CustomPage, CustomPageBlock } from '../../config/customizationCatalog';

const blockCls: Record<CustomPageBlock['kind'], string> = {
  heading: 'text-lg font-extrabold text-ink',
  paragraph: 'text-sm leading-7 text-ink-secondary whitespace-pre-wrap',
  metric: 'text-3xl font-black text-primary',
  link: 'inline-flex items-center gap-2 rounded-xl border border-line bg-surface-muted px-4 py-2 text-xs font-bold text-ink hover:bg-primary-soft',
  table: 'w-full text-sm',
};

/** Generic renderer for administrator-defined pages. */
const BlockView: React.FC<{ block: CustomPageBlock }> = ({ block }) => {
  if (block.kind === 'link') {
    const href = block.value.trim();
    const external = /^https?:\/\//i.test(href);
    const content = <>{block.label || href}<ExternalLink className="h-3.5 w-3.5" /></>;
    return external
      ? <a className={blockCls.link} href={href} target="_blank" rel="noreferrer">{content}</a>
      : <Link className={blockCls.link} to={href || '#'}>{content}</Link>;
  }
  if (block.kind === 'metric') {
    return (
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="text-[11px] font-bold text-muted">{block.label}</div>
        <div className={blockCls.metric}>{block.value}</div>
        {block.note && <div className="mt-1 text-[11px] text-muted">{block.note}</div>}
      </div>
    );
  }
  if (block.kind === 'table') {
    let rows: string[][] = [];
    try {
      const parsed = JSON.parse(block.value);
      if (Array.isArray(parsed)) rows = parsed.map((row) => (Array.isArray(row) ? row : [String(row)]));
    } catch { /* invalid table data */ }
    return (
      <div className="overflow-hidden rounded-2xl border border-line">
        <table className={blockCls.table}>
          <thead><tr>{rows[0]?.map((cell, i) => <th key={i} className="border-b border-line bg-surface-muted px-3 py-2 text-right text-[11px] font-bold text-ink">{cell}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className="border-b border-line/60 px-3 py-2 text-ink-secondary">{cell}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
    );
  }
  return (
    <section>
      {block.label && <h2 className={`${blockCls[block.kind]} mb-2`}>{block.label}</h2>}
      {block.value && <p className={blockCls.paragraph}>{block.value}</p>}
      {block.note && <p className="mt-2 text-[11px] text-muted">{block.note}</p>}
    </section>
  );
};

export const DynamicPage: React.FC = () => {
  const { pathname } = useLocation();
  const [, forceRender] = React.useReducer((value) => value + 1, 0);
  useEffect(() => CustomizationService.subscribe(forceRender), []);

  const page = useMemo<CustomPage | null>(
    () => CustomizationService.getPage(pathname),
    // Recompute after a customization change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pathname, forceRender],
  );

  if (!page || !page.enabled) {
    return (
      <div className="space-y-4">
        <PageHeader title="الصفحة غير متاحة" description="لم يتم العثور على هذه الصفحة أو تم تعطيلها." disableActivityCopy />
        <Link to="/dashboard" className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white">
          <ArrowLeft className="h-4 w-4" /> العودة للرئيسية
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title={page.label} description={page.description} disableActivityCopy />
      {page.blocks.length === 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-muted p-4 text-xs text-muted">
          <AlertCircle className="h-4 w-4" /> لا يوجد محتوى لهذه الصفحة بعد — أضف محتوى من إعدادات التخصيص.
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {page.blocks.map((block) => (
          <div key={block.id} className={block.kind === 'paragraph' || block.kind === 'heading' || block.kind === 'table' ? 'md:col-span-2' : ''}>
            <BlockView block={block} />
          </div>
        ))}
      </div>
    </div>
  );
};

export default DynamicPage;

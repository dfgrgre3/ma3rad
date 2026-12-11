import React from 'react';
import { useReturnsPage } from './useReturnsPage';
import { ReturnsHeader } from './components/ReturnsHeader';
import { ReturnsRestoreBanner } from './components/ReturnsRestoreBanner';
import { ReturnsFilters } from './components/ReturnsFilters';
import { ReturnsTable } from './components/ReturnsTable';
import { ReturnFormModal } from './components/ReturnFormModal';
import { ReturnDetailModal } from './components/ReturnDetailModal';
import { ReturnDocPreview } from './components/ReturnDocPreview';

export const ReturnsPage: React.FC = () => {
  const ctx = useReturnsPage();

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <ReturnsHeader ctx={ctx} />

      <ReturnsRestoreBanner ctx={ctx} />

      <ReturnsFilters ctx={ctx} />

      <ReturnsTable ctx={ctx} />

      <ReturnFormModal ctx={ctx} />

      <ReturnDetailModal ctx={ctx} />

      <ReturnDocPreview ctx={ctx} />
    </div>
  );
};

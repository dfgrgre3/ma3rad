import React from 'react';
import { Search } from 'lucide-react';
import type { ProductsActivityCopy } from '../../../config/productsActivityCopy';

interface CountSessionsToolbarProps {
  pc: ProductsActivityCopy;
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
}

export const CountSessionsToolbar: React.FC<CountSessionsToolbarProps> = ({
  pc,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
}) => {
  return (
    <div className="p-4 bg-surface border-b border-line flex gap-3">
      <div className="relative flex-1">
        <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
        <input
          type="text"
          placeholder={pc.cntSearchPlaceholder}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="ui-input w-full pr-10"
        />
      </div>
      <select value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)} className="ui-input">
        <option value="ALL">{pc.cntFilterAll}</option>
        <option value="COUNTING">{pc.cntFilterCounting}</option>
        <option value="REVIEW">{pc.cntFilterReview}</option>
        <option value="POSTED">{pc.cntFilterPosted}</option>
        <option value="CANCELLED">{pc.cntFilterCancelled}</option>
      </select>
    </div>
  );
};

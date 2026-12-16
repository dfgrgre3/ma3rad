import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { type AppConfigDomain } from '../../../../config/appConfiguration';
import { inputCls } from '../appConfigHelpers';

export const ManualEntryForm: React.FC<{
  domain: AppConfigDomain;
  readOnly: boolean;
  placeholderKey: string;
  fields?: unknown;
  onAdd: (key: string) => void;
}> = ({ readOnly, placeholderKey, onAdd }) => {
  const [key, setKey] = useState('');
  return (
    <div className="flex flex-wrap gap-2">
      <input
        value={key}
        onChange={(event) => setKey(event.target.value)}
        placeholder={placeholderKey}
        dir="ltr"
        className={`${inputCls} max-w-md font-mono`}
        aria-label="مفتاح الهدف"
      />
      <button
        type="button"
        disabled={readOnly || !key.trim()}
        onClick={() => {
          onAdd(key.trim());
          setKey('');
        }}
        className="flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary disabled:opacity-40"
      >
        <Check className="h-4 w-4" /> إضافة
      </button>
    </div>
  );
};

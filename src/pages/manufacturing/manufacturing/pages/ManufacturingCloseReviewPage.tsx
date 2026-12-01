import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { CloseReviewTab } from '../tabs/CloseReviewTab';

export const ManufacturingCloseReviewPage: React.FC = () => (
  <ManufacturingTabShell tab="closeReview">{(shared) => <CloseReviewTab {...shared} />}</ManufacturingTabShell>
);

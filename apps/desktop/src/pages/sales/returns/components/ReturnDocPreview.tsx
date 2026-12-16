import React from 'react';
import { DocumentPreviewModal } from '../../../../components/documents/DocumentPreviewModal';
import type { ReturnsPageContext } from '../useReturnsPage';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnDocPreview: React.FC<Props> = ({ ctx }) => {
  const { docPreview, setDocPreview } = ctx;
  return (
    <>
      {docPreview && (
        <DocumentPreviewModal
          title={docPreview.title}
          subtitle={docPreview.subtitle}
          fileName={docPreview.fileName}
          html={docPreview.html}
          onClose={() => setDocPreview(null)}
          onDownloadExcel={docPreview.excel}
        />
      )}
    </>
  );
};

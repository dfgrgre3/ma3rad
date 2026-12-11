import React from 'react';
import type { EmployeeContractsContext } from '../useEmployeeContracts';
import { TerminationModal } from './ContractActionModals';
import { RenewalModal } from './ContractActionModals';
import { AddendumModal } from './ContractActionModals';
import { ContractDetailPanel } from './ContractDetailPanel';
import { UploadSignedModal } from './UploadSignedModal';
import { LifecycleModal } from './LifecycleModal';

interface Props {
  ctx: EmployeeContractsContext;
}

export const ContractModals: React.FC<Props> = ({ ctx }) => {
  const { activate, addendumContract, approve, canApprove, canManage, canTerminate, detailContract, handleAddendum, handleDownloadSigned, handlePrint, handleRenew, handleSendForReview, handleTerminate, handleUploadSigned, handleUploadSignedFile, historyContractNumber, historyEmployeeName, lifecycleHistory, remove, renewContract, saving, setAddendumContract, setDetailContract, setLifecycleHistory, setRenewContract, setTerminateContract, setUploadContract, showHistory, terminateContract, uploadContract } = ctx;
  return (
    <>

      {detailContract && (
        <ContractDetailPanel
          contract={detailContract}
          onClose={() => setDetailContract(null)}
          onRenew={(c) => { setRenewContract(c); setDetailContract(null); }}
          onAddendum={(c) => { setAddendumContract(c); setDetailContract(null); }}
          onTerminate={(c) => { setTerminateContract(c); setDetailContract(null); }}
          onApprove={approve}
          onActivate={(c) => { activate(c); setDetailContract(null); }}
          onRemove={remove}
          onShowHistory={(c) => { showHistory(c); setDetailContract(null); }}
          onUploadSigned={(c) => { setUploadContract(c); setDetailContract(null); }}
          onSendForReview={handleSendForReview}
          onDownloadSigned={handleDownloadSigned}
          onPrint={handlePrint}
          canManage={canManage}
          canTerminate={canTerminate}
          canApprove={canApprove}
        />
      )}

      {terminateContract && (
        <TerminationModal
          contract={terminateContract}
          onClose={() => setTerminateContract(null)}
          onConfirm={handleTerminate}
          saving={saving}
        />
      )}

      {renewContract && (
        <RenewalModal
          contract={renewContract}
          onClose={() => setRenewContract(null)}
          onConfirm={handleRenew}
          saving={saving}
        />
      )}

      {addendumContract && (
        <AddendumModal
          contract={addendumContract}
          onClose={() => setAddendumContract(null)}
          onConfirm={handleAddendum}
          saving={saving}
        />
      )}

      {uploadContract && (
        <UploadSignedModal
          contract={uploadContract}
          onClose={() => setUploadContract(null)}
          onConfirm={handleUploadSigned}
          onUploadFile={(d) => void handleUploadSignedFile(d)}
          saving={saving}
        />
      )}

      {lifecycleHistory && (
        <LifecycleModal
          history={lifecycleHistory}
          employeeName={historyEmployeeName}
          contractNumber={historyContractNumber}
          onClose={() => setLifecycleHistory(null)}
        />
      )}
    </>
  );
};

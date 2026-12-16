import React from 'react';
import { type TabKey, type LocationRow } from './facilityHelpers';
import type { useFacilityManagementBase } from './useFacilityManagementBase';

export function useFacilityManagementPart2(s: ReturnType<typeof useFacilityManagementBase>) {
  const { activeTab, assets, contracts, editForm, editingId, load, locations, safetyRecords, search, service, setActiveTab, setEditForm, setEditingId, setError, setForm, setModalOpen, setNotice, setSaving, workOrders } = s;
  const submitEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (!editingId) throw new Error('لا يوجد سجل محدد للتعديل.');
      if (activeTab === 'locations') {
        await service.updateLocation({
          id: editingId,
          name: editForm.name || undefined,
          code: editForm.code || undefined,
          address: editForm.address || undefined,
          managerUserId: editForm.managerUserId || undefined,
          locationType: editForm.locationType as LocationRow['locationType'] | undefined,
          parentId: editForm.parentId || undefined,
        });
      }
      if (activeTab === 'assets') {
        await service.updateAsset({
          id: editingId,
          name: editForm.name || undefined,
          code: editForm.code || undefined,
          category: editForm.category || undefined,
          serialNumber: editForm.serialNumber || undefined,
          responsibleUserId: editForm.responsibleUserId || undefined,
          warrantyExpiresAt: editForm.warrantyExpiresAt || undefined,
          notes: editForm.notes || undefined,
        });
      }
      if (activeTab === 'machines') {
        await service.updateAsset({
          id: editingId,
          name: editForm.name || undefined,
          code: editForm.code || undefined,
          serialNumber: editForm.serialNumber || undefined,
          manufacturer: editForm.manufacturer || undefined,
          model: editForm.model || undefined,
          productionLineId: editForm.productionLineId || null,
          capacityNote: editForm.capacityNote || undefined,
          allowedHours: editForm.allowedHours ? Number(editForm.allowedHours) : null,
          energyConsumption: editForm.energyConsumption ? Number(editForm.energyConsumption) : null,
          controllerRef: editForm.controllerRef || null,
          purchaseDate: editForm.purchaseDate || undefined,
          supplier: editForm.supplier || undefined,
          purchasePrice: editForm.purchasePrice ? Number(editForm.purchasePrice) : undefined,
          responsibleEmployeeId: editForm.responsibleEmployeeId || null,
          warrantyExpiresAt: editForm.warrantyExpiresAt || undefined,
          notes: editForm.notes || undefined,
          isMachine: true,
        });
      }
      if (activeTab === 'maintenance') {
        await service.updateWorkOrder({
          id: editingId,
          title: editForm.title || undefined,
          description: editForm.description || undefined,
          priority: editForm.priority as any,
          scheduledDate: editForm.scheduledDate || undefined,
          vendorName: editForm.vendorName || undefined,
          laborCost: editForm.laborCost ? Number(editForm.laborCost) : undefined,
          partsCost: editForm.partsCost ? Number(editForm.partsCost) : undefined,
          serviceCost: editForm.serviceCost ? Number(editForm.serviceCost) : undefined,
          expenseId: editForm.expenseId || undefined,
          inventoryTransactionId: editForm.inventoryTransactionId || undefined,
        });
      }
      if (activeTab === 'contracts') {
        await service.updateContract({
          id: editingId,
          title: editForm.title || undefined,
          vendorName: editForm.vendorName || undefined,
          startsAt: editForm.startsAt || undefined,
          endsAt: editForm.endsAt || undefined,
          nextPaymentDate: editForm.nextPaymentDate || undefined,
          paymentAmount: editForm.paymentAmount ? Number(editForm.paymentAmount) : undefined,
          paymentCycle: editForm.paymentCycle as any,
          expenseReference: editForm.expenseReference || undefined,
          status: editForm.status as any,
        });
      }
      if (activeTab === 'safety') {
        await service.updateSafetyRecord({
          id: editingId,
          title: editForm.title || undefined,
          checklistName: editForm.checklistName || undefined,
          result: editForm.result || undefined,
          riskLevel: editForm.riskLevel || undefined,
          observations: editForm.observations || undefined,
          correctiveAction: editForm.correctiveAction || undefined,
          dueDate: editForm.dueDate || undefined,
        });
      }
      setModalOpen(false);
      setEditingId(null);
      setEditForm({});
      setNotice('تم تعديل السجل.');
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر تعديل السجل.');
    } finally {
      setSaving(false);
    }
  };

  const visible = (text: string) => text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const openForm = (tab: TabKey) => { setActiveTab(tab); setForm({}); setError(''); setModalOpen(true); };
  const openEdit = (tab: TabKey, id: string) => {
    setActiveTab(tab);
    setEditingId(id);
    setEditForm({});
    setError('');
    setModalOpen(true);
    if (tab === 'locations') {
      const item = locations.find((i) => i.id === id);
      if (item) setEditForm({ name: item.name, code: item.code || '', address: item.address || '', managerUserId: item.managerUserId || '', locationType: item.locationType, parentId: item.parentId || '' });
    }
    if (tab === 'assets') {
      const item = assets.find((i) => i.id === id);
      if (item) setEditForm({ name: item.name, code: item.code, category: item.category, serialNumber: item.serialNumber || '', responsibleUserId: item.responsibleUserId || '', warrantyExpiresAt: item.warrantyExpiresAt || '', notes: item.notes || '' });
    }
    if (tab === 'maintenance') {
      const item = workOrders.find((i) => i.id === id);
      if (item) setEditForm({ title: item.title, description: item.description || '', priority: item.priority, scheduledDate: item.scheduledDate || '', vendorName: item.vendorName || '', laborCost: String(item.laborCost || ''), partsCost: String(item.partsCost || ''), serviceCost: String(item.serviceCost || ''), expenseId: item.expenseId || '', inventoryTransactionId: item.inventoryTransactionId || '' });
    }
    if (tab === 'contracts') {
      const item = contracts.find((i) => i.id === id);
      if (item) setEditForm({ title: item.title, vendorName: item.vendorName, startsAt: item.startsAt || '', endsAt: item.endsAt || '', nextPaymentDate: item.nextPaymentDate || '', paymentAmount: String(item.paymentAmount / 100), paymentCycle: item.paymentCycle, expenseReference: item.expenseReference || '', status: item.status });
    }
    if (tab === 'safety') {
      const item = safetyRecords.find((i) => i.id === id);
      if (item) setEditForm({ title: item.title, checklistName: item.checklistName || '', result: item.result, riskLevel: item.riskLevel || '', observations: item.observations || '', correctiveAction: item.correctiveAction || '', dueDate: item.dueDate || '' });
    }
    if (tab === 'machines') {
      const item = assets.find((i) => i.id === id);
      if (item) setEditForm({
        locationId: item.locationId, productionLineId: item.productionLineId || '', name: item.name, code: item.code,
        manufacturer: item.manufacturer || '', model: item.model || '', serialNumber: item.serialNumber || '',
        purchaseDate: item.purchaseDate || '', supplier: item.supplier || '', purchasePrice: item.purchasePrice ? String(item.purchasePrice) : '',
        capacityNote: item.capacityNote || '', allowedHours: item.allowedHours != null ? String(item.allowedHours) : '',
        energyConsumption: item.energyConsumption != null ? String(item.energyConsumption) : '',
        controllerRef: item.controllerRef || '',
        responsibleEmployeeId: item.responsibleEmployeeId || '', warrantyExpiresAt: item.warrantyExpiresAt || '', notes: item.notes || '',
      });
    }
    if (tab === 'maintenance') {
      const item = workOrders.find((i) => i.id === id);
      if (item) setEditForm({ title: item.title, description: item.description || '', priority: item.priority, scheduledDate: item.scheduledDate || '', vendorName: item.vendorName || '', laborCost: String(item.laborCost), partsCost: String(item.partsCost), serviceCost: String(item.serviceCost), expenseId: item.expenseId || '', inventoryTransactionId: item.inventoryTransactionId || '' });
    }
  };

  return {
    openEdit,
    openForm,
    submitEdit,
    visible,
  };
}

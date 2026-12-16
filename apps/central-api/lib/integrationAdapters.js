'use strict';

/**
 * Base contract for external integration adapters (Biometrics, Banks, Machines, etc.).
 * Each adapter normalizes external payloads into a uniform internal envelope
 * scoped by tenantId and optional plantId.
 */
class IntegrationAdapter {
  /**
   * @param {object} meta
   * @param {string} meta.type - Unique adapter type (e.g. 'biometric', 'bank', 'machine')
   * @param {string} meta.labelAr - Arabic display name
   * @param {string} meta.labelEn - English display name
   */
  constructor({ type, labelAr, labelEn }) {
    if (!type) {
      throw new Error('IntegrationAdapter requires a non-empty type');
    }
    this.type = type;
    this.labelAr = labelAr || type;
    this.labelEn = labelEn || type;
  }

  /** Validate adapter-specific configuration before saving or running. */
  validateConfig(config) {
    if (!config || typeof config !== 'object') {
      return { valid: false, error: 'config must be an object' };
    }
    return { valid: true };
  }

  /** Test connectivity to the external system/device. */
  async testConnection(config) {
    const check = this.validateConfig(config);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    // Shape-only validation: no network/device call is made here. Callers must
    // not present this as a successful connection.
    return {
      ok: true,
      adapter: this.type,
      stage: 'CONFIG_VALID',
      configValid: true,
      networkReachable: null,
      authenticated: null,
      dataVerified: null,
      message: 'الإعدادات صحيحة شكليًا فقط — لم يتم اختبار اتصال فعلي',
    };
  }

  /** Normalize an incoming payload into a uniform integration event. */
  async ingest(payload, context = {}) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('payload must be an object');
    }
    return {
      adapterType: this.type,
      tenantId: context.tenantId || null,
      plantId: context.plantId || null,
      receivedAt: new Date().toISOString(),
      records: Array.isArray(payload.records) ? payload.records : [payload],
    };
  }
}

class BiometricAdapter extends IntegrationAdapter {
  constructor() {
    super({
      type: 'biometric',
      labelAr: 'أجهزة البصمة والحضور',
      labelEn: 'Biometric Attendance Devices',
    });
  }

  validateConfig(config) {
    const base = super.validateConfig(config);
    if (!base.valid) return base;
    if (!config.host) {
      return { valid: false, error: 'host is required for biometric adapter' };
    }
    return { valid: true };
  }

  async ingest(payload, context = {}) {
    const rawList = Array.isArray(payload?.logs) ? payload.logs : [];
    const records = rawList.map((entry) => ({
      employeeCode: String(entry.employeeCode || entry.userId || ''),
      timestamp: entry.timestamp || new Date().toISOString(),
      direction: entry.direction === 'out' ? 'out' : 'in',
      deviceId: entry.deviceId || payload.deviceId || null,
    }));
    return {
      adapterType: this.type,
      tenantId: context.tenantId || null,
      plantId: context.plantId || null,
      receivedAt: new Date().toISOString(),
      records,
    };
  }
}

class BankAdapter extends IntegrationAdapter {
  constructor() {
    super({
      type: 'bank',
      labelAr: 'البنوك وكشوف الحسابات',
      labelEn: 'Bank Feeds & Statements',
    });
  }

  validateConfig(config) {
    const base = super.validateConfig(config);
    if (!base.valid) return base;
    if (!config.accountNumber) {
      return { valid: false, error: 'accountNumber is required for bank adapter' };
    }
    return { valid: true };
  }

  async ingest(payload, context = {}) {
    const rawList = Array.isArray(payload?.transactions) ? payload.transactions : [];
    const records = rawList.map((tx) => ({
      reference: String(tx.reference || ''),
      amount: Number(tx.amount || 0),
      currency: tx.currency || 'EGP',
      bookedAt: tx.bookedAt || new Date().toISOString(),
      description: tx.description || '',
    }));
    return {
      adapterType: this.type,
      tenantId: context.tenantId || null,
      plantId: context.plantId || null,
      receivedAt: new Date().toISOString(),
      records,
    };
  }
}

class MachineAdapter extends IntegrationAdapter {
  constructor() {
    super({
      type: 'machine',
      labelAr: 'ماكينات الإنتاج والجودة',
      labelEn: 'Production & Quality Machines',
    });
  }

  validateConfig(config) {
    const base = super.validateConfig(config);
    if (!base.valid) return base;
    if (!config.machineId) {
      return { valid: false, error: 'machineId is required for machine adapter' };
    }
    return { valid: true };
  }

  async ingest(payload, context = {}) {
    const rawList = Array.isArray(payload?.readings) ? payload.readings : [];
    const records = rawList.map((r) => ({
      machineId: String(r.machineId || payload.machineId || ''),
      workOrderId: r.workOrderId || null,
      producedQty: Number(r.producedQty || 0),
      rejectedQty: Number(r.rejectedQty || 0),
      recordedAt: r.recordedAt || new Date().toISOString(),
    }));
    return {
      adapterType: this.type,
      tenantId: context.tenantId || null,
      plantId: context.plantId || null,
      receivedAt: new Date().toISOString(),
      records,
    };
  }
}

class IntegrationAdapterRegistry {
  constructor() {
    this.adapters = new Map();
  }

  register(adapter) {
    if (!(adapter instanceof IntegrationAdapter)) {
      throw new Error('Adapter must extend IntegrationAdapter');
    }
    this.adapters.set(adapter.type, adapter);
    return this;
  }

  get(type) {
    return this.adapters.get(type) || null;
  }

  list() {
    return Array.from(this.adapters.values()).map((a) => ({
      type: a.type,
      labelAr: a.labelAr,
      labelEn: a.labelEn,
    }));
  }

  async ingest(type, payload, context = {}) {
    const adapter = this.get(type);
    if (!adapter) {
      throw new Error(`Unknown integration adapter: ${type}`);
    }
    return adapter.ingest(payload, context);
  }
}

function createDefaultAdapterRegistry() {
  return new IntegrationAdapterRegistry()
    .register(new BiometricAdapter())
    .register(new BankAdapter())
    .register(new MachineAdapter());
}

module.exports = {
  IntegrationAdapter,
  BiometricAdapter,
  BankAdapter,
  MachineAdapter,
  IntegrationAdapterRegistry,
  createDefaultAdapterRegistry,
};

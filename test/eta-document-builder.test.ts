import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EtaInvoiceBuilder, EtaDocumentValidationError, type EtaIssuerConfig } from '../src/services/domains/sales/EtaDocumentBuilder.ts';
import { createEtaIntegration } from '../src/services/domains/sales/EtaIntegration.ts';
import { EtaElectronicInvoiceProvider } from '../src/services/domains/sales/ElectronicInvoiceService.ts';

const issuer: EtaIssuerConfig = {
  taxpayerId: '123456789', name: 'Ceramic Co', type: 'B', branchId: '0', governate: 'Cairo',
  regionCity: 'Nasr City', street: 'Main St', buildingNumber: '1', activityCode: '4663',
  itemType: 'EGS', itemCodePrefix: 'EG-123456789-', unitType: 'MTK', vatRate: 14, vatSubType: 'V009',
};
const item = { product_id: 'p1', product_name: 'بلاط', product_sku: 'T100', quantity_m2: 10, unit_price: 100, discount_amount: 0, total_price: 1000 };
const invoice = { id: 'inv1', invoice_number: 'INV-1', date: '2026-01-05T10:00:00.000Z', total_amount: 1140, tax_amount: 140, discount_amount: 0 };
const customer = { name: 'Client', address: 'Cairo', national_id: '' };

test('builds an ETA v1.0 document that reconciles with the invoice', () => {
  const doc: any = new EtaInvoiceBuilder(issuer).build({ invoice, customer, items: [item] });
  assert.equal(doc.documentType, 'I');
  assert.equal(doc.totalAmount, 1140);
  assert.equal(doc.netAmount, 1000);
  assert.deepEqual(doc.taxTotals, [{ taxType: 'T1', amount: 140 }]);
  assert.equal(doc.invoiceLines[0].itemCode, 'EG-123456789-T100');
  assert.equal(doc.dateTimeIssued, '2026-01-05T10:00:00Z');
});

test('refuses documents whose totals do not reconcile (e.g. shipping not mapped)', () => {
  assert.throws(
    () => new EtaInvoiceBuilder(issuer).build({ invoice: { ...invoice, total_amount: 1240 }, customer, items: [item] }),
    EtaDocumentValidationError,
  );
});

test('refuses missing issuer data and unidentified large B2C receivers', () => {
  const bad = new EtaInvoiceBuilder({ ...issuer, activityCode: '' });
  assert.throws(() => bad.build({ invoice, customer, items: [item] }), /كود النشاط/);
  const big = { ...invoice, total_amount: 57000, tax_amount: 7000 };
  assert.throws(
    () => new EtaInvoiceBuilder(issuer).build({ invoice: big, customer, items: [{ ...item, quantity_m2: 500, total_price: 50000 }] }),
    /50,000/,
  );
});

test('integration reports what is missing and only builds a provider when fully configured', async () => {
  assert.ok(createEtaIntegration(null, undefined).missing.length >= 3);
  const noSigner = createEtaIntegration({ environment: 'preprod', clientId: 'a', clientSecret: 'b', issuer }, undefined);
  assert.equal(noSigner.providerFactory, undefined);
  assert.ok(noSigner.documentBuilder);

  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(String(url));
    if (String(url).endsWith('/connect/token')) return new Response(JSON.stringify({ access_token: 't' }), { status: 200 });
    return new Response(JSON.stringify({ submissionUUID: 's1', acceptedDocuments: [{ internalId: 'inv1', uuid: 'u1' }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const ready = createEtaIntegration({ environment: 'preprod', clientId: 'a', clientSecret: 'b', issuer }, async (d) => d, fetcher);
  assert.deepEqual(ready.missing, []);
  const provider = ready.providerFactory!();
  assert.ok(provider instanceof EtaElectronicInvoiceProvider);
  const res = await provider.submit({ internalId: 'inv1', payload: { a: 1 } });
  assert.equal(res.submissionId, 's1');
  assert.ok(calls[0].startsWith('https://api.preprod.invoicing.eta.gov.eg'));
});

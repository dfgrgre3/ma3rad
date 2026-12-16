import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xbarR, imr, capability, westernElectric } from '../src/services/domains/manufacturing/ManufacturingService/spc.ts';

const close = (a: number, b: number, e = 1e-3) => assert.ok(Math.abs(a - b) < e, `${a} !~ ${b}`);

test('xbarR limits use A2/D3/D4', () => {
  const r = xbarR([[10, 12, 11, 13, 9], [11, 11, 12, 12, 10]]); // ranges 4 and 2 => Rbar 3
  assert.equal(r.subgroupSize, 5);
  close(r.xbarLimits.cl, 11.1);
  close(r.xbarLimits.ucl, 11.1 + 0.577 * 3);
  close(r.rLimits.ucl, 2.114 * 3);
  close(r.rLimits.lcl, 0);
  close(r.sigmaWithin, 3 / 2.326);
  assert.throws(() => xbarR([[1, 2], [1, 2, 3]]));
});

test('imr limits use MRbar/1.128', () => {
  const r = imr([10, 12, 11, 13]); // MR 2,1,2 => 5/3
  close(r.iLimits.cl, 11.5);
  close(r.sigmaWithin, (5 / 3) / 1.128);
  close(r.iLimits.ucl, 11.5 + 3 * r.sigmaWithin);
  close(r.mrLimits.ucl, 3.267 * 5 / 3);
});

test('capability indices', () => {
  const vals = [9, 10, 11, 10, 10, 10];
  const c = capability(vals, 0.5, 8, 12);
  close(c.cp!, 4 / 3);
  close(c.cpk!, 4 / 3);
  const one = capability(vals, 0.5, null, 12);
  assert.equal(one.cp, null);
  close(one.cpk!, 2 / 1.5);
  assert.equal(capability([5, 5, 5], 0, 1, 9).cp, null);
});

test('western electric rules', () => {
  assert.deepEqual(westernElectric([0, 0, 3.5, 0], 0, 1).map((v) => [v.index, v.rule]), [[2, 1]]);
  assert.ok(westernElectric([0, 2.5, 0, 2.2], 0, 1).some((v) => v.rule === 2 && v.index === 3));
  assert.ok(westernElectric([1.5, 1.5, 0, 1.5, 1.5], 0, 1).some((v) => v.rule === 3));
  assert.ok(westernElectric([1, 1, 1, 1, 1, 1, 1, 1], 0, 1).some((v) => v.rule === 4));
  assert.equal(westernElectric([1, 1, 1, 1, 1, 1, 1, -1], 0, 1).some((v) => v.rule === 4), false);
});

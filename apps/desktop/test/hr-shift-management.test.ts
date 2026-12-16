import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateShiftHours } from '../src/services/domains/hr/ShiftManagementService';

describe('HR Shift Management', () => {
  it('calculates net hours for a standard morning shift', () => {
    assert.equal(calculateShiftHours('07:00', '15:00', false, 30), 7.5);
  });

  it('calculates net hours for an overnight night shift crossing midnight', () => {
    assert.equal(calculateShiftHours('23:00', '07:00', true, 30), 7.5);
  });
});


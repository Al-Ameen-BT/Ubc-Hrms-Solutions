'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { sequelize, Organization } = require('../src/models');
const { computePayslip } = require('../src/services/payslip');
const { updateSettings, getSettings } = require('../src/services/payrollSettings');

const BASE = { daPercent: 0, hraPercent: 0, pfEmployeePercent: 12, pfEmployerPercent: 12, medicalAllowanceMonth: 12, bonusMonth: 12 };
const STATUTORY = { ...BASE, pfEmployeeWageCeiling: 25000, pfEmployerWageCeiling: 25000, pfEpsPercent: 8.33, pfEpsWageCeiling: 25000 };
const worker = { currentBasicPay: 35000, daType: 'VARIABLE', gsliOptIn: false };
const pf = (employee, settings, attendance, segments) => {
  const d = computePayslip(employee, settings, 9, {}, attendance, [], segments, 2026).deductions;
  return [d.pfEmployee, d.pfEmployer, d.pfEmployerEps, d.pfEmployerEpf, d.vpf];
};
const segment = (fromDate, toDate, settings, employeeFields = worker) => ({ fromDate, toDate, basicPay: 35000, settings, employeeFields, payableDays: 30 });

before(() => sequelize.sync());
after(() => sequelize.close());

test('without ceilings or an EPS rate PF stays on full wages', () => {
  assert.deepEqual(pf(worker, BASE), [4200, 4200, 0, 4200, 0]);
});

test('each share follows its own ceiling and the employer share splits into EPS and EPF', () => {
  assert.deepEqual(pf(worker, STATUTORY), [3000, 3000, 2083, 917, 0]);
  assert.deepEqual(pf(worker, { ...STATUTORY, pfEmployeeWageCeiling: null }), [4200, 3000, 2083, 917, 0]);
  assert.deepEqual(pf({ ...worker, currentBasicPay: 10000 }, STATUTORY), [1200, 1200, 833, 367, 0]);
  assert.deepEqual(pf(worker, { ...STATUTORY, pfEmployerPercent: 5 }), [3000, 1250, 1250, 0, 0], 'EPS never exceeds the employer share');
});

test('employee switches turn off PF entirely, or only the pension part', () => {
  assert.deepEqual(pf({ ...worker, vpfPercent: 5, pfApplicable: false }, STATUTORY), [0, 0, 0, 0, 0]);
  assert.deepEqual(pf({ ...worker, vpfPercent: 5, epsApplicable: false }, STATUTORY), [3000, 3000, 0, 3000, 1750]);
});

test('the ceiling applies to wages earned after loss of pay', () => {
  assert.deepEqual(pf(worker, STATUTORY, { lopDays: 3 }), [3000, 3000, 2083, 917, 0]);
  assert.deepEqual(pf(worker, STATUTORY, { lopDays: 15 }), [2100, 2100, 1458, 642, 0]);
});

test('dated segments match the plain calculation and pro-rate a mid-month ceiling change', () => {
  for (const lopDays of [0, 3, 15]) {
    assert.deepEqual(pf(worker, STATUTORY, { lopDays }, [segment('2026-09-01', '2026-09-30', STATUTORY)]), pf(worker, STATUTORY, { lopDays }));
  }
  const old = { ...STATUTORY, pfEmployeeWageCeiling: 15000, pfEmployerWageCeiling: 15000, pfEpsWageCeiling: 15000 };
  // 12% of 15,000 x 16/30 + 25,000 x 14/30
  assert.deepEqual(pf(worker, STATUTORY, null, [segment('2026-09-01', '2026-09-16', old), segment('2026-09-17', '2026-09-30', STATUTORY)]), [2360, 2360, 1638, 722, 0]);
  assert.deepEqual(pf(worker, STATUTORY, null, [segment('2026-09-01', '2026-09-15', STATUTORY, { ...worker, pfApplicable: false }), segment('2026-09-16', '2026-09-30', STATUTORY)]), [1500, 1500, 1041, 459, 0]);
});

test('settings save valid PF controls and reject out-of-range values', async () => {
  const org = await Organization.create({ code: 'PFC', name: 'PF controls', bankClass: 'CLASS_I' });
  for (const bad of [{ pfEmployeePercent: 101 }, { pfEmployerPercent: '' }, { pfEpsPercent: 'abc' }, { pfEmployeeWageCeiling: -1 }, { pfEpsWageCeiling: null }]) {
    await assert.rejects(updateSettings(org.id, bad), { status: 400 });
  }
  await updateSettings(org.id, { pfEmployeeWageCeiling: '25000', pfEmployerWageCeiling: '', pfEpsPercent: '8.33' });
  const saved = await getSettings(org.id);
  assert.equal(Number(saved.pfEmployeeWageCeiling), 25000);
  assert.equal(saved.pfEmployerWageCeiling, null);
  assert.equal(Number(saved.pfEpsPercent), 8.33);
});

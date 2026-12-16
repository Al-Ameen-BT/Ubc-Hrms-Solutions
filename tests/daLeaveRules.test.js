'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { sequelize, Organization, PostCadre, Employee, LeaveType, LeaveApplication, OrganizationBranch, OrganizationDepartment, OrganizationPosition, EmployeePromotion, EmployeeServiceHistory, PayRevision, PayScale, PayStage, User } = require('../src/models');
const { computePayslip } = require('../src/services/payslip');
const { payDeductionDays } = require('../src/services/leave');
const { updateSettings } = require('../src/services/payrollSettings');
const { cycleStatus } = require('../src/services/promotionCycle');
const { careerFor } = require('../src/services/careerPath');
const { processRun } = require('../src/services/payrollEngine');

const RULE = { daPercent: 50, hraPercent: 10, pfEmployeePercent: 12, pfEmployerPercent: 12, pfCalculationBase: 'BASIC_PLUS_DA', medicalAllowanceMonth: 12, bonusMonth: 12, daProtectedBasicLimit: 18740 };
const pay = (basic, attendance, settings = RULE, segments) => {
  const slip = computePayslip({ currentBasicPay: basic, daType: 'VARIABLE', gsliOptIn: false }, settings, 9, {}, attendance, [], segments, 2026);
  return [slip.earnings.basic, slip.earnings.da, slip.earnings.hra, slip.deductions.pfEmployee];
};
const segment = (fromDate, toDate, basicPay) => ({ fromDate, toDate, basicPay, settings: RULE, employeeFields: { daType: 'VARIABLE' }, payableDays: 30 });

let org, peon, attender, employee, leaveTypes;
before(async () => {
  await sequelize.sync();
  org = await Organization.create({ code: 'DAR', name: 'DA rules', bankClass: 'CLASS_I' });
  peon = await PostCadre.create({ organizationId: org.id, code: 'C1_PEON', name: 'Peon' });
  attender = await PostCadre.create({ organizationId: org.id, code: 'ATT', name: 'Attender' });
  employee = await Employee.create({ organizationId: org.id, empCode: 'P1', name: 'Worker', postCadreId: peon.id, designation: 'Peon', doj: '2010-06-15', currentBasicPay: 30000, gsliOptIn: false });
  leaveTypes = {};
  for (const [code, paidPercent, isLop] of [['CL', 100, false], ['EL', 0, false], ['HPL', 50, false], ['LOP', 0, true]]) {
    leaveTypes[code] = await LeaveType.create({ organizationId: org.id, code, name: code, annualDays: 20, paidPercent, isLop, includeHolidays: true });
  }
});
after(() => sequelize.close());

test('DA stays constant at or below the limit and follows paid Basic above it', () => {
  assert.deepEqual(pay(18740, { leaveDeductionDays: 3 }), [16866, 9370, 1874, 3148]);
  assert.deepEqual(pay(18741, { leaveDeductionDays: 3 }), [16867, 8433, 1874, 3036]);
  assert.deepEqual(pay(18740, { lopDays: 3 }), [16866, 9370, 1687, 3148]);
  assert.deepEqual(pay(18740, { lopDays: 3 }, { ...RULE, daProtectedBasicLimit: null }), [16866, 8433, 1687, 3036], 'no limit keeps the old rule');
});

test('dated segments give the same result as a plain month', () => {
  for (const basic of [18740, 30000]) {
    const segments = [segment('2026-09-01', '2026-09-15', basic), segment('2026-09-16', '2026-09-30', basic)];
    assert.deepEqual(pay(basic, { leaveDeductionDays: 6 }, RULE, segments), pay(basic, { leaveDeductionDays: 6 }));
  }
});

test('deduction days follow paid %, skip casual, LOP and undecided leave, and stay inside the month', async () => {
  const add = (code, fromDate, toDate, days, status = 'APPROVED') => LeaveApplication.create({ employeeId: employee.id, leaveTypeId: leaveTypes[code].id, fromDate, toDate, days, status });
  await add('CL', '2026-09-01', '2026-09-02', 2);
  await add('LOP', '2026-09-03', '2026-09-03', 1);
  await add('EL', '2026-09-07', '2026-09-08', 2, 'PENDING');
  await add('HPL', '2026-09-09', '2026-09-12', 4);
  await add('EL', '2026-09-29', '2026-10-03', 5);
  assert.equal((await payDeductionDays(org.id, [employee.id], 2026, 9)).get(employee.id), 4); // 4 x 50% + 29-30 Sep
  assert.equal((await payDeductionDays(org.id, [employee.id], 2026, 10)).get(employee.id), 3);
});

test('payroll deducts approved leave only after the bank switches the rule on', async () => {
  const basicOf = async month => {
    const run = await processRun({ organizationId: org.id, year: 2026, month, userId: 1 });
    const line = await require('../src/models').PayrollRunLine.findOne({ where: { payrollRunId: run.id } });
    return JSON.parse(line.payslipJson).earnings.basic;
  };
  assert.equal(await basicOf(9), 30000);
  await assert.rejects(updateSettings(org.id, { leaveDeductsBasic: 'yes' }), { status: 400 });
  await assert.rejects(updateSettings(org.id, { daProtectedBasicLimit: -1 }), { status: 400 });
  await updateSettings(org.id, { leaveDeductsBasic: true });
  assert.equal(await basicOf(9), 26000);
});

test('peon cycle runs on total service: 8, 16, 23 and 28 years', () => {
  const status = extra => cycleStatus({ post: peon, doj: '2010-06-15', promotionsReceived: 0, asOf: '2026-12-16', ...extra });
  assert.deepEqual(status().steps.map(step => [step.years, step.date, step.state]), [[8, '2018-06-15', 'DUE'], [16, '2026-06-15', 'DUE'], [23, '2033-06-15', 'UPCOMING'], [28, '2038-06-15', 'UPCOMING']]);
  assert.equal(status({ promotionsReceived: 1 }).next.years, 16);
  assert.equal(status({ lastPromotionDate: '2018-07-01' }).next.years, 16, 'imported staff without promotion records');
  assert.equal(status({ promotionsReceived: 4 }).next, null);
  assert.equal(status({ post: attender }), null);
  assert.equal(status({ post: { code: 'PEON', name: 'Peon', promotionCycleYears: [] } }), null);
});

test('a post rejects a malformed promotion cycle', async () => {
  for (const bad of [[8, 8], [16, 8], [0], ['8'], '8,16']) await assert.rejects(attender.update({ promotionCycleYears: bad }));
  await attender.reload();
});

test('service book career shows start, promotion with board resolution, and the cycle of the starting post', async () => {
  const branch = await OrganizationBranch.create({ organizationId: org.id, code: 'HO', name: 'Head Office', unitType: 'HEAD_OFFICE' });
  const department = await OrganizationDepartment.create({ organizationId: org.id, branchId: branch.id, code: 'OPS', name: 'Operations' });
  const position = await OrganizationPosition.create({ organizationId: org.id, branchId: branch.id, departmentId: department.id, code: 'ATT1', name: 'Senior Attender', postCadreId: attender.id, capacity: 2, eligibleFromPostCadreId: peon.id, minServiceYears: 5, requiredQualification: 'SSLC' });
  const before1 = await careerFor(employee, '2026-12-16');
  assert.equal(before1.started.name, 'Peon');
  assert.equal(before1.cycle.next.state, 'DUE');
  assert.deepEqual(before1.nextPositions.map(row => [row.name, row.eligible, row.unmetReasons.length]), [['Senior Attender', false, 1]]);

  const revision = await PayRevision.create({ organizationId: org.id, name: 'R', effectiveDate: '2010-01-01' });
  const scale = await PayScale.create({ organizationId: org.id, payRevisionId: revision.id, code: 'S', name: 'Scale S', effectiveFrom: '2010-01-01' });
  const stage = await PayStage.create({ payScaleId: scale.id, stageNo: 0, amount: 30000 });
  const user = await User.create({ organizationId: org.id, name: 'HR', email: 'hr@example.test', passwordHash: 'x', role: 'HR_ADMIN' });
  const promotion = { organizationId: org.id, employeeId: employee.id, targetPositionId: position.id, targetBranchId: branch.id, targetPostCadreId: attender.id, previousPostCadreId: peon.id, previousBasicPay: 20000, newPayScaleId: scale.id, newStageId: stage.id, newBasicPay: 30000, roleChanges: {}, reason: 'Due', preparedBy: user.id, eligibilitySnapshot: { eligible: true, unmetReasons: [] }, serviceYearsAtProposal: 8 };
  await EmployeePromotion.create({ ...promotion, effectiveDate: '2018-06-15', boardResolutionRef: 'BR/12/2018', status: 'ACTIVATED' });
  await EmployeePromotion.create({ ...promotion, effectiveDate: '2027-01-01', boardResolutionRef: 'SECRET', status: 'PENDING' });
  await EmployeeServiceHistory.create({ employeeId: employee.id, eventType: 'PROMOTION', eventDate: '2018-06-15' });
  await employee.update({ postCadreId: attender.id, positionId: position.id, designation: position.name, lastPromotionDate: '2018-06-15' });

  const career = await careerFor(employee, '2026-12-16');
  assert.equal(career.started.name, 'Peon');
  assert.equal(career.current.name, 'Senior Attender');
  assert.deepEqual(career.promotions.map(row => [row.from, row.to, row.boardResolutionRef, row.eligible]), [['Peon', 'Senior Attender', 'BR/12/2018', true]], 'undecided promotions are not disclosed');
  assert.deepEqual([career.cycle.postName, career.cycle.next.years, career.cycle.next.state], ['Peon', 16, 'DUE']);
});

'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../src/models');
const {
  sequelize, Organization, OrganizationBranch, OrganizationDepartment, OrganizationPosition,
  PostCadre, PayRevision, PayScale, PayStage, Employee, User,
  EmployeeOrganizationAssignment, EmployeePayHistory, EmployeeServiceHistory,
  OrganizationRole, OrganizationRolePermission, UserRoleAssignment,
} = models;
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
const promotions = require('../src/services/employeePromotions');

let serial = 0;

before(() => sequelize.sync());
after(() => sequelize.close());

async function setupOrgWithScales() {
  const org = await Organization.create({ code: `PROMO${++serial}`, name: 'Promotion Test Bank' });
  const branch = await OrganizationBranch.create({
    organizationId: org.id, code: 'HO', name: 'Head Office', unitType: 'HEAD_OFFICE', isHeadOffice: true,
  });
  const dept = await OrganizationDepartment.create({
    organizationId: org.id, branchId: branch.id, code: 'OPS', name: 'Operations',
  });
  const rev = await PayRevision.create({
    organizationId: org.id, name: '2024 Revision', effectiveDate: '2024-01-01', status: 'ACTIVE',
  });

  // Old scale: 20000 - 21000 - 22000 - 23000
  const oldScale = await PayScale.create({
    organizationId: org.id, payRevisionId: rev.id, code: `CLK_SC_${serial}`, name: 'Clerk Scale',
    effectiveFrom: '2024-01-01', status: 'ACTIVE',
  });
  const oldStages = [];
  for (const [idx, amt] of [20000, 21000, 22000, 23000].entries()) {
    oldStages.push(await PayStage.create({ payScaleId: oldScale.id, stageNo: idx + 1, amount: amt }));
  }

  // New scale (exact match case): 21500 - 22000 - 23500 - 25000
  const newScaleExact = await PayScale.create({
    organizationId: org.id, payRevisionId: rev.id, code: `MGR_SC_${serial}`, name: 'Manager Scale',
    effectiveFrom: '2024-01-01', status: 'ACTIVE',
  });
  const newStagesExact = [];
  for (const [idx, amt] of [21500, 22000, 23500, 25000].entries()) {
    newStagesExact.push(await PayStage.create({ payScaleId: newScaleExact.id, stageNo: idx + 1, amount: amt }));
  }

  // New scale (strictly larger case): 21500 - 22500 - 24000
  const newScaleLarger = await PayScale.create({
    organizationId: org.id, payRevisionId: rev.id, code: `SR_SC_${serial}`, name: 'Senior Manager Scale',
    effectiveFrom: '2024-01-01', status: 'ACTIVE',
  });
  const newStagesLarger = [];
  for (const [idx, amt] of [21500, 22500, 24000].entries()) {
    newStagesLarger.push(await PayStage.create({ payScaleId: newScaleLarger.id, stageNo: idx + 1, amount: amt }));
  }

  const clerkCadre = await PostCadre.create({
    organizationId: org.id, code: `CLERK_${serial}`, name: 'Clerk', cadreLevel: 1, defaultPayScaleId: oldScale.id,
  });
  const officerCadre = await PostCadre.create({
    organizationId: org.id, code: `OFFICER_${serial}`, name: 'Officer', cadreLevel: 2, defaultPayScaleId: oldScale.id,
  });
  const managerCadre = await PostCadre.create({
    organizationId: org.id, code: `MGR_${serial}`, name: 'Branch Manager', cadreLevel: 3, defaultPayScaleId: newScaleExact.id,
  });

  const clerkPos = await OrganizationPosition.create({
    organizationId: org.id, branchId: branch.id, departmentId: dept.id,
    code: `POS_CLK_${serial}`, name: 'Junior Clerk', postCadreId: clerkCadre.id, capacity: 5,
  });
  const newManagerPos = await OrganizationPosition.create({
    organizationId: org.id, branchId: branch.id, departmentId: dept.id,
    code: `POS_MGR_${serial}`, name: 'Operations Manager', postCadreId: managerCadre.id, capacity: 1,
    minServiceYears: 5, requiredQualification: 'Graduate', eligibleFromPostCadreId: clerkCadre.id,
    targetPayScaleId: newScaleExact.id,
  });

  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });

  const hrEmp = await Employee.create({
    organizationId: org.id, empCode: `HREMP${++serial}`, name: 'HR Admin Emp',
    doj: '2018-01-01', postCadreId: clerkCadre.id, branchId: branch.id, departmentId: dept.id, positionId: clerkPos.id,
    employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });
  const boardEmp = await Employee.create({
    organizationId: org.id, empCode: `BEMP${++serial}`, name: 'Board Approver Emp',
    doj: '2010-01-01', postCadreId: managerCadre.id, branchId: branch.id, departmentId: dept.id, positionId: clerkPos.id,
    employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });

  const hrUser = await User.create({
    organizationId: org.id, email: `hr${++serial}@test.invalid`, name: 'HR Admin',
    role: 'HR_ADMIN', employeeId: hrEmp.id, passwordHash: 'unused', status: 'ACTIVE',
  });
  const boardUser = await User.create({
    organizationId: org.id, email: `board${++serial}@test.invalid`, name: 'Board Approver',
    role: 'APPROVING_AUTHORITY', employeeId: boardEmp.id, passwordHash: 'unused', status: 'ACTIVE',
  });

  const hrRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_ADMIN' } });
  const boardRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'APPROVING_AUTHORITY' } });
  const mgrRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'BRANCH_MANAGER' } });
  const empRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'EMPLOYEE' } });

  await UserRoleAssignment.create({
    organizationId: org.id, userId: hrUser.id, roleId: hrRole.id, scopeType: 'ORGANISATION', effectiveFrom: '2020-01-01',
  });
  await UserRoleAssignment.create({
    organizationId: org.id, userId: boardUser.id, roleId: boardRole.id, scopeType: 'ORGANISATION', effectiveFrom: '2020-01-01',
  });

  return {
    org, branch, dept, oldScale, oldStages, newScaleExact, newStagesExact, newScaleLarger, newStagesLarger,
    clerkCadre, officerCadre, managerCadre, clerkPos, newManagerPos, hrUser, boardUser, mgrRole, empRole,
  };
}

test('evaluates seniority & position requirements and selects >= old scale next basic pay', async () => {
  const env = await setupOrgWithScales();

  // Senior eligible clerk (joined 2015, Graduate, at stage 2 = 21000 -> next old stage = 22000)
  const seniorClerk = await Employee.create({
    organizationId: env.org.id, empCode: `E${++serial}`, name: 'Senior Eligible Clerk',
    doj: '2015-01-01', doa: '2015-01-01', postCadreId: env.clerkCadre.id,
    branchId: env.branch.id, departmentId: env.dept.id, positionId: env.clerkPos.id,
    currentPayScaleId: env.oldScale.id, currentStageId: env.oldStages[1].id, currentBasicPay: 21000,
    educationalQualification: 'B.Com Graduate', employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });

  // Junior clerk (joined 2024, fails minServiceYears=5)
  const juniorClerk = await Employee.create({
    organizationId: env.org.id, empCode: `E${++serial}`, name: 'Junior Clerk',
    doj: '2024-06-01', doa: '2024-06-01', postCadreId: env.clerkCadre.id,
    branchId: env.branch.id, departmentId: env.dept.id, positionId: env.clerkPos.id,
    currentPayScaleId: env.oldScale.id, currentStageId: env.oldStages[0].id, currentBasicPay: 20000,
    educationalQualification: 'B.Com Graduate', employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });

  // Senior without qualification & wrong feeder post
  const unqualifiedOfficer = await Employee.create({
    organizationId: env.org.id, empCode: `E${++serial}`, name: 'Unqualified Officer',
    doj: '2012-01-01', doa: '2012-01-01', postCadreId: env.officerCadre.id,
    branchId: env.branch.id, departmentId: env.dept.id, positionId: env.clerkPos.id,
    currentPayScaleId: env.oldScale.id, currentStageId: env.oldStages[1].id, currentBasicPay: 21000,
    educationalQualification: 'Plus Two', employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });

  const result = await promotions.getEligibleEmployees({
    organizationId: env.org.id,
    positionId: env.newManagerPos.id,
    effectiveDate: '2026-12-01',
  });

  assert.equal(result.position.vacancies, 1);
  assert.equal(result.candidates.length, 5);

  // Eligible candidate sorted first
  assert.equal(result.candidates[0].employeeId, seniorClerk.id);
  assert.equal(result.candidates[0].eligible, true);
  assert.equal(result.candidates[0].seniorityRank, 3); // behind 2010 boardEmp and 2012 officer in raw DOJ
  assert.equal(result.candidates[0].payPreview.previousBasicPay, 21000);
  assert.equal(result.candidates[0].payPreview.notionalBasicPay, 22000); // old scale next basic pay
  assert.equal(result.candidates[0].payPreview.newBasicPay, 22000); // >= 22000 in newScaleExact

  // Unqualified officer is ineligible with both reasons
  const offCand = result.candidates.find(c => c.employeeId === unqualifiedOfficer.id);
  assert.equal(offCand.eligible, false);
  assert.ok(offCand.unmetReasons.some(r => r.includes('qualification')));
  assert.ok(offCand.unmetReasons.some(r => r.includes('feeder post')));

  // Junior clerk fails service years
  const junCand = result.candidates.find(c => c.employeeId === juniorClerk.id);
  assert.equal(junCand.eligible, false);
  assert.ok(junCand.unmetReasons.some(r => r.includes('years of service')));

  // When new scale has no exact match (21500, 22500, 24000), selects 22500 (> 22000)
  const previewLarger = await promotions.previewPromotionFixation({
    organizationId: env.org.id,
    employeeId: seniorClerk.id,
    targetPositionId: env.newManagerPos.id,
    newPayScaleId: env.newScaleLarger.id,
    effectiveDate: '2026-12-01',
  });
  assert.equal(previewLarger.notionalBasicPay, 22000);
  assert.equal(previewLarger.newBasicPay, 22500);
});

test('propose -> board approval -> activation updates position, scale, service book, pay history & RBAC role', async () => {
  const env = await setupOrgWithScales();

  const emp = await Employee.create({
    organizationId: env.org.id, empCode: `E${++serial}`, name: 'Promotee Clerk',
    doj: '2016-01-01', doa: '2016-01-01', postCadreId: env.clerkCadre.id,
    branchId: env.branch.id, departmentId: env.dept.id, positionId: env.clerkPos.id,
    currentPayScaleId: env.oldScale.id, currentStageId: env.oldStages[1].id, currentBasicPay: 21000,
    educationalQualification: 'MBA Graduate', employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });
  await EmployeeOrganizationAssignment.create({
    organizationId: env.org.id, employeeId: emp.id,
    branchId: env.branch.id, departmentId: env.dept.id, positionId: env.clerkPos.id,
    effectiveFrom: '2016-01-01', status: 'ACTIVE',
  });
  const empUser = await User.create({
    organizationId: env.org.id, email: `emp${++serial}@test.invalid`, name: emp.name,
    role: 'EMPLOYEE', employeeId: emp.id, passwordHash: 'unused', status: 'ACTIVE',
  });
  await UserRoleAssignment.create({
    organizationId: env.org.id, userId: empUser.id, roleId: env.empRole.id, scopeType: 'OWN', effectiveFrom: '2016-01-01',
  });

  // Note: hrUser needs roles.manage to attach roleChanges; grant roles.manage to HR_ADMIN role for this test
  await OrganizationRolePermission.create({
    organizationId: env.org.id, roleId: (await OrganizationRole.findOne({ where: { organizationId: env.org.id, code: 'HR_ADMIN' } })).id,
    permissionCode: 'roles.manage',
  });

  const proposed = await promotions.proposePromotion({
    organizationId: env.org.id,
    employeeId: emp.id,
    targetPositionId: env.newManagerPos.id,
    effectiveDate: '2026-12-01',
    reason: 'Senior-most eligible clerk for newly created Operations Manager post',
    roleChanges: {
      closeAssignmentIds: [],
      retainAssignmentIds: [],
      start: [{ roleId: env.mgrRole.id, scopeType: 'SELECTED_BRANCHES', branchIds: [env.branch.id], departmentIds: [] }],
    },
  }, env.hrUser);

  assert.equal(proposed.status, 'PENDING');
  assert.equal(Number(proposed.notionalBasicPay), 22000);
  assert.equal(Number(proposed.newBasicPay), 22000);

  // Maker-checker: preparer cannot approve own proposal
  await assert.rejects(
    () => promotions.approvePromotion(proposed.id, env.hrUser),
    err => err.status === 403,
  );

  // Board approves with resolution ref
  const approved = await promotions.approvePromotion(proposed.id, {
    ...env.boardUser.toJSON(),
    boardResolutionRef: 'BR/2026/101',
    decisionReason: 'Approved by Board of Directors',
  });

  assert.equal(approved.status, 'ACTIVATED');
  assert.equal(approved.boardResolutionRef, 'BR/2026/101');

  await emp.reload();
  assert.equal(emp.positionId, env.newManagerPos.id);
  assert.equal(emp.postCadreId, env.managerCadre.id);
  assert.equal(emp.currentPayScaleId, env.newScaleExact.id);
  assert.equal(emp.currentStageId, env.newStagesExact[1].id);
  assert.equal(Number(emp.currentBasicPay), 22000);
  assert.equal(emp.lastPromotionDate, '2026-12-01');
  assert.equal(emp.stagnationStagesGranted, 0);

  const payHist = await EmployeePayHistory.findOne({ where: { employeeId: emp.id, eventType: 'PROMOTION' } });
  assert.ok(payHist);
  assert.equal(Number(payHist.previousBasicPay), 21000);
  assert.equal(Number(payHist.newBasicPay), 22000);
  assert.equal(payHist.orderRef, 'BR/2026/101');

  const svcHist = await EmployeeServiceHistory.findOne({ where: { employeeId: emp.id, eventType: 'PROMOTION' } });
  assert.ok(svcHist);
  assert.equal(svcHist.payHistoryId, payHist.id);

  const newRoleAssn = await UserRoleAssignment.findOne({
    where: { organizationId: env.org.id, userId: empUser.id, roleId: env.mgrRole.id, status: 'ACTIVE' },
  });
  assert.ok(newRoleAssn);
});

test('board rejection leaves employee position and pay unchanged', async () => {
  const env = await setupOrgWithScales();

  const emp = await Employee.create({
    organizationId: env.org.id, empCode: `E${++serial}`, name: 'Rejected Candidate',
    doj: '2016-01-01', doa: '2016-01-01', postCadreId: env.clerkCadre.id,
    branchId: env.branch.id, departmentId: env.dept.id, positionId: env.clerkPos.id,
    currentPayScaleId: env.oldScale.id, currentStageId: env.oldStages[0].id, currentBasicPay: 20000,
    educationalQualification: 'Graduate', employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });

  const proposed = await promotions.proposePromotion({
    organizationId: env.org.id,
    employeeId: emp.id,
    targetPositionId: env.newManagerPos.id,
    effectiveDate: '2026-12-01',
    reason: 'Proposed for manager post',
  }, env.hrUser);

  const rejected = await promotions.rejectPromotion(proposed.id, {
    ...env.boardUser.toJSON(),
    boardResolutionRef: 'BR/2026/102',
    decisionReason: 'Deferred to next board sitting',
  });

  assert.equal(rejected.status, 'REJECTED');
  await emp.reload();
  assert.equal(emp.positionId, env.clerkPos.id);
  assert.equal(Number(emp.currentBasicPay), 20000);
});

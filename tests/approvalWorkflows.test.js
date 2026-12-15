'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'approval-workflows-test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  sequelize,
  Organization,
  OrganizationBranch,
  PostCadre,
  Employee,
  EmployeeOrganizationAssignment,
  OrganizationResponsibilityAssignment,
  LeaveType,
  EmployeeLeaveBalance,
  User,
  OrganizationRole,
  OrganizationRolePermission,
  UserRoleAssignment,
} = require('../src/models');
const { signToken } = require('../src/services/authService');
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
const { todayIST } = require('../src/services/orgAccess');
const routes = require('../src/routes');

let server;
let base;
let seq = 0;

async function call(user, path, method = 'GET', body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${signToken(user)}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    return { status: res.status, body: text };
  }
}

before(async () => {
  await sequelize.sync();
  const app = express();
  app.use(express.json());
  app.use('/api/v1', routes);
  server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await sequelize.close();
});

async function setupOrg() {
  const n = ++seq;
  const org = await Organization.create({ code: `AW_${n}`, name: `Workflow Bank ${n}`, accessControlMode: 'LEGACY' });
  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });
  const branch = await OrganizationBranch.create({ organizationId: org.id, code: `B${n}`, name: 'Main Branch', status: 'ACTIVE' });
  const post = await PostCadre.create({ organizationId: org.id, code: `P${n}`, name: 'Staff' });
  const adminEmp = await Employee.create({ organizationId: org.id, empCode: `A${n}`, name: 'Admin Emp', doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
  const admin = await User.create({ organizationId: org.id, employeeId: adminEmp.id, name: 'Org Admin', email: `admin${n}@aw.invalid`, role: 'ORG_ADMIN', passwordHash: 'x' });
  const adminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'ORGANISATION_ADMIN' } });
  await UserRoleAssignment.create({ organizationId: org.id, userId: admin.id, roleId: adminRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });
  return { n, org, branch, post, admin };
}

test('Only enforced settings are configurable: unenforced chains, amounts and processes are rejected', async () => {
  const { admin } = await setupOrg();

  const initial = await call(admin, '/org/approval-workflows');
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.body.data.workflows.map(w => w.processType), ['LEAVE', 'TRANSFER']);
  assert.equal(initial.body.data.workflows[0].steps, undefined);

  // Saving a chain for a process no engine reads must fail loudly, not be silently ignored.
  assert.equal((await call(admin, '/org/approval-workflows/EXPENSE_CLAIM', 'PUT', { name: 'Expense chain' })).status, 400);
  assert.equal((await call(admin, '/org/approval-workflows/PAYROLL_RUN', 'DELETE')).status, 400);
  const withSteps = await call(admin, '/org/approval-workflows/LEAVE', 'PUT', {
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    steps: [{ label: 'Branch Manager', approverType: 'RESPONSIBILITY', approverValue: 'BRANCH_MANAGER' }],
  });
  assert.equal(withSteps.status, 400);
  assert.match(withSteps.body.message, /not enforced/);
  assert.equal((await call(admin, '/org/approval-workflows/TRANSFER', 'PUT', { minAmount: 5000 })).status, 400);
  assert.equal((await call(admin, '/org/approval-workflows/LEAVE', 'PUT', { transferStrictSeparation: true })).status, 400);
  assert.equal((await call(admin, '/org/approval-workflows/TRANSFER', 'PUT', { transferStrictSeparation: 'yes' })).status, 400);
  assert.equal((await call(admin, '/org/approval-workflows/simulate', 'POST', { processType: 'LEAVE' })).status, 404);

  const saved = await call(admin, '/org/approval-workflows/LEAVE', 'PUT', { leaveRoutingMode: 'ESCALATE_ON_VACANCY' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.isCustom, true);
  assert.equal(saved.body.data.leaveRoutingMode, 'ESCALATE_ON_VACANCY');

  const reset = await call(admin, '/org/approval-workflows/LEAVE', 'DELETE');
  assert.equal(reset.status, 200);
  assert.equal((await call(admin, '/org/approval-workflows')).body.data.workflows[0].leaveRoutingMode, 'STRICT_SINGLE_HOLDER');
});

test('Strict single-holder leave routing audit and escalation/multi-holder modes work end-to-end', async () => {
  const { n, org, branch: readyBranch, post, admin } = await setupOrg();
  const vacantBranch = await OrganizationBranch.create({ organizationId: org.id, code: `BV${n}`, name: 'Vacant Branch', status: 'ACTIVE' });
  const multiBranch = await OrganizationBranch.create({ organizationId: org.id, code: `BM${n}`, name: 'Multi Branch', status: 'ACTIVE' });

  const bmRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'BRANCH_MANAGER' } });
  const aaRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'APPROVING_AUTHORITY' } });

  // Give Approving Authority leave.approve via custom HR role or HR_ADMIN for senior manager
  const hrAdminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_ADMIN' } });

  const makeStaff = async (code, b) => {
    const emp = await Employee.create({ organizationId: org.id, empCode: code, name: code, doj: '2021-01-01', postCadreId: post.id, branchId: b.id });
    await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: emp.id, branchId: b.id, effectiveFrom: '2021-01-01', status: 'ACTIVE' });
    const user = await User.create({ organizationId: org.id, employeeId: emp.id, name: code, email: `${code.toLowerCase()}@aw.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
    return { emp, user };
  };

  const bm1 = await makeStaff(`BM1_${n}`, readyBranch);
  await UserRoleAssignment.create({ organizationId: org.id, userId: bm1.user.id, roleId: bmRole.id, scopeType: 'SELECTED_BRANCHES', effectiveFrom: todayIST(), status: 'ACTIVE' });
  await require('../src/models').UserRoleBranch.create({ organizationId: org.id, userRoleAssignmentId: (await UserRoleAssignment.findOne({ where: { userId: bm1.user.id } })).id, branchId: readyBranch.id });
  await OrganizationResponsibilityAssignment.create({ organizationId: org.id, employeeId: bm1.emp.id, userId: bm1.user.id, responsibility: 'BRANCH_MANAGER', scopeType: 'BRANCH', branchId: readyBranch.id, effectiveFrom: todayIST(), status: 'ACTIVE' });

  const bm2 = await makeStaff(`BM2_${n}`, multiBranch);
  const bm3 = await makeStaff(`BM3_${n}`, multiBranch);
  for (const m of [bm2, bm3]) {
    const asgn = await UserRoleAssignment.create({ organizationId: org.id, userId: m.user.id, roleId: bmRole.id, scopeType: 'SELECTED_BRANCHES', effectiveFrom: todayIST(), status: 'ACTIVE' });
    await require('../src/models').UserRoleBranch.create({ organizationId: org.id, userRoleAssignmentId: asgn.id, branchId: multiBranch.id });
    await OrganizationResponsibilityAssignment.create({ organizationId: org.id, employeeId: m.emp.id, userId: m.user.id, responsibility: 'BRANCH_MANAGER', scopeType: 'BRANCH', branchId: multiBranch.id, effectiveFrom: todayIST(), status: 'ACTIVE' });
  }

  // Org-wide Senior Manager
  const sm = await makeStaff(`SM_${n}`, readyBranch);
  await UserRoleAssignment.create({ organizationId: org.id, userId: sm.user.id, roleId: hrAdminRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });
  await OrganizationResponsibilityAssignment.create({ organizationId: org.id, employeeId: sm.emp.id, userId: sm.user.id, responsibility: 'SENIOR_MANAGER', scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  const audit1 = await call(admin, '/org/approval-workflows/leave-routing-audit');
  assert.equal(audit1.status, 200);
  assert.equal(audit1.body.data.leaveRoutingMode, 'STRICT_SINGLE_HOLDER');
  assert.equal(audit1.body.data.branches.find(b => b.branchId === readyBranch.id).status, 'READY');
  assert.equal(audit1.body.data.branches.find(b => b.branchId === vacantBranch.id).status, 'VACANT');
  assert.equal(audit1.body.data.branches.find(b => b.branchId === multiBranch.id).status, 'AMBIGUOUS');

  // Leave type + applicants in vacantBranch & multiBranch
  const lt = await LeaveType.create({ organizationId: org.id, code: 'CL', name: 'Casual Leave', accrualMethod: 'NONE', requiresApproval: true });
  const appVacant = await makeStaff(`AV_${n}`, vacantBranch);
  const appMulti = await makeStaff(`AM_${n}`, multiBranch);

  // Strict mode rejects both vacant and multi-holder branches (409)
  assert.equal((await call(appVacant.user, '/me/leave/applications', 'POST', { leaveTypeId: lt.id, fromDate: '2026-12-21', toDate: '2026-12-21', reason: 'Test' })).status, 409);
  assert.equal((await call(appMulti.user, '/me/leave/applications', 'POST', { leaveTypeId: lt.id, fromDate: '2026-12-21', toDate: '2026-12-21', reason: 'Test' })).status, 409);

  // Escalate on vacancy succeeds for vacantBranch -> Senior Manager
  await call(admin, '/org/approval-workflows/LEAVE', 'PUT', { leaveRoutingMode: 'ESCALATE_ON_VACANCY' });
  const escRes = await call(appVacant.user, '/me/leave/applications', 'POST', { leaveTypeId: lt.id, fromDate: '2026-12-21', toDate: '2026-12-21', reason: 'Test' });
  assert.equal(escRes.status, 201);
  assert.equal(escRes.body.data.selectedApproverUserId, sm.user.id);

  // First eligible holder succeeds for multiBranch -> bm2
  await call(admin, '/org/approval-workflows/LEAVE', 'PUT', { leaveRoutingMode: 'FIRST_ELIGIBLE_HOLDER' });
  const multiRes = await call(appMulti.user, '/me/leave/applications', 'POST', { leaveTypeId: lt.id, fromDate: '2026-12-22', toDate: '2026-12-22', reason: 'Test' });
  assert.equal(multiRes.status, 201);
  assert.equal(multiRes.body.data.selectedApproverUserId, bm2.user.id);
});

test('Transfer permission coupling separates transfers.propose and transfers.approve when strict separation is enabled', async () => {
  const { n, org, branch, post, admin } = await setupOrg();
  const destBranch = await OrganizationBranch.create({ organizationId: org.id, code: `BD${n}`, name: 'Dest Branch', status: 'ACTIVE' });
  const targetEmp = await Employee.create({ organizationId: org.id, empCode: `T${n}`, name: 'Target', doj: '2021-01-01', postCadreId: post.id, branchId: branch.id });
  await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: targetEmp.id, branchId: branch.id, effectiveFrom: '2021-01-01', status: 'ACTIVE' });

  // Custom legacy-only manager (has transfers.manage only, not propose/approve)
  const legacyRole = await OrganizationRole.create({ organizationId: org.id, code: `LEG_TR_${n}`, name: 'Legacy Transfer', templateCode: 'ORGANISATION_ADMIN', isProtected: false, status: 'ACTIVE' });
  await OrganizationRolePermission.bulkCreate([
    { organizationId: org.id, roleId: legacyRole.id, permissionCode: 'transfers.view' },
    { organizationId: org.id, roleId: legacyRole.id, permissionCode: 'transfers.manage' },
  ]);
  const legEmp = await Employee.create({ organizationId: org.id, empCode: `LE${n}`, name: 'Leg', doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
  const legUser = await User.create({ organizationId: org.id, employeeId: legEmp.id, name: 'Leg', email: `leg${n}@aw.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
  await UserRoleAssignment.create({ organizationId: org.id, userId: legUser.id, roleId: legacyRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  // HR_ADMIN (has transfers.propose) & APPROVING_AUTHORITY (has transfers.approve)
  const hrEmp = await Employee.create({ organizationId: org.id, empCode: `HRE${n}`, name: 'HR', doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
  const hrUser = await User.create({ organizationId: org.id, employeeId: hrEmp.id, name: 'HR', email: `hr${n}@aw.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
  const hrRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_ADMIN' } });
  await UserRoleAssignment.create({ organizationId: org.id, userId: hrUser.id, roleId: hrRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  const aaEmp = await Employee.create({ organizationId: org.id, empCode: `AAE${n}`, name: 'AA', doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
  const aaUser = await User.create({ organizationId: org.id, employeeId: aaEmp.id, name: 'AA', email: `aa${n}@aw.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
  const aaRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'APPROVING_AUTHORITY' } });
  await UserRoleAssignment.create({ organizationId: org.id, userId: aaUser.id, roleId: aaRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  // Enable strict separation
  const strictRes = await call(admin, '/org/approval-workflows/TRANSFER', 'PUT', { transferStrictSeparation: true });
  assert.equal(strictRes.status, 200);
  assert.equal(strictRes.body.data.transferStrictSeparation, true);

  // Legacy transfers.manage-only user is blocked from proposing
  const legPropose = await call(legUser, '/org/transfers', 'POST', {
    employeeId: targetEmp.id,
    branchId: destBranch.id,
    effectiveDate: '2026-12-28',
    reason: 'Branch rotation',
  });
  assert.equal(legPropose.status, 403);

  // HR_ADMIN (transfers.propose) can propose
  const hrPropose = await call(hrUser, '/org/transfers', 'POST', {
    employeeId: targetEmp.id,
    branchId: destBranch.id,
    effectiveDate: '2026-12-28',
    reason: 'Branch rotation',
  });
  assert.equal(hrPropose.status, 201);
  const transferId = hrPropose.body.data.id;

  // Legacy transfers.manage-only user is blocked from approving
  assert.equal((await call(legUser, `/org/transfers/${transferId}/approve`, 'POST', {})).status, 403);

  // APPROVING_AUTHORITY (transfers.approve) can approve
  const aaApprove = await call(aaUser, `/org/transfers/${transferId}/approve`, 'POST', {});
  assert.equal(aaApprove.status, 200);
  assert.equal(aaApprove.body.data.status, 'APPROVED');
});

test('Enabling strict separation after approval does not block activation of an already approved transfer', async () => {
  const { n, org, branch, post, admin } = await setupOrg();
  const destBranch = await OrganizationBranch.create({ organizationId: org.id, code: `BX${n}`, name: 'Dest Branch', status: 'ACTIVE' });
  const targetEmp = await Employee.create({ organizationId: org.id, empCode: `TX${n}`, name: 'Target', doj: '2021-01-01', postCadreId: post.id, branchId: branch.id });
  await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: targetEmp.id, branchId: branch.id, effectiveFrom: '2021-01-01', status: 'ACTIVE' });

  const staff = async (code, roleId) => {
    const emp = await Employee.create({ organizationId: org.id, empCode: `${code}${n}`, name: code, doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
    const user = await User.create({ organizationId: org.id, employeeId: emp.id, name: code, email: `${code.toLowerCase()}${n}@aw.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
    await UserRoleAssignment.create({ organizationId: org.id, userId: user.id, roleId, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });
    return user;
  };
  const legacyRole = await OrganizationRole.create({ organizationId: org.id, code: `LEG_ACT_${n}`, name: 'Legacy Transfer', templateCode: 'ORGANISATION_ADMIN', isProtected: false, status: 'ACTIVE' });
  await OrganizationRolePermission.bulkCreate(['transfers.view', 'transfers.manage'].map(permissionCode => ({ organizationId: org.id, roleId: legacyRole.id, permissionCode })));
  const legUser = await staff('LGA', legacyRole.id);
  const hrUser = await staff('HRA', (await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_ADMIN' } })).id);

  // Compatible mode: HR proposes, the transfers.manage-only user approves.
  const proposed = await call(hrUser, '/org/transfers', 'POST', { employeeId: targetEmp.id, branchId: destBranch.id, effectiveDate: '2026-12-28', reason: 'Rotation' });
  assert.equal(proposed.status, 201);
  assert.equal((await call(legUser, `/org/transfers/${proposed.body.data.id}/approve`, 'POST', {})).status, 200);

  // Strict separation is switched on before the effective date.
  assert.equal((await call(admin, '/org/approval-workflows/TRANSFER', 'PUT', { transferStrictSeparation: true })).status, 200);

  const { activateApprovedTransfers } = require('../src/services/employeeTransfers');
  const activated = await activateApprovedTransfers('2026-12-28');
  assert.ok(activated.some(t => String(t.id) === String(proposed.body.data.id)));
});

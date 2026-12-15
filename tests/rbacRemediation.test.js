'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'rbac-remediation-test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  sequelize,
  Organization,
  OrganizationBranch,
  OrganizationDepartment,
  PostCadre,
  Employee,
  EmployeeOrganizationAssignment,
  User,
  OrganizationRole,
  OrganizationRolePermission,
  UserRoleAssignment,
  UserRoleBranch,
  PayrollRun,
} = require('../src/models');
const { signToken } = require('../src/services/authService');
const { effectiveAccess, can, scopedWhere } = require('../src/services/accessControl');
const { hasPlatformCapability } = require('../src/services/examManagement');
const { todayIST } = require('../src/services/orgAccess');
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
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

test('RBAC-1 & RBAC-2: LEGACY payroll mark-paid denies APPROVING_AUTHORITY and allows ACCOUNTS_OFFICER', async () => {
  const n = ++seq;
  const org = await Organization.create({ code: `PAY_${n}`, name: `Pay Bank ${n}`, accessControlMode: 'LEGACY' });
  const approver = await User.create({ organizationId: org.id, name: 'Approver', email: `app${n}@test.invalid`, role: 'APPROVING_AUTHORITY', passwordHash: 'x' });
  const accounts = await User.create({ organizationId: org.id, name: 'Accounts', email: `acc${n}@test.invalid`, role: 'ACCOUNTS_OFFICER', passwordHash: 'x' });
  const run = await PayrollRun.create({ organizationId: org.id, year: 2026, month: 5, status: 'APPROVED', processedByUserId: 999, approvedByUserId: approver.id });

  const denied = await call(approver, `/organizations/${org.id}/payroll-runs/${run.id}/mark-paid`, 'POST', {});
  assert.equal(denied.status, 403);

  const allowed = await call(accounts, `/organizations/${org.id}/payroll-runs/${run.id}/mark-paid`, 'POST', {});
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.data.status, 'PAID');
});

test('RBAC-3 & RBAC-5: writeRole rejects out-of-template permissions and preserves isProtected', async () => {
  const n = ++seq;
  const org = await Organization.create({ code: `ROLE_${n}`, name: `Role Bank ${n}`, accessControlMode: 'LEGACY' });
  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });
  const admin = await User.create({ organizationId: org.id, name: 'Admin', email: `adm${n}@test.invalid`, role: 'ORG_ADMIN', passwordHash: 'x' });
  const adminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'ORGANISATION_ADMIN' } });
  const hrRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_OFFICER' } });
  await UserRoleAssignment.create({ organizationId: org.id, userId: admin.id, roleId: adminRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  const badCreate = await call(admin, '/org/roles', 'POST', {
    sourceRoleId: hrRole.id,
    code: 'BAD_HR',
    name: 'Bad HR',
    permissionCodes: ['people.view', 'payments.pay'],
  });
  assert.equal(badCreate.status, 400);

  const goodUpdate = await call(admin, `/org/roles/${hrRole.id}`, 'PUT', {
    name: 'HR Officer Scoped',
    permissionCodes: ['people.view', 'hr.view'],
  });
  assert.equal(goodUpdate.status, 200);
  assert.equal(goodUpdate.body.data.isProtected, true);
});

test('RBAC-4: master-information honors permission grants when users.role is EMPLOYEE', async () => {
  const n = ++seq;
  const org = await Organization.create({ code: `MI_${n}`, name: `MI Bank ${n}`, accessControlMode: 'PERMISSIONS' });
  const branch = await OrganizationBranch.create({ organizationId: org.id, code: `B${n}`, name: 'Main Branch', status: 'ACTIVE' });
  const post = await PostCadre.create({ organizationId: org.id, code: `P${n}`, name: 'Staff' });
  const managerEmp = await Employee.create({ organizationId: org.id, empCode: `M${n}`, name: 'Manager', doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
  const staffEmp = await Employee.create({ organizationId: org.id, empCode: `S${n}`, name: 'Staff', doj: '2021-01-01', postCadreId: post.id, branchId: branch.id });
  await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: staffEmp.id, branchId: branch.id, effectiveFrom: '2021-01-01', status: 'ACTIVE' });

  const managerUser = await User.create({ organizationId: org.id, employeeId: managerEmp.id, name: 'Branch Mgr', email: `bm${n}@test.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
  const role = await OrganizationRole.create({ organizationId: org.id, code: `BM_${n}`, name: 'Branch HR', templateCode: 'HR_OFFICER', isProtected: false, status: 'ACTIVE' });
  await OrganizationRolePermission.create({ organizationId: org.id, roleId: role.id, permissionCode: 'hr.view' });
  const assignment = await UserRoleAssignment.create({ organizationId: org.id, userId: managerUser.id, roleId: role.id, scopeType: 'SELECTED_BRANCHES', effectiveFrom: todayIST(), status: 'ACTIVE' });
  await UserRoleBranch.create({ organizationId: org.id, userRoleAssignmentId: assignment.id, branchId: branch.id });

  const res = await call(managerUser, `/employees/${staffEmp.id}/master-information`);
  assert.equal(res.status, 200);
});

test('RBAC-6: can() enforces NO_SELF_ESCALATION and ORG_ADMIN_ONLY guardrails', async () => {
  const n = ++seq;
  const org = await Organization.create({ code: `GR_${n}`, name: `Guard Bank ${n}`, accessControlMode: 'LEGACY' });
  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });
  const admin = await User.create({ organizationId: org.id, name: 'Admin', email: `gr${n}@test.invalid`, role: 'ORG_ADMIN', passwordHash: 'x' });
  const other = await User.create({ organizationId: org.id, name: 'Other', email: `gro${n}@test.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
  const adminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'ORGANISATION_ADMIN' } });
  await UserRoleAssignment.create({ organizationId: org.id, userId: admin.id, roleId: adminRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  const access = await effectiveAccess(admin.id, todayIST());
  assert.equal(can(access, 'users.manage', { resourceType: 'User', organizationId: org.id, id: admin.id }), false);
  assert.equal(can(access, 'users.manage', { resourceType: 'User', organizationId: org.id, id: other.id }), true);
  assert.equal(can(access, 'roles.manage', { resourceType: 'UserRoleAssignment', organizationId: org.id, userId: admin.id }), false);
  assert.equal(can(access, 'roles.manage', { resourceType: 'UserRoleAssignment', organizationId: org.id, userId: other.id }), true);
});

test('RBAC-8: hasPlatformCapability restricts SUPER_ADMIN when platformCapabilities is an explicit array', () => {
  assert.equal(hasPlatformCapability({ role: 'SUPER_ADMIN', platformCapabilities: null }, 'exam.review'), true);
  assert.equal(hasPlatformCapability({ role: 'SUPER_ADMIN', platformCapabilities: [] }, 'exam.review'), false);
  assert.equal(hasPlatformCapability({ role: 'SUPER_ADMIN', platformCapabilities: ['exam.content.edit'] }, 'exam.review'), false);
  assert.equal(hasPlatformCapability({ role: 'SUPER_ADMIN', platformCapabilities: ['exam.review'] }, 'exam.review'), true);
});

test('RBAC-9: real employee checks use the current assignment, not the stale Employee.branchId column', async () => {
  const { reveal } = require('../src/services/dpdpSensitiveAccess');
  const n = ++seq;
  const org = await Organization.create({ code: `SC_${n}`, name: `Scope Bank ${n}`, accessControlMode: 'PERMISSIONS' });
  const oldBranch = await OrganizationBranch.create({ organizationId: org.id, code: `BA${n}`, name: 'Closed Branch', status: 'ACTIVE' });
  const newBranch = await OrganizationBranch.create({ organizationId: org.id, code: `BB${n}`, name: 'Current Branch', status: 'ACTIVE' });
  const post = await PostCadre.create({ organizationId: org.id, code: `PS${n}`, name: 'Staff' });
  const dpoEmp = await Employee.create({ organizationId: org.id, empCode: `D${n}`, name: 'DPO Emp', doj: '2020-01-01', postCadreId: post.id, branchId: newBranch.id });
  await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: dpoEmp.id, branchId: newBranch.id, effectiveFrom: '2025-01-01', status: 'ACTIVE' });
  // The employee moved to newBranch; the Employee.branchId column still points at oldBranch, which then closed.
  const emp = await Employee.create({ organizationId: org.id, empCode: `E${n}`, name: 'Emp', doj: '2020-01-01', postCadreId: post.id, branchId: oldBranch.id, personalEmail: 'emp@example.invalid' });
  await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: emp.id, branchId: newBranch.id, effectiveFrom: '2025-01-01', status: 'ACTIVE' });
  await oldBranch.update({ status: 'INACTIVE' });

  const dpo = await User.create({ organizationId: org.id, employeeId: dpoEmp.id, name: 'DPO', email: `dpo${n}@test.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
  const role = await OrganizationRole.create({ organizationId: org.id, code: `DPO_${n}`, name: 'DPO', templateCode: 'DATA_PROTECTION_OFFICER', isProtected: false, status: 'ACTIVE' });
  await OrganizationRolePermission.create({ organizationId: org.id, roleId: role.id, permissionCode: 'dpdp.sensitive.view' });
  await UserRoleAssignment.create({ organizationId: org.id, userId: dpo.id, roleId: role.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  const access = await effectiveAccess(dpo.id, todayIST());
  const result = await reveal({ actor: dpo, access, employeeId: emp.id, fieldGroup: 'CONTACT', purpose: 'HR_RECORD_MAINTENANCE', justification: 'Updating the emergency contact record' });
  assert.equal(result.values.personalEmail, 'emp@example.invalid');

  // An employee outside every current assignment the DPO can see is still refused.
  const other = await Organization.create({ code: `SO_${n}`, name: `Other Bank ${n}`, accessControlMode: 'PERMISSIONS' });
  const stranger = await Employee.create({ organizationId: other.id, empCode: `X${n}`, name: 'Stranger', doj: '2020-01-01', postCadreId: post.id });
  await assert.rejects(reveal({ actor: dpo, access, employeeId: stranger.id, fieldGroup: 'CONTACT', purpose: 'HR_RECORD_MAINTENANCE', justification: 'Updating the emergency contact record' }), { status: 404 });
});

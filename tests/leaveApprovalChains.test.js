'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'leave-approval-chains-test-secret';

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
  UserRoleBranch,
  LeaveApplication,
  UserNotification,
  AuditLog,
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
  const org = await Organization.create({ code: `LC_${n}`, name: `Workflow Bank ${n}`, accessControlMode: 'LEGACY' });
  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });
  const branch = await OrganizationBranch.create({ organizationId: org.id, code: `B${n}`, name: 'Main Branch', status: 'ACTIVE' });
  const post = await PostCadre.create({ organizationId: org.id, code: `P${n}`, name: 'Staff' });
  const adminEmp = await Employee.create({ organizationId: org.id, empCode: `A${n}`, name: 'Admin Emp', doj: '2020-01-01', postCadreId: post.id, branchId: branch.id });
  const admin = await User.create({ organizationId: org.id, employeeId: adminEmp.id, name: 'Org Admin', email: `admin${n}@lc.invalid`, role: 'ORG_ADMIN', passwordHash: 'x' });
  const adminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'ORGANISATION_ADMIN' } });
  await UserRoleAssignment.create({ organizationId: org.id, userId: admin.id, roleId: adminRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });
  return { n, org, branch, post, admin };
}

const DAY = { mon: '2026-12-21', tue: '2026-12-22', wed: '2026-12-23', thu: '2026-12-24' };

async function chainOrg() {
  const base = await setupOrg();
  const { n, org, post } = base;
  const branch = await OrganizationBranch.create({ organizationId: org.id, code: `BR${n}`, name: 'Town Branch', unitType: 'BRANCH', status: 'ACTIVE' });
  const headOffice = await OrganizationBranch.create({ organizationId: org.id, code: `HO${n}`, name: 'Head Office', unitType: 'HEAD_OFFICE', status: 'ACTIVE' });
  const bmRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'BRANCH_MANAGER' } });
  const hrAdminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_ADMIN' } });
  let k = 0;
  const staff = async (b) => {
    const code = `S${n}_${++k}`;
    const emp = await Employee.create({ organizationId: org.id, empCode: code, name: code, doj: '2021-01-01', postCadreId: post.id, branchId: b.id });
    await EmployeeOrganizationAssignment.create({ organizationId: org.id, employeeId: emp.id, branchId: b.id, effectiveFrom: '2021-01-01', status: 'ACTIVE' });
    const user = await User.create({ organizationId: org.id, employeeId: emp.id, name: code, email: `${code.toLowerCase()}@lc.invalid`, role: 'EMPLOYEE', passwordHash: 'x' });
    return { emp, user };
  };
  const responsibility = (m, responsibility, scope) => OrganizationResponsibilityAssignment.create({ organizationId: org.id, employeeId: m.emp.id, userId: m.user.id, responsibility, scopeType: scope ? 'BRANCH' : 'ORGANISATION', branchId: scope ? scope.id : null, effectiveFrom: todayIST(), status: 'ACTIVE' });
  const orgWide = async (m) => UserRoleAssignment.create({ organizationId: org.id, userId: m.user.id, roleId: hrAdminRole.id, scopeType: 'ORGANISATION', effectiveFrom: todayIST(), status: 'ACTIVE' });

  const bm = await staff(branch);
  const bmAssignment = await UserRoleAssignment.create({ organizationId: org.id, userId: bm.user.id, roleId: bmRole.id, scopeType: 'SELECTED_BRANCHES', effectiveFrom: todayIST(), status: 'ACTIVE' });
  await UserRoleBranch.create({ organizationId: org.id, userRoleAssignmentId: bmAssignment.id, branchId: branch.id });
  await responsibility(bm, 'BRANCH_MANAGER', branch);
  const sm = await staff(headOffice); await orgWide(sm); await responsibility(sm, 'SENIOR_MANAGER');
  const gm = await staff(headOffice); await orgWide(gm); await responsibility(gm, 'GENERAL_MANAGER');
  const lt = await LeaveType.create({ organizationId: org.id, code: 'CL', name: 'Casual Leave', accrualMethod: 'NONE', requiresApproval: true });
  const apply = (m, day) => call(m.user, '/me/leave/applications', 'POST', { leaveTypeId: lt.id, fromDate: day, toDate: day, reason: 'Personal work' });
  const decide = (m, id, decision) => call(m.user, `/leave-applications/${id}/decide`, 'POST', { decision });
  return { ...base, branch, headOffice, staff, responsibility, orgWide, bm, sm, gm, apply, decide };
}

test('leave chains are validated, and changing the routing mode keeps saved chains', async () => {
  const { admin } = await setupOrg();
  const put = body => call(admin, '/org/approval-workflows/LEAVE', 'PUT', body);
  assert.equal((await put({ chains: [{ levels: ['SENIOR_MANAGER', 'BRANCH_MANAGER'] }] })).status, 400);
  assert.equal((await put({ chains: [{ levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER', 'GENERAL_MANAGER'] }] })).status, 400);
  assert.equal((await put({ chains: [{ levels: [] }] })).status, 400);
  assert.equal((await put({ chains: [{ levels: ['CEO'] }] })).status, 400);
  assert.equal((await put({ chains: [{ unitType: 'ZONE', levels: ['BRANCH_MANAGER'] }] })).status, 400);
  assert.equal((await put({ chains: [{ levels: ['BRANCH_MANAGER'] }, { unitType: null, levels: ['SENIOR_MANAGER'] }] })).status, 400);
  assert.equal((await put({ chains: 'BRANCH_MANAGER' })).status, 400);

  const chains = [{ unitType: null, levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER'] }, { unitType: 'HEAD_OFFICE', levels: ['GENERAL_MANAGER'] }];
  assert.equal((await put({ chains })).status, 200);
  assert.equal((await put({ leaveRoutingMode: 'FIRST_ELIGIBLE_HOLDER' })).status, 200);
  const leaveWf = (await call(admin, '/org/approval-workflows')).body.data.workflows.find(w => w.processType === 'LEAVE');
  assert.equal(leaveWf.leaveRoutingMode, 'FIRST_ELIGIBLE_HOLDER');
  assert.deepEqual(leaveWf.chains, chains);
});

test('two-step chain: only the current approver acts, unit type picks the chain, and policy edits never change submitted requests', async () => {
  const f = await chainOrg();
  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { chains: [
    { unitType: null, levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER'] },
    { unitType: 'HEAD_OFFICE', levels: ['GENERAL_MANAGER'] },
  ] });
  const clerk = await f.staff(f.branch);
  const hoClerk = await f.staff(f.headOffice);

  const applied = await f.apply(clerk, DAY.mon);
  assert.equal(applied.status, 201);
  assert.equal(applied.body.data.selectedApproverUserId, f.bm.user.id);
  assert.deepEqual(applied.body.data.approvalChain.map(s => s.level), ['BRANCH_MANAGER', 'SENIOR_MANAGER']);
  const id = applied.body.data.id;

  const ho = await f.apply(hoClerk, DAY.mon);
  assert.equal(ho.status, 201);
  assert.equal(ho.body.data.selectedApproverUserId, f.gm.user.id);
  assert.equal(ho.body.data.approvalChain.length, 1);

  // Step 2 approver cannot jump the queue.
  assert.equal((await f.decide(f.sm, id, 'APPROVED')).status, 403);

  // An admin edit after submission must not change this request's chain.
  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { chains: [{ unitType: null, levels: ['GENERAL_MANAGER'] }] });

  const step1 = await f.decide(f.bm, id, 'APPROVED');
  assert.equal(step1.status, 200);
  assert.equal(step1.body.data.status, 'PENDING');
  assert.equal(step1.body.data.selectedApproverUserId, f.sm.user.id);
  assert.equal((await f.decide(f.bm, id, 'APPROVED')).status, 403);

  const step2 = await f.decide(f.sm, id, 'APPROVED');
  assert.equal(step2.status, 200);
  assert.equal(step2.body.data.status, 'APPROVED');
  assert.deepEqual(step2.body.data.approvalChain.map(s => [s.decision, s.decidedBy]), [['APPROVED', f.bm.user.id], ['APPROVED', f.sm.user.id]]);

  // New requests follow the edited policy.
  const later = await f.apply(clerk, DAY.tue);
  assert.equal(later.body.data.selectedApproverUserId, f.gm.user.id);
  assert.equal(later.body.data.approvalChain.length, 1);
});

test('a rejection at step 1 ends the chain', async () => {
  const f = await chainOrg();
  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { chains: [{ levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER'] }] });
  const clerk = await f.staff(f.branch);
  const id = (await f.apply(clerk, DAY.wed)).body.data.id;
  const rejected = await f.decide(f.bm, id, 'REJECTED');
  assert.equal(rejected.body.data.status, 'REJECTED');
  assert.equal(rejected.body.data.approvalChain[1].decision, null);
  assert.equal((await f.decide(f.sm, id, 'APPROVED')).status, 409);
});

test('one person holding both levels: strict mode blocks, first-eligible merges into one step', async () => {
  const f = await chainOrg();
  await f.responsibility(f.bm, 'SENIOR_MANAGER', f.branch);
  await f.orgWide(f.bm);
  await OrganizationResponsibilityAssignment.update({ status: 'INACTIVE' }, { where: { employeeId: f.sm.emp.id } });
  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { chains: [{ levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER'] }] });
  const clerk = await f.staff(f.branch);

  const blocked = await f.apply(clerk, DAY.thu);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.message, /different approver/);

  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { leaveRoutingMode: 'FIRST_ELIGIBLE_HOLDER' });
  const merged = await f.apply(clerk, DAY.thu);
  assert.equal(merged.status, 201);
  assert.equal(merged.body.data.approvalChain.length, 1);
});

test('preview shows the same chain an application would get, or why it cannot be routed', async () => {
  const f = await chainOrg();
  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { chains: [{ levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER'] }] });
  const clerk = await f.staff(f.branch);
  const preview = await call(f.admin, '/org/approval-workflows/leave-preview', 'POST', { employeeCode: clerk.emp.empCode });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.data.resolvable, true);
  assert.deepEqual(preview.body.data.steps.map(s => [s.level, s.approverUserId, s.approverName]), [['BRANCH_MANAGER', f.bm.user.id, f.bm.user.name], ['SENIOR_MANAGER', f.sm.user.id, f.sm.user.name]]);

  const vacant = await OrganizationBranch.create({ organizationId: f.org.id, code: `VB${f.n}`, name: 'Vacant', unitType: 'BRANCH', status: 'ACTIVE' });
  const stranded = await f.staff(vacant);
  const blocked = await call(f.admin, '/org/approval-workflows/leave-preview', 'POST', { employeeCode: stranded.emp.empCode });
  assert.equal(blocked.body.data.resolvable, false);
  assert.match(blocked.body.data.message, /approver/);

  assert.equal((await call(f.admin, '/org/approval-workflows/leave-preview', 'POST', { employeeCode: 'NOPE' })).status, 404);
  assert.equal((await call(f.admin, '/org/approval-workflows/leave-preview', 'POST', {})).status, 400);
});

const DAY_MS = 24 * 60 * 60 * 1000;

test('each approver has 3 days: the deadline resets per step and late decisions are refused', async () => {
  const f = await chainOrg();
  await call(f.admin, '/org/approval-workflows/LEAVE', 'PUT', { chains: [{ levels: ['BRANCH_MANAGER', 'SENIOR_MANAGER'] }] });
  const clerk = await f.staff(f.branch);
  const applied = await f.apply(clerk, DAY.mon);
  const due1 = new Date(applied.body.data.approvalDueAt).getTime();
  assert.ok(Math.abs(due1 - (Date.now() + 3 * DAY_MS)) < 60 * 1000);

  // Pretend the branch manager acted near the end of their window; step 2 gets a fresh 3 days.
  await LeaveApplication.update({ approvalDueAt: new Date(Date.now() + 60 * 1000) }, { where: { id: applied.body.data.id } });
  const step1 = await f.decide(f.bm, applied.body.data.id, 'APPROVED');
  assert.equal(step1.status, 200);
  assert.ok(new Date(step1.body.data.approvalDueAt).getTime() > Date.now() + 3 * DAY_MS - 60 * 1000);

  // Window passed but the sweep has not run yet: the decision is still refused.
  await LeaveApplication.update({ approvalDueAt: new Date(Date.now() - 1000) }, { where: { id: applied.body.data.id } });
  const late = await f.decide(f.sm, applied.body.data.id, 'APPROVED');
  assert.equal(late.status, 409);
  assert.match(late.body.message, /timed out/);
});

test('the timeout sweep closes only overdue requests, once, and tells the employee', async () => {
  const { expireOverdueLeaveApplications } = require('../src/services/leave');
  const f = await chainOrg();
  const clerk = await f.staff(f.branch);
  await expireOverdueLeaveApplications(); // the sweep is global: close leftovers from earlier tests first
  const id = (await f.apply(clerk, DAY.tue)).body.data.id;

  assert.equal((await expireOverdueLeaveApplications(new Date(Date.now() + 2 * DAY_MS))).expired, 0);
  const notesBefore = await UserNotification.count({ where: { userId: clerk.user.id } });
  assert.equal((await LeaveApplication.findByPk(id)).status, 'PENDING');

  // A second sweep over the same rows (another server, or a retry) must not close it again.
  // In-memory SQLite cannot run two transactions at once, so the runs are sequential here;
  // the guard is the conditional UPDATE ... WHERE status = 'PENDING'.
  const later = new Date(Date.now() + 3 * DAY_MS + 60 * 1000);
  assert.ok((await expireOverdueLeaveApplications(later)).expired >= 1); // global sweep: other tests' requests are due too
  assert.equal((await expireOverdueLeaveApplications(later)).expired, 0);

  const row = await LeaveApplication.findByPk(id);
  assert.equal(row.status, 'REJECTED');
  assert.equal(row.decidedBy, null);
  assert.match(row.decisionReason, /Timed out/);
  assert.equal(await UserNotification.count({ where: { userId: clerk.user.id } }), notesBefore + 1);
  assert.equal(await AuditLog.count({ where: { action: 'leave_application.timeout', targetId: String(id) } }), 1);
  assert.equal((await f.decide(f.bm, id, 'APPROVED')).status, 409);
});

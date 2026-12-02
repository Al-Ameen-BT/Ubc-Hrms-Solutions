'use strict';

process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'position-post-cadre-fixes-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  sequelize, Organization, OrganizationBranch, OrganizationDepartment,
  OrganizationPosition, PostCadre, PayRevision, PayScale, Employee, User,
  EmployeeOrganizationAssignment,
} = require('../src/models');
const { signToken } = require('../src/services/authService');
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
const routes = require('../src/routes');

let server, base, org, branchA, deptA, pos1, pos2, cadre, scale, platformToken, adminToken, hrAdminToken, empToken, emp1, emp2;

async function call(method, route, token, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  await sequelize.sync();
  org = await Organization.create({ code: 'POSFIX', name: 'Position Fix Bank' });
  branchA = await OrganizationBranch.create({ organizationId: org.id, code: 'HO', name: 'Head Office', unitType: 'HEAD_OFFICE', isHeadOffice: true, status: 'ACTIVE' });
  deptA = await OrganizationDepartment.create({ organizationId: org.id, branchId: branchA.id, code: 'OPS', name: 'Operations', status: 'ACTIVE' });
  cadre = await PostCadre.create({ organizationId: org.id, code: 'CLK', name: 'Clerk' });
  const revision = await PayRevision.create({ organizationId: org.id, code: 'REV24', name: '2024 Revision', effectiveDate: '2024-01-01', status: 'ACTIVE' });
  scale = await PayScale.create({ organizationId: org.id, payRevisionId: revision.id, code: 'S1', name: 'Scale 1', effectiveFrom: '2024-01-01', status: 'ACTIVE' });
  pos1 = await OrganizationPosition.create({ organizationId: org.id, branchId: branchA.id, departmentId: deptA.id, code: 'POS1', name: 'Junior Clerk', postCadreId: cadre.id, capacity: 2, status: 'ACTIVE' });
  pos2 = await OrganizationPosition.create({ organizationId: org.id, branchId: branchA.id, departmentId: deptA.id, code: 'POS2', name: 'Senior Clerk', postCadreId: cadre.id, capacity: 1, status: 'ACTIVE' });

  emp1 = await Employee.create({ organizationId: org.id, empCode: 'E101', name: 'Anil', doj: '2024-01-01', postCadreId: cadre.id, status: 'ACTIVE' });
  emp2 = await Employee.create({ organizationId: org.id, empCode: 'E102', name: 'Bina', doj: '2024-01-01', postCadreId: cadre.id, status: 'ACTIVE' });
  const empHr = await Employee.create({ organizationId: org.id, empCode: 'E103', name: 'HR Admin', doj: '2024-01-01', postCadreId: cadre.id, branchId: branchA.id, departmentId: deptA.id, positionId: pos1.id, status: 'ACTIVE' });

  const platformUser = await User.create({ email: 'platform@posfix.invalid', name: 'Platform Admin', role: 'SUPER_ADMIN', passwordHash: 'unused' });
  const adminUser = await User.create({ organizationId: org.id, email: 'admin@posfix.invalid', name: 'Admin', role: 'ORG_ADMIN', passwordHash: 'unused' });
  const hrUser = await User.create({ organizationId: org.id, employeeId: empHr.id, email: 'hr@posfix.invalid', name: 'HR Admin', role: 'HR_ADMIN', passwordHash: 'unused' });
  const regularUser = await User.create({ organizationId: org.id, employeeId: emp1.id, email: 'anil@posfix.invalid', name: 'Anil', role: 'EMPLOYEE', passwordHash: 'unused' });

  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });

  platformToken = signToken(platformUser);
  adminToken = signToken(adminUser);
  hrAdminToken = signToken(hrUser);
  empToken = signToken(regularUser);

  const app = express();
  app.use(express.json());
  app.use('/api/v1', routes);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('Only Platform Provider (SUPER_ADMIN) can create/update PostCadres; ORG_ADMIN and HR_ADMIN have read-only access', async () => {
  assert.equal((await call('GET', '/post-cadres', adminToken)).status, 200);
  assert.equal((await call('GET', '/post-cadres', hrAdminToken)).status, 200);
  assert.equal((await call('POST', '/post-cadres', empToken, { code: 'MGR', name: 'Manager' })).status, 403);
  assert.equal((await call('POST', '/post-cadres', adminToken, { code: 'MGR', name: 'Manager' })).status, 403);
  assert.equal((await call('POST', '/post-cadres', hrAdminToken, { code: 'MGR', name: 'Manager' })).status, 403);

  const createdByPlatform = await call('POST', '/post-cadres', platformToken, {
    organizationId: org.id,
    code: 'MGR',
    name: 'Branch Manager',
    cadre: 'Officer',
    cadreLevel: 3,
    defaultPayScaleId: scale.id,
  });
  assert.equal(createdByPlatform.status, 201);
  assert.equal(createdByPlatform.body.data.defaultPayScaleId, scale.id);

  assert.equal((await call('PUT', `/post-cadres/${createdByPlatform.body.data.id}`, adminToken, { name: 'Blocked' })).status, 403);
  const updatedByPlatform = await call('PUT', `/post-cadres/${createdByPlatform.body.data.id}`, platformToken, {
    name: 'Senior Branch Manager',
  });
  assert.equal(updatedByPlatform.status, 200);
  assert.equal(updatedByPlatform.body.data.name, 'Senior Branch Manager');
});

test('PUT /org/structure/assignments/:id updates employee position and enforces capacity', async () => {
  const assign1 = await call('POST', '/org/structure/assignments', adminToken, {
    employeeId: emp1.id,
    branchId: branchA.id,
    departmentId: deptA.id,
    positionId: pos1.id,
    effectiveFrom: '2025-01-01',
  });
  assert.equal(assign1.status, 201);

  const assign2 = await call('POST', '/org/structure/assignments', adminToken, {
    employeeId: emp2.id,
    branchId: branchA.id,
    departmentId: deptA.id,
    positionId: pos2.id,
    effectiveFrom: '2025-01-01',
  });
  assert.equal(assign2.status, 201);

  // pos2 has capacity 1 and is occupied by emp2 -> reassigning emp1 to pos2 should fail with 409/400
  const capacityFail = await call('PUT', `/org/structure/assignments/${assign1.body.data.id}`, adminToken, {
    branchId: branchA.id,
    departmentId: deptA.id,
    positionId: pos2.id,
    effectiveFrom: '2025-06-01',
  });
  assert.ok([400, 409].includes(capacityFail.status));

  // Move emp2 out to pos1 (capacity 2), then move emp1 to pos2
  const move2 = await call('PUT', `/org/structure/assignments/${assign2.body.data.id}`, adminToken, {
    branchId: branchA.id,
    departmentId: deptA.id,
    positionId: pos1.id,
    effectiveFrom: '2025-06-01',
  });
  assert.equal(move2.status, 200);
  assert.equal(move2.body.data.positionId, pos1.id);

  const move1 = await call('PUT', `/org/structure/assignments/${assign1.body.data.id}`, adminToken, {
    branchId: branchA.id,
    departmentId: deptA.id,
    positionId: pos2.id,
    effectiveFrom: '2025-06-01',
  });
  assert.equal(move1.status, 200);
  assert.equal(move1.body.data.positionId, pos2.id);

  // Verify prior assignment was closed on 2025-05-31
  const oldRow = await EmployeeOrganizationAssignment.findByPk(assign1.body.data.id);
  assert.equal(oldRow.effectiveTo, '2025-05-31');
});

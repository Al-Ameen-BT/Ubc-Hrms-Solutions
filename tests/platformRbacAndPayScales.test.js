'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'platform-rbac-payscales-test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  sequelize,
  Organization,
  BankRuleCatalogue,
  User,
  OrganizationRole,
  UserRoleAssignment,
} = require('../src/models');
const { signToken } = require('../src/services/authService');
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
const { todayIST } = require('../src/services/orgAccess');
const routes = require('../src/routes');

let server;
let base;
let superAdmin;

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
  superAdmin = await User.create({
    name: 'Platform Admin',
    email: 'super@plat.invalid',
    role: 'SUPER_ADMIN',
    passwordHash: 'x',
  });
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

test('Published BankRuleCatalogue sync-organizations materializes pay scales onto organisation /pay-scales', async () => {
  const org = await Organization.create({ code: 'SYNC_B1', name: 'Sync Bank 1', bankClass: 'CLASS_I', status: 'ACTIVE', accessControlMode: 'LEGACY' });
  const otherClassOrg = await Organization.create({ code: 'SYNC_B2', name: 'Sync Bank 2', bankClass: 'CLASS_II', status: 'ACTIVE', accessControlMode: 'LEGACY' });
  const hrUser = await User.create({ organizationId: org.id, name: 'Admin', email: 'adm@syncb1.invalid', role: 'ORG_ADMIN', passwordHash: 'x' });

  const cat = await BankRuleCatalogue.create({
    bankClass: 'CLASS_I',
    name: 'Class I 2026 Scale Revision',
    orderNumber: 'GO/2026/101',
    issuingAuthority: 'Registrar',
    orderDate: '2026-01-01',
    effectiveDate: '2026-04-01',
    status: 'PUBLISHED',
    posts: [
      { code: 'CLERK', name: 'Junior Clerk', scaleExpression: '15000-500/3-16500', payableDays: 30, stages: [15000, 15500, 16000, 16500] },
    ],
    rules: [],
    payrollDefaults: { daPercent: 1.5 },
    createdByUserId: superAdmin.id,
    publishedByUserId: superAdmin.id,
    publishedAt: new Date(),
  });

  // Before sync, organisation has no pay scales
  const before = await call(hrUser, '/pay-scales');
  assert.equal(before.status, 200);
  assert.equal(before.body.data.length, 0);

  // Platform triggers Sync to Banks
  const syncRes = await call(superAdmin, `/admin/bank-rule-catalogue/${cat.id}/sync-organizations`, 'POST', {});
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.body.data.syncedCount, 1);

  // After sync, organisation sees the materialized pay scale
  const afterRes = await call(hrUser, '/pay-scales');
  assert.equal(afterRes.status, 200);
  assert.equal(afterRes.body.data.length, 1);
  assert.equal(afterRes.body.data[0].name, 'Junior Clerk (Class I 2026 Scale Revision)');

  // Other bank class is untouched
  const otherAdmin = await User.create({ organizationId: otherClassOrg.id, name: 'Admin 2', email: 'adm@syncb2.invalid', role: 'ORG_ADMIN', passwordHash: 'x' });
  const otherRes = await call(otherAdmin, '/pay-scales');
  assert.equal(otherRes.status, 200);
  assert.equal(otherRes.body.data.length, 0);
});

test('Platform role permission endpoint enforces template ceilings, ORGANISATION_ADMIN immutability, and accessVersion invalidation', async () => {
  const org = await Organization.create({ code: 'PRBAC_1', name: 'Platform RBAC Bank', accessControlMode: 'LEGACY' });
  await bootstrapOrganizationAccess({ organizationId: org.id });
  await org.update({ accessControlMode: 'PERMISSIONS' });

  const adminRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'ORGANISATION_ADMIN' } });
  const hrRole = await OrganizationRole.findOne({ where: { organizationId: org.id, code: 'HR_OFFICER' } });
  const hrUser = await User.create({ organizationId: org.id, name: 'HR User', email: 'hr@prbac.invalid', role: 'HR_OFFICER', passwordHash: 'x' });
  await UserRoleAssignment.create({ organizationId: org.id, userId: hrUser.id, roleId: hrRole.id, scopeType: 'SELECTED_BRANCHES', effectiveFrom: todayIST(), status: 'ACTIVE' });

  // GET roles includes accessControlMode
  const listRes = await call(superAdmin, `/admin/organizations/${org.id}/roles`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data[0].accessControlMode, 'PERMISSIONS');

  // Rejects mutating protected ORGANISATION_ADMIN
  const immutRes = await call(superAdmin, `/admin/organizations/${org.id}/roles/${adminRole.id}/permissions`, 'PUT', {
    permissionCodes: ['users.manage'],
  });
  assert.equal(immutRes.status, 400);

  // Rejects unknown permission
  const unknownRes = await call(superAdmin, `/admin/organizations/${org.id}/roles/${hrRole.id}/permissions`, 'PUT', {
    permissionCodes: ['people.view', 'fake.perm'],
  });
  assert.equal(unknownRes.status, 400);

  // Rejects out-of-template permission (payments.pay on HR_OFFICER)
  const ceilingRes = await call(superAdmin, `/admin/organizations/${org.id}/roles/${hrRole.id}/permissions`, 'PUT', {
    permissionCodes: ['people.view', 'payments.pay'],
  });
  assert.equal(ceilingRes.status, 400);

  // Valid subset update succeeds and bumps accessVersion on assigned users
  const beforeVersion = hrUser.accessVersion;
  const okRes = await call(superAdmin, `/admin/organizations/${org.id}/roles/${hrRole.id}/permissions`, 'PUT', {
    permissionCodes: ['people.view', 'hr.view'],
  });
  assert.equal(okRes.status, 200);
  await hrUser.reload();
  assert.equal(hrUser.accessVersion, beforeVersion + 1);
});

'use strict';

process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'cyber-security-training-test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { sequelize, Organization, PostCadre, Employee, User, AuditLog } = require('../src/models');
const { signToken } = require('../src/services/authService');
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
const { MODULES, EXAM_QUESTIONS } = require('../src/services/cyberSecurity');
const routes = require('../src/routes');

let server, base, org, emp1, emp2, adminToken, empToken;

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
  org = await Organization.create({ code: 'CYBER', name: 'Cyber Safe Bank' });
  const cadre = await PostCadre.create({ organizationId: org.id, code: 'CLK', name: 'Clerk' });
  emp1 = await Employee.create({ organizationId: org.id, empCode: 'E201', name: 'Meera', doj: '2024-01-01', postCadreId: cadre.id, status: 'ACTIVE' });
  emp2 = await Employee.create({ organizationId: org.id, empCode: 'E202', name: 'Rahul', doj: '2024-01-01', postCadreId: cadre.id, status: 'ACTIVE' });

  const adminUser = await User.create({ organizationId: org.id, email: 'admin@cyber.invalid', name: 'Admin', role: 'ORG_ADMIN', passwordHash: 'unused' });
  const empUser = await User.create({ organizationId: org.id, employeeId: emp1.id, email: 'meera@cyber.invalid', name: 'Meera', role: 'EMPLOYEE', passwordHash: 'unused' });

  await bootstrapOrganizationAccess({ organizationId: org.id });
  adminToken = signToken(adminUser);
  empToken = signToken(empUser);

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

test('employee must complete all Cyber Security class modules before passing the mandatory exam', async () => {
  const initial = await call('GET', '/me/cyber-security', empToken);
  assert.equal(initial.status, 200);
  assert.equal(initial.body.data.modules.length, MODULES.length);
  assert.equal(initial.body.data.examQuestions.length, EXAM_QUESTIONS.length);
  assert.equal(initial.body.data.examQuestions[0].correctIndex, undefined);
  assert.equal(initial.body.data.progress.isCurrent, false);

  const answers = Object.fromEntries(EXAM_QUESTIONS.map((q) => [q.id, q.correctIndex]));
  const blocked = await call('POST', '/me/cyber-security/exam', empToken, { answers });
  assert.equal(blocked.status, 400);

  for (const mod of MODULES) {
    const step = await call('POST', `/me/cyber-security/modules/${mod.id}/complete`, empToken, {});
    assert.equal(step.status, 200);
  }

  // Failing attempt (all wrong)
  const wrongAnswers = Object.fromEntries(EXAM_QUESTIONS.map((q) => [q.id, (q.correctIndex + 1) % 4]));
  const failRes = await call('POST', '/me/cyber-security/exam', empToken, { answers: wrongAnswers });
  assert.equal(failRes.status, 200);
  assert.equal(failRes.body.data.passed, false);
  assert.equal(failRes.body.data.scorePercent, 0);

  // Passing attempt
  const passRes = await call('POST', '/me/cyber-security/exam', empToken, { answers });
  assert.equal(passRes.status, 200);
  assert.equal(passRes.body.data.passed, true);
  assert.equal(passRes.body.data.scorePercent, 100);
  assert.ok(passRes.body.data.certificateNumber.startsWith('CYB-CYBER-'));
  assert.ok(passRes.body.data.expiresAt);

  const afterPass = await call('GET', '/me/cyber-security', empToken);
  assert.equal(afterPass.body.data.progress.isCurrent, true);
  assert.equal(afterPass.body.data.progress.attemptsCount, 2);

  const examAudit = await AuditLog.findOne({ where: { organizationId: org.id, action: 'cyber_security.exam_submit' } });
  assert.ok(examAudit);
});

test('ORG_ADMIN can view compliance report and update cyber security settings; EMPLOYEE cannot', async () => {
  assert.equal((await call('GET', '/org/cyber-security/compliance', empToken)).status, 403);
  assert.equal((await call('PUT', '/org/cyber-security/settings', empToken, { passPercent: 90 })).status, 403);

  const settingsRes = await call('PUT', '/org/cyber-security/settings', adminToken, {
    passPercent: 90,
    validityDays: 180,
    mandatory: true,
  });
  assert.equal(settingsRes.status, 200);
  assert.equal(settingsRes.body.data.passPercent, 90);
  assert.equal(settingsRes.body.data.validityDays, 180);

  const compliance = await call('GET', '/org/cyber-security/compliance', adminToken);
  assert.equal(compliance.status, 200);
  assert.equal(compliance.body.data.summary.totalEmployees, 2);
  assert.equal(compliance.body.data.summary.passedCurrent, 1);
  assert.equal(compliance.body.data.summary.pendingOrExpired, 1);
  assert.equal(compliance.body.data.summary.compliancePercent, 50);
});

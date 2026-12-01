'use strict';

process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'org-user-bulk-import-test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Excel = require('exceljs');
const { sequelize, Organization, PostCadre, Employee, User, UserRoleAssignment, AuditLog } = require('../src/models');
const { signToken } = require('../src/services/authService');
const { bootstrapOrganizationAccess } = require('../src/services/accessBootstrap');
const routes = require('../src/routes');

let server, base, org, otherOrg, cadre, adminToken, employeeToken, otherAdminToken;

async function buildWorkbook(rows) {
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet('Users');
  sheet.addRow(['Emp Code', 'Name', 'Email']);
  for (const r of rows) sheet.addRow(r);
  return Buffer.from(await book.xlsx.writeBuffer());
}

async function callJson(method, route, token, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  await sequelize.sync();
  org = await Organization.create({ code: 'BULK', name: 'Bulk Bank', maxUsers: 5 });
  otherOrg = await Organization.create({ code: 'OTHR', name: 'Other Bank', maxUsers: 5 });
  await bootstrapOrganizationAccess({ organizationId: org.id });
  await bootstrapOrganizationAccess({ organizationId: otherOrg.id });
  cadre = await PostCadre.create({ organizationId: org.id, code: 'CLERK', name: 'Clerk' });

  const adminUser = await User.create({
    organizationId: org.id,
    email: 'admin@bulk.invalid',
    name: 'Bulk Admin',
    role: 'ORG_ADMIN',
    passwordHash: 'unused',
  });
  adminToken = signToken(adminUser);

  const empAlready = await Employee.create({
    organizationId: org.id,
    empCode: 'E001',
    name: 'Existing User',
    officeEmail: 'e001@bulk.invalid',
    doj: '2024-01-01',
    postCadreId: cadre.id,
    status: 'ACTIVE',
  });
  const linkedUser = await User.create({
    organizationId: org.id,
    employeeId: empAlready.id,
    email: 'e001@bulk.invalid',
    name: 'Existing User',
    role: 'EMPLOYEE',
    passwordHash: 'unused',
  });
  employeeToken = signToken(linkedUser);

  await Employee.create({
    organizationId: org.id,
    empCode: 'E002',
    name: 'Asha Menon',
    officeEmail: 'asha@bulk.invalid',
    doj: '2024-01-01',
    postCadreId: cadre.id,
    status: 'ACTIVE',
  });
  await Employee.create({
    organizationId: org.id,
    empCode: 'E003',
    name: 'Binu Thomas',
    officeEmail: 'binu@bulk.invalid',
    doj: '2024-01-01',
    postCadreId: cadre.id,
    status: 'ACTIVE',
  });
  await Employee.create({
    organizationId: org.id,
    empCode: 'E004',
    name: 'Chitra Nair',
    doj: '2024-01-01',
    postCadreId: cadre.id,
    status: 'INACTIVE',
  });

  const otherAdmin = await User.create({
    organizationId: otherOrg.id,
    email: 'admin@other.invalid',
    name: 'Other Admin',
    role: 'ORG_ADMIN',
    passwordHash: 'unused',
  });
  otherAdminToken = signToken(otherAdmin);

  const app = express();
  app.use(express.json({ limit: '4mb' }));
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

test('downloads Excel template with Users, Unlinked Employees, and Instructions sheets', async () => {
  const forbidden = await fetch(`${base}/organizations/${org.id}/users/bulk-template.xlsx`, {
    headers: { Authorization: `Bearer ${employeeToken}` },
  });
  assert.equal(forbidden.status, 403);

  const res = await fetch(`${base}/organizations/${org.id}/users/bulk-template.xlsx`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  const book = new Excel.Workbook();
  await book.xlsx.load(buf);
  assert.ok(book.getWorksheet('Users'));
  const unlinked = book.getWorksheet('Unlinked Employees');
  assert.ok(unlinked);
  const codes = [];
  unlinked.eachRow((row, idx) => { if (idx > 1) codes.push(row.getCell(1).value); });
  assert.deepEqual(codes, ['E002', 'E003']);
});

test('previews and atomically imports valid employee users with baseline OWN role assignments', async () => {
  const xlsx = await buildWorkbook([
    ['E002', '', ''], // tests fallback to employee.name and employee.officeEmail
    ['E003', 'Binu T.', 'binu.custom@bulk.invalid'],
  ]);

  const prevRes = await fetch(`${base}/organizations/${org.id}/users/bulk-import/preview`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'X-Import-Filename': 'new-users.xlsx',
    },
    body: xlsx,
  });
  assert.equal(prevRes.status, 200);
  const { data: preview } = await prevRes.json();
  assert.equal(preview.summary.total, 2);
  assert.equal(preview.summary.valid, 2);
  assert.equal(preview.summary.invalid, 0);
  assert.equal(preview.rows[0].name, 'Asha Menon');
  assert.equal(preview.rows[0].email, 'asha@bulk.invalid');

  // Tampered signature must be rejected
  const tampered = await callJson('POST', `/organizations/${org.id}/users/bulk-import/apply`, adminToken, {
    preview: { ...preview, rows: [] },
  });
  assert.equal(tampered.status, 400);

  // Cross-org admin must be rejected
  const crossOrg = await callJson('POST', `/organizations/${org.id}/users/bulk-import/apply`, otherAdminToken, { preview });
  assert.equal(crossOrg.status, 403);

  const applyRes = await callJson('POST', `/organizations/${org.id}/users/bulk-import/apply`, adminToken, {
    preview,
    sendEmail: false,
  });
  assert.equal(applyRes.status, 201);
  assert.equal(applyRes.body.data.createdCount, 2);
  assert.equal(applyRes.body.data.results.length, 2);
  assert.ok(applyRes.body.data.results[0].tempPassword);

  const asha = await User.findOne({ where: { email: 'asha@bulk.invalid' } });
  assert.ok(asha);
  assert.equal(asha.role, 'EMPLOYEE');
  assert.equal(asha.mustChangePassword, true);

  const assignments = await UserRoleAssignment.findAll({ where: { userId: asha.id } });
  assert.ok(assignments.length >= 1);
  assert.ok(assignments.some(a => a.scopeType === 'OWN'));

  const bulkAudit = await AuditLog.findOne({ where: { organizationId: org.id, action: 'user.bulk_create' } });
  assert.ok(bulkAudit);
});

test('flags invalid rows and licence seat limit violations in preview', async () => {
  await Employee.create({ organizationId: org.id, empCode: 'E005', name: 'Deepa', officeEmail: 'deepa@bulk.invalid', doj: '2024-01-01', postCadreId: cadre.id, status: 'ACTIVE' });
  await Employee.create({ organizationId: org.id, empCode: 'E006', name: 'Eshan', officeEmail: 'eshan@bulk.invalid', doj: '2024-01-01', postCadreId: cadre.id, status: 'ACTIVE' });

  // Currently 4 active users (admin + E001 + E002 + E003); maxUsers is 5 -> only 1 seat remains
  const xlsx = await buildWorkbook([
    ['E001', 'Already Linked', 'new@bulk.invalid'],
    ['E004', 'Inactive Emp', 'e004@bulk.invalid'],
    ['E999', 'Missing Emp', 'missing@bulk.invalid'],
    ['E005', 'Deepa', 'deepa@bulk.invalid'],
    ['E006', 'Eshan', 'eshan@bulk.invalid'],
  ]);

  const prevRes = await fetch(`${base}/organizations/${org.id}/users/bulk-import/preview`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
    body: xlsx,
  });
  assert.equal(prevRes.status, 200);
  const { data: preview } = await prevRes.json();
  assert.equal(preview.summary.valid, 2);
  assert.equal(preview.summary.invalid, 3);
  assert.equal(preview.summary.remainingSeats, 1);
  assert.ok(preview.errors.some((e) => /Licence seat limit exceeded/i.test(e)));
});

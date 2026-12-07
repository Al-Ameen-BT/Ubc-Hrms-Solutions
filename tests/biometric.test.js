'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'biometric-test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  sequelize,
  Organization,
  PostCadre,
  Employee,
  User,
  OrganizationBranch,
  EmployeeTimeEntry,
  BiometricDevice,
  BiometricPunchLog,
} = require('../src/models');
const { signToken } = require('../src/services/authService');
const biometric = require('../src/services/biometric');
const routes = require('../src/routes');

let server;
let base;
let adminToken;
let org;
let branchA;
let branchB;
let employeeA;
let deviceAKey;
let deviceAId;
let deviceBId;

async function call(path, { token, deviceKey, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (deviceKey) headers['X-Device-Key'] = deviceKey;
  const r = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text.startsWith('{') ? JSON.parse(text) : {} };
}

before(async () => {
  await sequelize.sync();
  org = await Organization.create({ code: 'BIO1', name: 'Biometric Bank' });
  const post = await PostCadre.create({ organizationId: org.id, code: 'CLERK', name: 'Clerk' });
  branchA = await OrganizationBranch.create({ organizationId: org.id, code: 'BR-A', name: 'Branch Alpha', unitType: 'BRANCH' });
  branchB = await OrganizationBranch.create({ organizationId: org.id, code: 'BR-B', name: 'Branch Beta', unitType: 'BRANCH' });

  employeeA = await Employee.create({
    organizationId: org.id,
    empCode: 'EMP101',
    name: 'Aarav Sharma',
    doj: '2022-01-01',
    postCadreId: post.id,
    branchName: 'Branch Alpha',
    status: 'ACTIVE',
  });

  const admin = await User.create({
    organizationId: org.id,
    email: 'admin@biometric.invalid',
    name: 'Org Admin',
    role: 'ORG_ADMIN',
    passwordHash: 'unused',
  });
  adminToken = signToken(admin);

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

test('registering a biometric device issues a one-time API key and hides apiKeyHash', async () => {
  const res = await call('/org/time/biometric-devices', {
    token: adminToken,
    method: 'POST',
    body: {
      branchId: branchA.id,
      deviceName: 'Alpha Lobby Terminal',
      serialNumber: 'ZK-ALPHA-001',
      vendor: 'ZKTeco',
      ipAddress: '192.168.10.21',
      locationLabel: 'Main Entrance',
    },
  });
  assert.equal(res.status, 201);
  assert.ok(res.body.data.deviceApiKey.startsWith('bio_'));
  assert.equal(res.body.data.branchName, 'Branch Alpha');
  deviceAKey = res.body.data.deviceApiKey;
  deviceAId = res.body.data.device.id;

  const list = await call('/org/time/biometric-devices', { token: adminToken });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal('apiKeyHash' in list.body.data[0], false);
  assert.equal(list.body.data[0].online, false);

  const resB = await call('/org/time/biometric-devices', {
    token: adminToken,
    method: 'POST',
    body: {
      branchId: branchB.id,
      deviceName: 'Beta Counter Terminal',
      serialNumber: 'ZK-BETA-001',
    },
  });
  assert.equal(resB.status, 201);
  deviceBId = resB.body.data.device.id;
});

test('device heartbeat requires valid X-Device-Key and marks device online', async () => {
  const unauth = await call('/biometric/heartbeat', { method: 'POST', body: {} });
  assert.equal(unauth.status, 401);

  const bad = await call('/biometric/heartbeat', { deviceKey: 'bio_invalid', method: 'POST', body: {} });
  assert.equal(bad.status, 401);

  const ok = await call('/biometric/heartbeat', {
    deviceKey: deviceAKey,
    method: 'POST',
    body: { firmwareVersion: 'v4.2', ipAddress: '192.168.10.21' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.deviceId, deviceAId);
  assert.ok(ok.body.data.serverTime);

  const list = await call('/org/time/biometric-devices', { token: adminToken });
  const devA = list.body.data.find(d => d.id === deviceAId);
  assert.equal(devA.online, true);
  assert.ok(devA.lastHeartbeatAt);
});

test('batch punch ingestion syncs EmployeeTimeEntry, deduplicates repeats, and flags unmatched codes', async () => {
  const checkInIso = '2026-12-07T03:45:00.000Z'; // 09:15 IST on 2026-12-07
  const checkOutIso = '2026-12-07T12:15:00.000Z'; // 17:45 IST on 2026-12-07

  const res = await call('/biometric/punch', {
    deviceKey: deviceAKey,
    method: 'POST',
    body: {
      punches: [
        { devicePunchId: 'P-1', employeeCode: 'EMP101', punchAt: checkInIso, punchType: 'IN' },
        { devicePunchId: 'P-2', employeeCode: 'EMP101', punchAt: checkOutIso, punchType: 'OUT' },
        { devicePunchId: 'P-3', employeeCode: 'UNKNOWN-99', punchAt: checkInIso, punchType: 'IN' },
      ],
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.recorded, 2);
  assert.equal(res.body.data.unmatched, 1);
  assert.equal(res.body.data.duplicates, 0);

  const entry = await EmployeeTimeEntry.findOne({ where: { employeeId: employeeA.id, localDate: '2026-12-07' } });
  assert.ok(entry);
  assert.equal(new Date(entry.checkInAt).toISOString(), checkInIso);
  assert.equal(new Date(entry.checkOutAt).toISOString(), checkOutIso);

  const dup = await call('/biometric/punch', {
    deviceKey: deviceAKey,
    method: 'POST',
    body: {
      punches: [
        { devicePunchId: 'P-1', employeeCode: 'EMP101', punchAt: checkInIso, punchType: 'IN' },
      ],
    },
  });
  assert.equal(dup.status, 201);
  assert.equal(dup.body.data.duplicates, 1);
  assert.equal(dup.body.data.recorded, 0);

  const punchesRes = await call('/org/time/biometric-punches?date=2026-12-07', { token: adminToken });
  assert.equal(punchesRes.status, 200);
  assert.equal(punchesRes.body.data.length, 3);
  assert.ok(punchesRes.body.data.some(p => p.syncStatus === 'UNMATCHED_EMPLOYEE' && p.biometricUserCode === 'UNKNOWN-99'));
});

test('branch scope isolates device management and live punch monitoring', async () => {
  const scopedDevices = await biometric.listDevices({ organizationId: org.id, branchIds: [branchA.id] });
  assert.equal(scopedDevices.length, 1);
  assert.equal(scopedDevices[0].id, deviceAId);

  const scopedPunches = await biometric.listBranchPunches({ organizationId: org.id, branchIds: [branchB.id] });
  assert.equal(scopedPunches.length, 0);

  await assert.rejects(
    () => biometric.registerDevice({
      organizationId: org.id,
      branchId: branchB.id,
      deviceName: 'Unauthorized',
      serialNumber: 'ZK-UNAUTH',
      branchIds: [branchA.id],
      actor: { id: 1, email: 'mgr@biometric.invalid' },
    }),
    err => err.status === 403
  );

  await assert.rejects(
    () => biometric.rotateDeviceKey({
      organizationId: org.id,
      deviceId: deviceBId,
      branchIds: [branchA.id],
      actor: { id: 1, email: 'mgr@biometric.invalid' },
    }),
    err => err.status === 404
  );
});

test('rotating device key invalidates old key and disabling device blocks pushes', async () => {
  const rot = await call(`/org/time/biometric-devices/${deviceAId}/rotate-key`, {
    token: adminToken,
    method: 'POST',
  });
  assert.equal(rot.status, 200);
  const newKey = rot.body.data.deviceApiKey;
  assert.ok(newKey.startsWith('bio_'));
  assert.notEqual(newKey, deviceAKey);

  const oldAttempt = await call('/biometric/heartbeat', { deviceKey: deviceAKey, method: 'POST', body: {} });
  assert.equal(oldAttempt.status, 401);

  const newAttempt = await call('/biometric/heartbeat', { deviceKey: newKey, method: 'POST', body: {} });
  assert.equal(newAttempt.status, 200);

  const disable = await call(`/org/time/biometric-devices/${deviceAId}/status`, {
    token: adminToken,
    method: 'PUT',
    body: { status: 'DISABLED' },
  });
  assert.equal(disable.status, 200);

  const blocked = await call('/biometric/heartbeat', { deviceKey: newKey, method: 'POST', body: {} });
  assert.equal(blocked.status, 401);

  const stored = await BiometricDevice.findByPk(deviceAId);
  assert.equal(stored.status, 'DISABLED');
  const logCount = await BiometricPunchLog.count({ where: { deviceId: deviceAId } });
  assert.equal(logCount, 3);
});

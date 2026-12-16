'use strict';

process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'mfa-optional-default-test-secret';
delete process.env.ENFORCE_2MFA;

const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { sequelize, Organization, User } = require('../src/models');
const { hashPassword } = require('../src/services/authService');
const authRoutes = require('../src/routes/auth');

test('UAT default: password alone signs in, but an enrolled user is still asked for a code', async () => {
  await sequelize.sync();
  const org = await Organization.create({ code: 'UAT', name: 'UAT Bank', status: 'ACTIVE' });
  const user = await User.create({
    organizationId: org.id, email: 'admin@uat.invalid', name: 'Admin', role: 'ORG_ADMIN',
    passwordHash: await hashPassword('AdminPass123!'), mustChangePassword: false, status: 'ACTIVE',
  });
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const login = async () => (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'AdminPass123!', orgCode: org.code }),
  })).json();
  try {
    assert.ok((await login()).token);
    await user.update({ mfaEnabled: true, mfaSecret: 'x', mfaMethod: 'TOTP' });
    const challenged = await login();
    assert.equal(challenged.mfaRequired, true);
    assert.equal(challenged.token, undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await sequelize.close();
  }
});

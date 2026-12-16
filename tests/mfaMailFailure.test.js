'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'mfa-mail-failure-test-secret';
process.env.ENFORCE_2MFA = 'true';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { sequelize, Organization, User } = require('../src/models');
const { hashPassword } = require('../src/services/authService');
const mailer = require('../src/services/mailer');
const routes = require('../src/routes');

let server;
let base;

before(async () => {
  // Mail server is configured but every delivery fails (wrong password, blocked port).
  mailer.resolve = async () => ({ via: 'ORGANISATION', row: { host: 'smtp.broken' } });
  mailer.sendMail = async () => ({ sent: false, via: 'ORGANISATION', error: 'Invalid login' });
  await sequelize.sync();
  const org = await Organization.create({ code: 'MAIL1', name: 'Broken Mail Bank' });
  await User.create({ organizationId: org.id, email: 'admin@mail.invalid', name: 'Admin', role: 'ORG_ADMIN', passwordHash: await hashPassword('SecretPass123!'), mustChangePassword: false });
  const app = express();
  app.use(express.json());
  app.use('/api/v1', routes);
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => { server.close(); await sequelize.close(); });

test('an admin is offered authenticator setup when the email code cannot be delivered', async () => {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@mail.invalid', password: 'SecretPass123!', orgCode: 'MAIL1' }),
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.token, undefined);
  assert.equal(body.mfaSetupRequired, true);
  assert.deepEqual(body.methods, ['TOTP']);
});

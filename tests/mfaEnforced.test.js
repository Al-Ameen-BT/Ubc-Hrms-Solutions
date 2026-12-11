'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'mfa-enforced-test-secret';
process.env.ENFORCE_2MFA = 'true';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { authenticator } = require('otplib');
const { sequelize, Organization, User, PostCadre, Employee } = require('../src/models');
const { hashPassword } = require('../src/services/authService');
const mailer = require('../src/services/mailer');
const routes = require('../src/routes');

let server;
let base;
let org;
let orgUser;
let superAdmin;
let smtpEnabled = false;
const sentEmails = [];

const origResolve = mailer.resolve;
const origSendMail = mailer.sendMail;

async function call(path, { token, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text.startsWith('{') ? JSON.parse(text) : {} };
}

before(async () => {
  mailer.resolve = async () => (smtpEnabled ? { via: 'PLATFORM', row: { host: 'smtp.test' } } : null);
  mailer.sendMail = async ({ to, subject, text }) => {
    if (!smtpEnabled) return { sent: false, via: null, error: 'No SMTP server is configured.' };
    const match = String(text).match(/\b(\d{6})\b/);
    sentEmails.push({ to, subject, code: match ? match[1] : null });
    return { sent: true, via: 'PLATFORM', messageId: 'test-msg-id' };
  };

  await sequelize.sync();
  org = await Organization.create({ code: 'MFA1', name: 'MFA Bank' });
  const post = await PostCadre.create({ organizationId: org.id, code: 'CLERK', name: 'Clerk' });
  const emp = await Employee.create({
    organizationId: org.id,
    empCode: 'M100',
    name: 'Meera',
    doj: '2023-01-01',
    postCadreId: post.id,
    status: 'ACTIVE',
  });

  const pwHash = await hashPassword('SecretPass123!');
  orgUser = await User.create({
    organizationId: org.id,
    employeeId: emp.id,
    email: 'meera@mfa.invalid',
    name: 'Meera',
    role: 'ORG_ADMIN',
    passwordHash: pwHash,
    mustChangePassword: false,
  });

  superAdmin = await User.create({
    organizationId: null,
    email: 'platform@mfa.invalid',
    name: 'Platform Admin',
    role: 'SUPER_ADMIN',
    passwordHash: pwHash,
    mustChangePassword: false,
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
  mailer.resolve = origResolve;
  mailer.sendMail = origSendMail;
  if (server) await new Promise(resolve => server.close(resolve));
  await sequelize.close();
});

test('enforces TOTP setup at login when neither TOTP nor SMTP is configured', async () => {
  smtpEnabled = false;
  const loginRes = await call('/auth/login', {
    method: 'POST',
    body: { orgCode: org.code, email: orgUser.email, password: 'SecretPass123!' },
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.mfaRequired, true);
  assert.equal(loginRes.body.mfaSetupRequired, true);
  assert.equal(loginRes.body.token, undefined);

  const setupRes = await call('/auth/mfa/setup-challenge', {
    method: 'POST',
    body: { mfaToken: loginRes.body.mfaToken },
  });
  assert.equal(setupRes.status, 200);
  assert.ok(setupRes.body.data.secret);
  assert.ok(setupRes.body.data.qrCodeDataUrl.startsWith('data:image/'));

  const totpCode = authenticator.generate(setupRes.body.data.secret);
  const confirmRes = await call('/auth/mfa/confirm-challenge', {
    method: 'POST',
    body: { mfaToken: loginRes.body.mfaToken, secret: setupRes.body.data.secret, code: totpCode },
  });
  assert.equal(confirmRes.status, 200);
  assert.ok(confirmRes.body.token);

  await orgUser.reload();
  assert.equal(orgUser.mfaEnabled, true);
  assert.equal(orgUser.mfaMethod, 'TOTP');
});

test('enforces Email OTP for platform administration when SMTP is configured', async () => {
  smtpEnabled = true;
  sentEmails.length = 0;

  const loginRes = await call('/auth/login', {
    method: 'POST',
    body: { email: superAdmin.email, password: 'SecretPass123!' },
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.mfaRequired, true);
  assert.equal(loginRes.body.mfaSetupRequired, false);
  assert.equal(loginRes.body.defaultMethod, 'EMAIL');
  assert.equal(loginRes.body.emailSent, true);
  assert.equal(sentEmails.length, 1);

  const bad = await call('/auth/mfa/verify-login', {
    method: 'POST',
    body: { mfaToken: loginRes.body.mfaToken, code: '000000', method: 'EMAIL' },
  });
  assert.equal(bad.status, 401);

  const good = await call('/auth/mfa/verify-login', {
    method: 'POST',
    body: { mfaToken: loginRes.body.mfaToken, code: sentEmails[0].code, method: 'EMAIL' },
  });
  assert.equal(good.status, 200);
  assert.ok(good.body.token);
  assert.equal(good.body.user.role, 'SUPER_ADMIN');
  assert.equal(good.body.user.mfaEnforced, true);
});

test('user with TOTP can also request Email OTP, switch preferred method, and fallback on TOTP removal', async () => {
  smtpEnabled = true;
  sentEmails.length = 0;

  const loginRes = await call('/auth/login', {
    method: 'POST',
    body: { orgCode: org.code, email: orgUser.email, password: 'SecretPass123!' },
  });
  assert.equal(loginRes.status, 200);
  assert.deepEqual(loginRes.body.methods, ['TOTP', 'EMAIL']);
  assert.equal(loginRes.body.defaultMethod, 'TOTP');

  const sendRes = await call('/auth/mfa/send-email-code', {
    method: 'POST',
    body: { mfaToken: loginRes.body.mfaToken },
  });
  assert.equal(sendRes.status, 200);
  assert.equal(sentEmails.length, 1);

  const verifyEmail = await call('/auth/mfa/verify-login', {
    method: 'POST',
    body: { mfaToken: loginRes.body.mfaToken, code: sentEmails[0].code, method: 'EMAIL' },
  });
  assert.equal(verifyEmail.status, 200);
  const sessionToken = verifyEmail.body.token;
  assert.ok(sessionToken);

  const switchRes = await call('/auth/mfa/method', {
    token: sessionToken,
    method: 'POST',
    body: { method: 'EMAIL' },
  });
  assert.equal(switchRes.status, 200);
  assert.equal(switchRes.body.data.mfaMethod, 'EMAIL');

  // Removing TOTP falls back to EMAIL when SMTP is configured
  const disableWithSmtp = await call('/auth/mfa/disable', {
    token: sessionToken,
    method: 'POST',
    body: { password: 'SecretPass123!' },
  });
  assert.equal(disableWithSmtp.status, 200);
  await orgUser.reload();
  assert.equal(orgUser.mfaEnabled, false);
  assert.equal(orgUser.mfaMethod, 'EMAIL');

  // Cannot remove TOTP when SMTP is unavailable and 2MFA is enforced
  smtpEnabled = false;
  const blockedDisable = await call('/auth/mfa/disable', {
    token: sessionToken,
    method: 'POST',
    body: { password: 'SecretPass123!' },
  });
  assert.equal(blockedDisable.status, 400);
});

test('Super Admin disabling mfa feature for an organisation bypasses 2MFA for its users while keeping platform admin 2MFA enforced', async () => {
  const orgFeatures = require('../src/services/orgFeatures');
  await orgFeatures.setFeatures(org.id, [{ code: 'mfa', enabled: false }], superAdmin.id);

  const orgLogin = await call('/auth/login', {
    method: 'POST',
    body: { orgCode: org.code, email: orgUser.email, password: 'SecretPass123!' },
  });
  assert.equal(orgLogin.status, 200);
  assert.equal(orgLogin.body.mfaRequired, undefined);
  assert.ok(orgLogin.body.token);

  smtpEnabled = true;
  const adminLogin = await call('/auth/login', {
    method: 'POST',
    body: { email: superAdmin.email, password: 'SecretPass123!' },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.mfaRequired, true);
});

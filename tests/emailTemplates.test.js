'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const templates = require('../src/services/emailTemplates');

test('welcomeEmail renders distinct Platform Provider and Organisation branding', () => {
  const platformMail = templates.welcomeEmail({
    name: 'Ameen',
    email: 'ameen@banihaltechnologies.com',
    tempPassword: 'Temp!Password1',
    loginUrl: 'https://seva.banihal.in/',
    orgName: null,
  });
  assert.match(platformMail.subject, /Platform Admin/);
  assert.match(platformMail.html, /Platform Administration/);
  assert.match(platformMail.html, /#d9eeeb/);
  assert.match(platformMail.html, /Temp!Password1/);
  assert.match(platformMail.text, /Temp!Password1/);

  const orgMail = templates.welcomeEmail({
    name: 'Meera',
    email: 'meera@manjeri.in',
    tempPassword: 'Temp!Password2',
    loginUrl: 'https://seva.banihal.in/o/MANJERI',
    orgName: 'Manjeri Co-Op Urban Bank Ltd',
    brandColor: '#1a5632',
  });
  assert.match(orgMail.subject, /Manjeri Co-Op Urban Bank Ltd/);
  assert.match(orgMail.html, /HR &amp; Employee Portal/);
  assert.match(orgMail.html, /#f7ecda/);
  assert.match(orgMail.html, /#1a5632/);
  assert.match(orgMail.html, /Powered by Seva/);
});

test('resetEmail enforces 5-minute copy in both text and HTML', () => {
  const msg = templates.resetEmail({
    name: 'Ameen',
    resetUrl: 'https://seva.banihal.in/#/reset-password?token=abc',
    orgName: null,
  });
  assert.match(msg.text, /5 minutes/);
  assert.match(msg.html, /5 minutes/);
  assert.match(msg.html, /Reset Password/);
});

test('mfaOtpEmail renders 6-digit code and scope header', () => {
  const msg = templates.mfaOtpEmail({
    name: 'Ameen',
    code: '482910',
    orgName: 'Manjeri Co-Op Urban Bank Ltd',
  });
  assert.match(msg.subject, /Manjeri Co-Op Urban Bank Ltd/);
  assert.match(msg.text, /482910/);
  assert.match(msg.html, /482910/);
  assert.match(msg.html, /10 minutes/);
});

test('payslipEmail renders structured summary and escapes XSS', () => {
  const msg = templates.payslipEmail({
    employeeName: '<script>alert(1)</script>',
    empCode: 'EMP001',
    postName: 'Senior Clerk',
    periodLabel: 'December 2026',
    netPayFormatted: '₹45,000',
    orgName: 'Manjeri Bank',
  });
  assert.equal(msg.html.includes('<script>'), false);
  assert.match(msg.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(msg.html, /December 2026/);
  assert.match(msg.html, /₹45,000/);
  assert.match(msg.text, /₹45,000/);
});

test('smtpTestEmail renders server details and rejects invalid hex brandColor', () => {
  const msg = templates.smtpTestEmail({
    host: 'smtp.office365.com',
    port: 587,
    security: 'STARTTLS',
    fromEmail: 'noreply@banihal.in',
    orgName: 'Manjeri Bank',
    brandColor: 'red;position:fixed',
  });
  assert.equal(msg.html.includes('position:fixed'), false);
  assert.match(msg.html, /#176257/);
  assert.match(msg.html, /smtp\.office365\.com:587 \(STARTTLS\)/);
});

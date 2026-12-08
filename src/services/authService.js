'use strict';

const crypto = require('crypto');
const secretBox = require('./secretBox');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { authenticator } = require('otplib');
const QRCode = require('qrcode');

authenticator.options = { window: 2 };

const JWT_EXPIRY = process.env.JWT_EXPIRY || '12h';
const MFA_CHALLENGE_EXPIRY = '5m';
const MFA_ISSUER = 'Seva';

function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET is not set. Set it in your environment before starting the app — auth cannot run without it.'
    );
  }
  return secret;
}

async function hashPassword(plain) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(plain, salt);
}

async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

/** Generates a random, human-typeable temporary password (for admin-created accounts). */
function generateTempPassword() {
  // crypto.randomInt, not Math.random — these are real credentials.
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 12; i++) {
    out += chars[crypto.randomInt(chars.length)];
  }
  return out;
}

/**
 * `typ` distinguishes a normal 12h session token from the narrow, 5-minute
 * MFA challenge token issued mid-login (see signMfaChallengeToken). Without
 * this, a leaked challenge token could be replayed as a full Bearer token
 * before its short expiry, since JWTs are otherwise self-contained.
 * verifyToken() below rejects anything that isn't 'access'; tokens issued
 * before this field existed have no `typ` at all and are treated as
 * 'access' for a smooth transition (they carry the normal 12h expiry
 * anyway, so the gap closes itself).
 */
function signToken(user, options = {}) {
  const payload = {
    sub: user.id,
    role: user.role,
    organizationId: user.organizationId,
    av: user.accessVersion ?? 0,
    typ: 'access',
  };
  if (options && options.dpdpPending) {
    payload.dpdpPending = true;
  }
  return jwt.sign(payload, getSecret(), { expiresIn: JWT_EXPIRY });
}

function signDeviceAccessToken(user, deviceId) {
  return jwt.sign({ sub: user.id, role: user.role, organizationId: user.organizationId, av: user.accessVersion ?? 0, deviceId, typ: 'access' }, getSecret(), { expiresIn: '15m' });
}

async function hasActiveEmployeeLink(user, transaction) {
  if (!user || user.status !== 'ACTIVE' || user.mustChangePassword || !user.employeeId || !user.organizationId) return false;
  const { Employee, User } = require('../models');
  const employee = await Employee.findOne({ where: { id: user.employeeId, organizationId: user.organizationId, status: 'ACTIVE' }, transaction });
  return Boolean(employee) && await User.count({ where: { employeeId: user.employeeId, organizationId: user.organizationId, status: 'ACTIVE' }, transaction }) === 1;
}

function signDeviceRefreshToken(user, deviceId, rotation) {
  return jwt.sign({ sub: user.id, deviceId, rotation, typ: 'device_refresh', jti: crypto.randomBytes(16).toString('hex') }, getSecret(), { expiresIn: '30d' });
}

function verifyDeviceRefreshToken(token) {
  const payload = jwt.verify(token, getSecret());
  if (payload.typ !== 'device_refresh' || !Number.isInteger(payload.deviceId) || !Number.isInteger(payload.rotation)) throw new Error('Invalid device refresh token');
  return payload;
}

function verifyToken(token) {
  const payload = jwt.verify(token, getSecret());
  if (payload.typ && payload.typ !== 'access') {
    throw new Error('Not an access token');
  }
  return payload;
}

/**
 * Issued after a correct password when the account has MFA enabled.
 * Deliberately narrow: 5 minutes, single-purpose (typ: 'mfa_challenge'),
 * and rejected outright by the normal `authenticate` middleware — it can
 * only be redeemed at POST /auth/mfa/verify-login, and only for the same
 * user id it was issued for.
 */
function signMfaChallengeToken(user) {
  return jwt.sign({ sub: user.id, typ: 'mfa_challenge' }, getSecret(), { expiresIn: MFA_CHALLENGE_EXPIRY });
}

function verifyMfaChallengeToken(token) {
  const payload = jwt.verify(token, getSecret());
  if (payload.typ !== 'mfa_challenge') {
    throw new Error('Not an MFA challenge token');
  }
  return payload;
}

// ---------------------------------------------------------------------- MFA
//
// TOTP secrets are encrypted at rest (AES-256-GCM via services/secretBox)
// rather than stored as plain base32 — if the database ever leaks, a
// plaintext secret is as good as no MFA at all. This is symmetric
// encryption, not hashing: the server has to read the secret back on every
// code check, so it can't be a one-way hash.

function encryptMfaSecret(plainSecret) {
  return secretBox.encrypt(plainSecret);
}

function decryptMfaSecret(stored) {
  return secretBox.decrypt(stored);
}

/** Generates a fresh base32 TOTP secret. Not persisted until confirmed. */
function generateMfaSecret() {
  return authenticator.generateSecret();
}

/** otpauth:// URI an authenticator app scans/imports. */
function mfaKeyUri(email, secret) {
  return authenticator.keyuri(email, MFA_ISSUER, secret);
}

async function mfaQrCodeDataUrl(otpauthUrl) {
  return QRCode.toDataURL(otpauthUrl, { width: 240, margin: 1 });
}

/** Checks a 6-digit code against a *plaintext* secret (caller decrypts first). */
function verifyMfaCode(code, plainSecret) {
  try {
    return authenticator.check(String(code).trim(), plainSecret);
  } catch (err) {
    return false;
  }
}

function generateEmailOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashEmailOtp(code) {
  return crypto.createHash('sha256').update(String(code || '').trim()).digest('hex');
}

function verifyEmailOtpHash(code, storedHash) {
  if (!storedHash || !code) return false;
  const candidate = Buffer.from(hashEmailOtp(code), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateTempPassword,
  signToken,
  signDeviceAccessToken,
  signDeviceRefreshToken,
  hasActiveEmployeeLink,
  verifyDeviceRefreshToken,
  verifyToken,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
  encryptMfaSecret,
  decryptMfaSecret,
  generateMfaSecret,
  mfaKeyUri,
  mfaQrCodeDataUrl,
  verifyMfaCode,
  generateEmailOtp,
  hashEmailOtp,
  verifyEmailOtpHash,
};

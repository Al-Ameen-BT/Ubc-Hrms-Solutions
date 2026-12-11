'use strict';

/**
 * Outgoing email. Which SMTP server is used:
 *   - mail concerning a bank → that bank's own SMTP if it has one enabled,
 *     otherwise the platform SMTP;
 *   - platform mail (Super Admin accounts) → the platform SMTP.
 * If neither is configured, sending is skipped and the caller is told so —
 * nothing in the app *depends* on mail being set up (temporary passwords
 * are always shown on screen too).
 */

const nodemailer = require('nodemailer');
const { SmtpConfig, Organization } = require('../models');
const secretBox = require('./secretBox');
const { getPlatformSettings } = require('./settings');
const emailTemplates = require('./emailTemplates');

async function getConfigRow(organizationId) {
  return SmtpConfig.findOne({ where: { organizationId: organizationId || null }, order: [['id', 'ASC']] });
}

async function getOrCreateConfigRow(organizationId) {
  const row = await getConfigRow(organizationId);
  if (row) return row;
  return SmtpConfig.create({ organizationId: organizationId || null });
}

function isUsable(row) {
  return !!(row && row.enabled && row.host && row.fromEmail);
}

/** API-safe view: the password is never returned, only whether one is set. */
function publicView(row) {
  if (!row) {
    return { enabled: false, host: '', port: 587, security: 'STARTTLS', username: '', hasPassword: false, fromName: '', fromEmail: '', replyTo: '', lastTestAt: null, lastTestOk: null, lastTestMessage: null };
  }
  return {
    enabled: !!row.enabled,
    host: row.host || '',
    port: row.port || 587,
    security: row.security,
    username: row.username || '',
    hasPassword: !!row.passwordEnc,
    fromName: row.fromName || '',
    fromEmail: row.fromEmail || '',
    replyTo: row.replyTo || '',
    lastTestAt: row.lastTestAt,
    lastTestOk: row.lastTestOk,
    lastTestMessage: row.lastTestMessage,
  };
}

class SmtpInputError extends Error { constructor(m) { super(m); this.status = 400; } }

/** Applies a PUT body to the config row. Password: set if non-empty, cleared if clearPassword, else kept. */
async function updateConfig(organizationId, body) {
  const b = body || {};
  const row = await getOrCreateConfigRow(organizationId);
  if (b.security !== undefined && !['SSL', 'STARTTLS', 'NONE'].includes(b.security)) {
    throw new SmtpInputError("security must be 'SSL', 'STARTTLS' or 'NONE'");
  }
  if (b.port !== undefined && b.port !== '' && b.port !== null) {
    const p = Number(b.port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw new SmtpInputError('port must be 1–65535');
    row.port = p;
  }
  const emailish = (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  if (b.fromEmail !== undefined && !emailish(b.fromEmail)) throw new SmtpInputError('From address is not a valid email');
  if (b.replyTo !== undefined && !emailish(b.replyTo)) throw new SmtpInputError('Reply-to is not a valid email');

  for (const k of ['host', 'username', 'fromName', 'fromEmail', 'replyTo']) {
    if (b[k] !== undefined) row[k] = String(b[k] || '').trim() || null;
  }
  if (b.security !== undefined) row.security = b.security;
  if (b.enabled !== undefined) row.enabled = !!b.enabled;
  if (b.clearPassword) row.passwordEnc = null;
  else if (b.password) row.passwordEnc = secretBox.encrypt(b.password);

  if (row.enabled && (!row.host || !row.fromEmail)) {
    throw new SmtpInputError('To enable SMTP, the server host and From address are required.');
  }
  await row.save();
  return row;
}

function transportFor(row) {
  let password = null;
  if (row.passwordEnc) {
    try { password = secretBox.decrypt(row.passwordEnc); } catch (e) {
      throw new Error('Stored SMTP password could not be decrypted (was JWT_SECRET changed?). Re-enter the password.');
    }
  }
  return nodemailer.createTransport({
    host: row.host,
    port: row.port || (row.security === 'SSL' ? 465 : 587),
    secure: row.security === 'SSL',
    requireTLS: row.security === 'STARTTLS',
    ignoreTLS: row.security === 'NONE',
    auth: row.username ? { user: row.username, pass: password || '' } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

function fromHeader(row, fallbackName) {
  const name = (row.fromName || fallbackName || '').replace(/"/g, '');
  return name ? `"${name}" <${row.fromEmail}>` : row.fromEmail;
}

/** Picks the SMTP row to use for mail concerning `organizationId` (null = platform). */
async function resolve(organizationId) {
  if (organizationId) {
    const own = await getConfigRow(organizationId);
    if (isUsable(own)) return { row: own, via: 'ORGANISATION' };
  }
  const platform = await getConfigRow(null);
  if (isUsable(platform)) return { row: platform, via: 'PLATFORM' };
  return null;
}

/**
 * Sends a message. Never throws — returns { sent, via, error } so callers
 * can report "user created, but the welcome email failed" instead of
 * failing the whole action.
 */
async function sendMail({ organizationId, to, subject, text, html, attachments }) {
  try {
    const chosen = await resolve(organizationId);
    if (!chosen) return { sent: false, via: null, error: 'No SMTP server is configured.' };
    const settings = await getPlatformSettings();
    let senderName = settings.platformName;
    if (chosen.via === 'ORGANISATION') {
      const org = await Organization.findByPk(organizationId, { attributes: ['name', 'shortName'] });
      if (org) senderName = org.shortName || org.name;
    }
    const info = await transportFor(chosen.row).sendMail({
      from: fromHeader(chosen.row, senderName),
      replyTo: chosen.row.replyTo || undefined,
      to, subject, text, html, attachments,
    });
    return { sent: true, via: chosen.via, messageId: info.messageId };
  } catch (err) {
    console.error(`[mail] send to ${to} failed: ${err.message}`);
    return { sent: false, via: null, error: err.message };
  }
}

/** Sends a test message through exactly this scope's saved settings and records the outcome. */
async function testConfig(organizationId, to) {
  const row = await getConfigRow(organizationId);
  if (!row || !row.host || !row.fromEmail) {
    return { ok: false, message: 'Save a host and From address first.' };
  }
  let ok = false;
  let message;
  try {
    const t = transportFor(row);
    await t.verify();
    const settings = await getPlatformSettings();
    let org = null;
    if (organizationId) {
      org = await Organization.findByPk(organizationId, { attributes: ['name', 'shortName', 'brandPalette'] });
    }
    const msg = emailTemplates.smtpTestEmail({
      host: row.host,
      port: row.port,
      security: row.security,
      fromEmail: row.fromEmail,
      orgName: org ? (org.shortName || org.name) : null,
      brandColor: org?.brandPalette?.primary,
      platformName: settings.platformName,
    });
    await t.sendMail({
      from: fromHeader(row, org ? (org.shortName || org.name) : settings.platformName),
      replyTo: row.replyTo || undefined,
      to,
      ...msg,
    });
    ok = true;
    message = `Test message sent to ${to}.`;
  } catch (err) {
    message = err.message.slice(0, 480);
  }
  row.lastTestAt = new Date();
  row.lastTestOk = ok;
  row.lastTestMessage = message;
  await row.save();
  return { ok, message };
}

module.exports = {
  getConfigRow,
  updateConfig,
  publicView,
  testConfig,
  sendMail,
  resolve,
  ...emailTemplates,
  SmtpInputError,
};

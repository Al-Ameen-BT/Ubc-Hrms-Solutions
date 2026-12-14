'use strict';

/**
 * Super Admin platform routes — /api/v1/admin/*. Every route requires SUPER_ADMIN.
 *
 *   Organisations   onboarding, profile, licence (plan, dates, seat limits),
 *                   suspend/reactivate, logo, first Org Admin
 *   Platform users  other Super Admin accounts
 *   Settings        platform name/contacts, Banihal logo + favicon, SMTP
 *   Audit           the platform-wide audit trail
 *
 * There is deliberately no self-service signup: a new UCB client is
 * onboarded by a Super Admin creating the organisation and its first Org
 * Admin; that Org Admin then manages their own bank's users.
 */

const express = require('express');
const { Op, fn, col, where: sqlWhere } = require('sequelize');
const { Organization, User, AuditLog, PostCadre, OrganizationRole, OrganizationRolePermission, PayScale, PayStage, PayRevision, BankRuleCatalogue, sequelize } = require('../models');
const { expandScaleExpression } = require('../services/payScaleExpr');
const { PERMISSIONS, ROLE_TEMPLATES } = require('../services/permissionCatalog');
const { authenticate, requireRole } = require('../middleware/auth');
const { licenseSummary, todayIST, daysBetween } = require('../services/orgAccess');
const license = require('../services/license');
const brand = require('../services/brandAssets');
const mailer = require('../services/mailer');
const { getPlatformSettings } = require('../services/settings');
const { audit, auditPage } = require('../services/audit');
const auditRetention = require('../services/auditRetention');
const users = require('../services/userAdmin');
const orgFields = require('../services/orgFields');
const orgDomains = require('../services/orgDomains');
const payScaleLibrary = require('../services/payScaleLibrary');
const payScaleRevision = require('../services/payScaleRevision');
const { applyPublishedCatalogue } = require('../services/catalogueAdoption');
const { parseCsv, toCsv } = require('../services/csv');
const orgFeatures = require('../services/orgFeatures');
const { bootstrapOrganizationAccess } = require('../services/accessBootstrap');

const router = express.Router();
router.use(authenticate, requireRole('SUPER_ADMIN'));

const { publicUser, sendError } = users;

async function orgView(org, req) {
  const [usage, logo, cnameTarget] = await Promise.all([license.usage(org.id), brand.info(org.id, 'LOGO'), orgDomains.cnameTargetFor(req)]);
  return {
    ...org.toJSON(),
    bankClassLabel: payScaleLibrary.BANK_CLASS_LABELS[org.bankClass] || null,
    license: licenseSummary(org),
    usage,
    logo,
    cnameTarget,
    loginUrl: org.customDomain ? `https://${org.customDomain}/` : null,
  };
}

/**
 * A bank's custom domain must be unique and must not be the application's own
 * host. Returns a { status, message } to send back, or null when it's fine.
 */
async function domainConflict(domain, excludeOrgId, req) {
  if (!domain) return null;
  if (await orgDomains.isReservedHost(domain, req)) {
    return { status: 409, message: `${domain} is this application's own address and cannot be used as a bank's domain.` };
  }
  const clash = await Organization.findOne({ where: { customDomain: domain } });
  if (clash && Number(clash.id) !== Number(excludeOrgId)) {
    return { status: 409, message: `Custom domain ${domain} is already used by another organisation.` };
  }
  return null;
}

/** The exact DNS record a client must create, for their onboarding checklist. */
async function domainInstructions(org, req) {
  const target = await orgDomains.cnameTargetFor(req);
  return {
    domain: org.customDomain || null,
    recordType: 'CNAME',
    host: org.customDomain || null,
    value: target,
    verifiedAt: org.customDomainVerifiedAt || null,
    note: target
      ? `Create a CNAME record for ${org.customDomain || 'your subdomain'} pointing to ${target}.`
      : 'This application has no public base URL configured yet — set it under Platform Settings before pointing a domain here.',
  };
}

// ------------------------------------------------------------ dashboard

router.get('/dashboard', async (req, res) => {
  try {
    const now = Date.now();
    const oneDayAgo = new Date(now - 86400000);
    const sevenDaysAgo = new Date(now - 7 * 86400000);
    const thirtyDaysAgo = new Date(now - 30 * 86400000);
    const today = todayIST();

    // Real DB connectivity & latency check
    const dbStart = Date.now();
    let dbOk = false;
    try {
      await sequelize.authenticate();
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const dbLatencyMs = Date.now() - dbStart;

    const [orgs, orgUsers, platformUsers, platformSmtp, failedLogs30d, recentPlatformAudit] = await Promise.all([
      Organization.findAll({ order: [['id', 'ASC']] }),
      User.count({ where: { organizationId: { [Op.ne]: null }, status: 'ACTIVE' } }),
      User.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } }),
      mailer.getConfigRow(null),
      AuditLog.findAll({
        where: { action: 'auth.login.failed', createdAt: { [Op.gte]: thirtyDaysAgo } },
        order: [['createdAt', 'DESC']],
        limit: 500,
      }),
      AuditLog.findAll({
        where: { organizationId: null, action: { [Op.ne]: 'auth.login.failed' } },
        order: [['createdAt', 'DESC']],
        limit: 8,
      }),
    ]);

    let active = 0; let suspended = 0; let expired = 0; let expiringSoon = 0; let trial = 0; let pendingActivation = 0;
    const failed24hByOrg = new Map();
    const ips24h = new Set();
    let failedLogins24h = 0;
    let failedLogins7d = 0;
    let platformAdminFailed24h = 0;

    // 7-day trend buckets (YYYY-MM-DD in IST)
    const trendMap = new Map();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now - i * 86400000);
      const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
      trendMap.set(key, 0);
    }

    for (const log of failedLogs30d) {
      const ts = new Date(log.createdAt);
      if (ts >= sevenDaysAgo) {
        failedLogins7d += 1;
        const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(ts);
        if (trendMap.has(dayKey)) trendMap.set(dayKey, trendMap.get(dayKey) + 1);
      }
      if (ts >= oneDayAgo) {
        failedLogins24h += 1;
        if (log.ip) ips24h.add(log.ip);
        if (log.organizationId == null) {
          platformAdminFailed24h += 1;
        } else {
          const oid = Number(log.organizationId);
          failed24hByOrg.set(oid, (failed24hByOrg.get(oid) || 0) + 1);
        }
      }
    }

    const orgMatrix = await Promise.all(orgs.map(async (o) => {
      const [usage, smtpRow, lastLog] = await Promise.all([
        license.usage(o.id),
        mailer.getConfigRow(o.id),
        AuditLog.findOne({ where: { organizationId: o.id }, order: [['createdAt', 'DESC']], attributes: ['createdAt'] }),
      ]);
      const lic = licenseSummary(o);
      const daysLeft = o.licenseExpiresAt ? daysBetween(today, String(o.licenseExpiresAt)) : null;

      if (o.status !== 'ACTIVE') suspended += 1;
      else if (lic.state === 'ORG_LICENSE_EXPIRED') expired += 1;
      else {
        active += 1;
        if (o.licensePlan === 'TRIAL') trial += 1;
        if ((usage?.users || 0) === 0) pendingActivation += 1;
        if (daysLeft != null && daysLeft <= 30) expiringSoon += 1;
      }

      const smtpConfigured = !!(smtpRow && smtpRow.enabled && smtpRow.host);
      const smtpStatus = !smtpConfigured ? 'NOT_CONFIGURED' : (smtpRow.lastTestOk === false ? 'DEGRADED' : 'HEALTHY');

      return {
        id: o.id,
        name: o.name,
        code: o.code,
        bankClass: o.bankClass,
        bankClassLabel: payScaleLibrary.BANK_CLASS_LABELS[o.bankClass] || o.bankClass || null,
        status: o.status,
        licenseState: lic.state,
        licensePlan: o.licensePlan || null,
        licenseExpiresAt: o.licenseExpiresAt || null,
        daysLeft,
        usersCount: usage?.users ?? 0,
        maxUsers: o.maxUsers ?? null,
        employeesCount: usage?.employees ?? 0,
        maxEmployees: o.maxEmployees ?? null,
        smtpStatus,
        customDomain: o.customDomain || null,
        customDomainVerified: Boolean(o.customDomainVerifiedAt),
        failedLogins24h: failed24hByOrg.get(Number(o.id)) || 0,
        lastActivityAt: lastLog?.createdAt || null,
      };
    }));

    const orgLookup = new Map(orgs.map((o) => [Number(o.id), o]));
    const affectedOrganizations = Array.from(failed24hByOrg.entries()).map(([orgId, count]) => {
      const o = orgLookup.get(orgId);
      return { organizationId: orgId, name: o?.name || `Org #${orgId}`, code: o?.code || '—', count };
    }).sort((a, b) => b.count - a.count);

    const recentFailures = failedLogs30d.slice(0, 10).map((log) => {
      const o = log.organizationId ? orgLookup.get(Number(log.organizationId)) : null;
      return {
        id: log.id,
        organizationId: log.organizationId,
        organizationName: o?.name || (log.organizationId == null ? 'Platform Admin' : `Org #${log.organizationId}`),
        actorEmail: log.actorEmail || log.details?.email || 'Unknown',
        ip: log.ip || '—',
        createdAt: log.createdAt,
      };
    });

    const platformSmtpConfigured = !!(platformSmtp && platformSmtp.enabled && platformSmtp.host && platformSmtp.fromEmail);

    res.json({
      data: {
        checkedAt: new Date().toISOString(),
        organisations: { total: orgs.length, active, suspended, expired, expiringSoon, trial, pendingActivation },
        orgUsers,
        platformUsers,
        failedLogins24h,
        security: {
          failed24h: failedLogins24h,
          failed7d: failedLogins7d,
          failed30d: failedLogs30d.length,
          platformAdminFailed24h,
          distinctIps24h: ips24h.size,
          affectedOrganizations,
          trend7d: Array.from(trendMap.entries()).map(([date, count]) => ({ date, count })),
          recentFailures,
        },
        systemHealth: {
          backend: { status: 'HEALTHY', uptimeSeconds: Math.floor(process.uptime()) },
          database: { status: dbOk ? 'HEALTHY' : 'CRITICAL', latencyMs: dbLatencyMs },
          platformSmtp: { status: platformSmtpConfigured ? (platformSmtp.lastTestOk === false ? 'DEGRADED' : 'HEALTHY') : 'UNKNOWN' },
          backgroundWorkers: { status: 'UNKNOWN', note: 'Telemetry not verified' },
          backups: { status: 'UNKNOWN', note: 'Telemetry not verified' },
          storage: { status: 'UNKNOWN', note: 'Telemetry not verified' },
        },
        orgMatrix,
        recentActivity: recentPlatformAudit.map((a) => ({
          id: a.id,
          action: a.action,
          actorEmail: a.actorEmail || 'System',
          targetType: a.targetType,
          targetId: a.targetId,
          createdAt: a.createdAt,
        })),
      },
    });
  } catch (err) { sendError(res, err); }
});

// -------------------------------------------------------- organisations

router.get('/organizations', async (req, res) => {
  try {
    const rows = await Organization.findAll({ order: [['id', 'ASC']] });
    res.json({ data: await Promise.all(rows.map((o) => orgView(o, req))) });
  } catch (err) { sendError(res, err); }
});

router.get('/organizations/:id', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    const [list, smtpRow] = await Promise.all([
      User.findAll({ where: { organizationId: org.id }, order: [['id', 'ASC']] }),
      mailer.getConfigRow(org.id),
    ]);
    res.json({
      data: {
        organization: await orgView(org, req),
        domain: await domainInstructions(org, req),
        users: list.map(publicUser),
        smtp: { configured: !!(smtpRow && smtpRow.enabled && smtpRow.host), lastTestOk: smtpRow ? smtpRow.lastTestOk : null },
      },
    });
  } catch (err) { sendError(res, err); }
});

// GET — the 6 Kerala UCB licensing classes, for the onboarding form's picker
router.get('/bank-classes', (req, res) => {
  res.json({ data: payScaleLibrary.BANK_CLASS_LIST });
});

// -------------------------------------------------- pay scale revisions
// A Super Admin applying a Government pay-scale revision to one
// organisation at a time: download a CSV pre-filled with that org's
const PAY_SCALE_COLUMNS = [
  { key: 'postCode', label: 'Post Code *' },
  { key: 'postName', label: 'Post Name / Cadre' },
  { key: 'currentScaleCode', label: 'Current Scale Code' },
  { key: 'currentScaleExpression', label: 'Current Scale Expression' },
  { key: 'payableDays', label: 'Payable Days' },
  { key: 'monthDays', label: 'Month Days' },
  { key: 'newScaleExpression', label: 'New Scale Expression *' },
];

router.get('/organizations/:id/pay-scale-template.csv', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    const rows = await payScaleRevision.templateRows(org.id);
    const csvContent = toCsv(rows, PAY_SCALE_COLUMNS, {
      title: (org && org.name) || 'Urban Co-operative Bank Ltd.',
      subtitle: 'PAY SCALE REVISION & BULK CADRE FIXATION TEMPLATE',
      meta: [
        `Organisation: ${org.name} (${org.code})`,
        `Active Posts: ${rows.length}`,
        `Exported On: ${new Date().toISOString().slice(0, 10)}`,
      ],
      instructions: [
        'Post Code and Post Name are reference columns — do NOT alter Post Code.',
        'Enter the new pay scale expression in \'New Scale Expression *\' (format: START-INC/COUNT-STAGE-INC/COUNT-...-END).',
        'Payable Days and Month Days can be left blank to retain existing organisation defaults (e.g. 30).',
        'Leave \'New Scale Expression\' blank for any post cadre whose pay scale is NOT changing.',
        'Lines starting with "#" are informational comments and are automatically ignored during upload.',
      ],
      includeBom: true,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pay-scale-template-${org.code}.csv"`);
    res.send(csvContent);
  } catch (err) { sendError(res, err); }
});

router.post('/organizations/:id/pay-scales/bulk-apply', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    const b = req.body || {};
    const csvText = b.csv;
    if (!csvText || !String(csvText).trim()) return res.status(400).json({ status: 'error', message: 'No CSV content provided.' });
    const rows = parseCsv(csvText);
    if (!rows.length) return res.status(400).json({ status: 'error', message: 'CSV has no data rows.' });
    const result = await payScaleRevision.applyRevision({
      organizationId: org.id, revisionName: b.revisionName, effectiveDate: b.effectiveDate, description: b.description, rows,
    });
    await audit(req, 'payscale.revision.bulk_apply', {
      organizationId: org.id, targetType: 'pay_revision', targetId: result.revision.id,
      details: { revisionName: result.revision.name, applied: result.applied.length },
    });
    res.status(201).json({ data: { revision: result.revision, applied: result.applied } });
  } catch (err) { res.status(err.status || 400).json({ status: 'error', message: err.message }); }
});

// POST — onboard a new UCB tenant (profile + licence in one step). The bank
// class is required; verified pay rules are adopted separately.
router.post('/organizations', async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ status: 'error', message: 'Registered name is required' });
    if (!b.bankClass) return res.status(400).json({ status: 'error', message: 'Bank class is required — choose one of the 6 Kerala UCB licensing classes' });
    const code = orgFields.normaliseCode(b.code);
    const clash = await Organization.findOne({ where: sqlWhere(fn('upper', col('code')), code) });
    if (clash) return res.status(409).json({ status: 'error', message: `Organisation code ${code} is already in use` });
    const fields = orgFields.superAdminFields(b);
    if (fields.customDomain) {
      const conflict = await domainConflict(fields.customDomain, null, req);
      if (conflict) return res.status(conflict.status).json({ status: 'error', message: conflict.message });
    }
    orgFields.checkDateOrder(Organization.build({ ...fields, code }));
    const org = await sequelize.transaction(async transaction => {
      const created = await Organization.create({ ...fields, code, status: 'ACTIVE', requiresCatalogueAdoption: true }, { transaction });
      await PostCadre.create({ organizationId: created.id, code: 'UNASSIGNED', name: 'Unassigned (pending bank rules)' }, { transaction });
      return created;
    });
    await audit(req, 'org.create', { organizationId: org.id, targetType: 'organization', targetId: org.id, details: { code, name: org.name, bankClass: org.bankClass, ...pickLicense(org) } });
    res.status(201).json({ data: await orgView(org, req) });
  } catch (err) { sendError(res, err); }
});

function pickLicense(o) {
  return {
    status: o.status, licensePlan: o.licensePlan, licenseStartsAt: o.licenseStartsAt,
    licenseExpiresAt: o.licenseExpiresAt, maxUsers: o.maxUsers, maxEmployees: o.maxEmployees,
  };
}

/**
 * PUT — profile and the "licence & access" controls: suspend/reactivate
 * (status), plan, validity dates, seat limits. Access changes are enforced
 * on every authenticated request (middleware/auth.js), so suspending or
 * expiring a bank cuts off sessions already in progress.
 */
router.put('/organizations/:id', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    // A class change leaves existing salary history untouched; adoption
    // of a verified revision is a separate bank action.
    const before = pickLicense(org);
    const bankClassChanged = req.body && req.body.bankClass !== undefined && req.body.bankClass !== org.bankClass;
    const prevDomain = org.customDomain;
    Object.assign(org, orgFields.superAdminFields(req.body));
    if (org.customDomain !== prevDomain) {
      if (org.customDomain) {
        const conflict = await domainConflict(org.customDomain, org.id, req);
        if (conflict) return res.status(conflict.status).json({ status: 'error', message: conflict.message });
      }
      org.customDomainVerifiedAt = null; // a changed domain has to be verified again
    }
    orgFields.checkDateOrder(org);
    await org.save();
    const after = pickLicense(org);
    const changed = Object.keys(after).filter((k) => String(after[k]) !== String(before[k]));
    if (bankClassChanged) changed.push('bankClass');
    if (changed.length) {
      const action = changed.includes('status') ? (org.status === 'ACTIVE' ? 'org.reactivate' : 'org.suspend') : 'org.license.update';
      await audit(req, action, { organizationId: null, targetType: 'organization', targetId: org.id, details: { before, after, orgCode: org.code } });
    } else {
      await audit(req, 'org.profile.update', { organizationId: null, targetType: 'organization', targetId: org.id, details: { orgCode: org.code } });
    }
    res.json({ data: await orgView(org, req) });
  } catch (err) { sendError(res, err); }
});

// GET — the exact DNS record a client must create for their custom domain,
// plus whether it has been verified. The organisation page renders this as
// the client's onboarding checklist.
router.get('/organizations/:id/domain', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    res.json({ data: await domainInstructions(org, req) });
  } catch (err) { sendError(res, err); }
});

// POST — check the client's DNS really points at this application, and record
// when it last passed. This confirms the CNAME step during onboarding; it is
// never an access gate, and a transient failure does not clear a prior pass.
router.post('/organizations/:id/verify-domain', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    if (!org.customDomain) return res.status(400).json({ status: 'error', message: 'This organisation has no custom domain set.' });
    const target = await orgDomains.cnameTargetFor(req);
    const result = await orgDomains.verifyDomain(org.customDomain, target);
    if (result.ok) {
      org.customDomainVerifiedAt = new Date();
      await org.save();
    }
    await audit(req, 'org.domain.verify', {
      organizationId: null, targetType: 'organization', targetId: org.id,
      details: { domain: org.customDomain, ok: result.ok, method: result.method, target, orgCode: org.code },
    });
    res.json({ data: { ...result, verifiedAt: org.customDomainVerifiedAt || null } });
  } catch (err) { sendError(res, err); }
});

router.put('/organizations/:id/logo', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Not found' });
    const info = await brand.save(org.id, 'LOGO', (req.body || {}).dataUrl, req.user.id);
    await audit(req, 'org.logo.update', { organizationId: org.id, targetType: 'organization', targetId: org.id, details: info });
    res.json({ data: info });
  } catch (err) { sendError(res, err); }
});

router.delete('/organizations/:id/logo', async (req, res) => {
  try {
    await brand.remove(req.params.id, 'LOGO');
    await audit(req, 'org.logo.remove', { organizationId: Number(req.params.id), targetType: 'organization', targetId: req.params.id });
    res.json({ status: 'ok' });
  } catch (err) { sendError(res, err); }
});

// POST — create an ORG_ADMIN for a tenant (first one at onboarding, or another later)
router.post('/organizations/:id/admin-users', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });
    const b = req.body || {};
    const r = await users.createAccount(req, { organizationId: org.id, email: b.email, name: b.name, role: 'ORG_ADMIN', sendEmail: b.sendEmail });
    res.status(201).json({ data: publicUser(r.user), tempPassword: r.tempPassword, email: r.email, loginUrl: r.loginUrl });
  } catch (err) { sendError(res, err); }
});

// ------------------------------------------------------- platform users

async function loadSuperAdmin(req, res) {
  const u = await User.findByPk(req.params.userId);
  if (!u || u.role !== 'SUPER_ADMIN') {
    res.status(404).json({ status: 'error', message: 'Platform user not found' });
    return null;
  }
  return u;
}

const ALLOWED_PLATFORM_CAPABILITIES = ['exam.content.edit', 'exam.translate', 'exam.review'];

router.get('/platform-users', async (req, res) => {
  try {
    const list = await User.findAll({ where: { role: 'SUPER_ADMIN' }, order: [['id', 'ASC']] });
    res.json({ data: list.map(u => ({ ...publicUser(u), platformCapabilities: u.platformCapabilities || [] })) });
  } catch (err) { sendError(res, err); }
});

router.post('/platform-users', async (req, res) => {
  try {
    const b = req.body || {};
    const r = await users.createAccount(req, { organizationId: null, email: b.email, name: b.name, role: 'SUPER_ADMIN', sendEmail: b.sendEmail });
    res.status(201).json({ data: publicUser(r.user), tempPassword: r.tempPassword, email: r.email, loginUrl: r.loginUrl });
  } catch (err) { sendError(res, err); }
});

router.put('/platform-users/:userId', async (req, res) => {
  try {
    const u = await loadSuperAdmin(req, res);
    if (!u) return;
    const b = req.body || {};
    if (b.status !== undefined && b.status !== u.status) {
      if (b.status === 'INACTIVE') {
        if (u.id === req.user.id) return res.status(400).json({ status: 'error', message: 'You cannot deactivate your own account.' });
        const activeSupers = await User.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
        if (activeSupers <= 1) return res.status(400).json({ status: 'error', message: 'This is the last active Super Admin — create another before deactivating it.' });
      }
      await users.setStatus(req, u, b.status);
    }
    let dirty = false;
    if (b.name !== undefined && String(b.name).trim()) {
      u.name = String(b.name).trim();
      dirty = true;
    }
    if (b.platformCapabilities !== undefined) {
      if (!Array.isArray(b.platformCapabilities)) {
        return res.status(400).json({ status: 'error', message: 'platformCapabilities must be an array.' });
      }
      const cleanCaps = [...new Set(b.platformCapabilities.filter(c => ALLOWED_PLATFORM_CAPABILITIES.includes(c)))];
      u.platformCapabilities = cleanCaps;
      dirty = true;
    }
    if (dirty) await u.save();
    res.json({ data: { ...publicUser(u), platformCapabilities: u.platformCapabilities || [] } });
  } catch (err) { sendError(res, err); }
});

router.post('/platform-users/:userId/reset-password', async (req, res) => {
  try {
    const u = await loadSuperAdmin(req, res);
    if (!u) return;
    if (u.id === req.user.id) return res.status(400).json({ status: 'error', message: 'Use My account to change your own password.' });
    const r = await users.resetPassword(req, u, (req.body || {}).sendEmail);
    res.json({ status: 'ok', data: publicUser(u), tempPassword: r.tempPassword, email: r.email, loginUrl: r.loginUrl });
  } catch (err) { sendError(res, err); }
});

router.post('/platform-users/:userId/reset-mfa', async (req, res) => {
  try {
    const u = await loadSuperAdmin(req, res);
    if (!u) return;
    if (u.id === req.user.id) return res.status(400).json({ status: 'error', message: 'Use My account to change your own MFA.' });
    await users.resetMfa(req, u);
    res.json({ data: publicUser(u) });
  } catch (err) { sendError(res, err); }
});

// DELETE /platform-users/:userId — same two-step as org users (see
// routes/orgUsers.js): disables first, permanently deletes on a second call
// once already INACTIVE. Never lets the last active Super Admin be
// disabled or deleted, so the platform is never left with no one able to
// sign in.
router.delete('/platform-users/:userId', async (req, res) => {
  try {
    const u = await loadSuperAdmin(req, res);
    if (!u) return;
    if (u.id === req.user.id) return res.status(400).json({ status: 'error', message: 'You cannot deactivate or delete your own account.' });
    if (u.status === 'INACTIVE') {
      await users.hardDelete(req, u);
      return res.json({ status: 'ok', deleted: true, message: 'Platform user permanently deleted.' });
    }
    const activeSupers = await User.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
    if (activeSupers <= 1) return res.status(400).json({ status: 'error', message: 'This is the last active Super Admin — create another before deactivating it.' });
    await users.setStatus(req, u, 'INACTIVE');
    res.json({ data: publicUser(u), deleted: false, message: 'Platform user deactivated. Delete again to permanently remove the account.' });
  } catch (err) { sendError(res, err); }
});

// ------------------------------------------------------------- settings

router.get('/settings', async (req, res) => {
  try {
    const s = await getPlatformSettings();
    const [logo, favicon, smtpRow] = await Promise.all([brand.info(null, 'LOGO'), brand.info(null, 'FAVICON'), mailer.getConfigRow(null)]);
    res.json({ data: { settings: s, logo, favicon, smtp: mailer.publicView(smtpRow), limits: brand.LIMITS } });
  } catch (err) { sendError(res, err); }
});

router.put('/settings', async (req, res) => {
  try {
    const s = await getPlatformSettings();
    const b = req.body || {};
    const text = (v, max) => (String(v == null ? '' : v).trim().slice(0, max) || null);
    if (b.platformName !== undefined) s.platformName = text(b.platformName, 128) || 'Seva';
    if (b.companyName !== undefined) s.companyName = text(b.companyName, 255) || 'Banihal Technologies LLP';
    if (b.supportEmail !== undefined) s.supportEmail = text(b.supportEmail, 255);
    if (b.supportPhone !== undefined) s.supportPhone = text(b.supportPhone, 64);
    if (b.loginMessage !== undefined) s.loginMessage = text(b.loginMessage, 500);
    if (b.auditRetentionDays !== undefined) {
      const days = Number(b.auditRetentionDays);
      if (!Number.isInteger(days) || days < 30 || days > 3650) {
        return res.status(400).json({ status: 'error', message: 'Audit log retention must be a whole number of days between 30 and 3650.' });
      }
      s.auditRetentionDays = days;
    }
    if (b.appBaseUrl !== undefined) {
      const u = text(b.appBaseUrl, 255);
      if (u && !/^https?:\/\/[^\s/]+/i.test(u)) return res.status(400).json({ status: 'error', message: 'Application URL must start with http:// or https://' });
      s.appBaseUrl = u ? u.replace(/\/+$/, '') : null;
    }
    await s.save();
    await audit(req, 'platform.settings.update', { organizationId: null });
    res.json({ data: s });
  } catch (err) { sendError(res, err); }
});

for (const kind of ['logo', 'favicon']) {
  const KIND = kind.toUpperCase();
  router.put(`/settings/${kind}`, async (req, res) => {
    try {
      const info = await brand.save(null, KIND, (req.body || {}).dataUrl, req.user.id);
      await audit(req, `platform.${kind}.update`, { organizationId: null, details: info });
      res.json({ data: info });
    } catch (err) { sendError(res, err); }
  });
  router.delete(`/settings/${kind}`, async (req, res) => {
    try {
      await brand.remove(null, KIND);
      await audit(req, `platform.${kind}.remove`, { organizationId: null });
      res.json({ status: 'ok' });
    } catch (err) { sendError(res, err); }
  });
}

router.get('/settings/smtp', async (req, res) => {
  try { res.json({ data: mailer.publicView(await mailer.getConfigRow(null)) }); } catch (err) { sendError(res, err); }
});

router.put('/settings/smtp', async (req, res) => {
  try {
    const row = await mailer.updateConfig(null, req.body);
    await audit(req, 'platform.smtp.update', { organizationId: null, details: { host: row.host, enabled: row.enabled } });
    res.json({ data: mailer.publicView(row) });
  } catch (err) { sendError(res, err); }
});

router.post('/settings/smtp/test', async (req, res) => {
  try {
    const to = String((req.body || {}).to || req.user.email).trim();
    const r = await mailer.testConfig(null, to);
    await audit(req, 'platform.smtp.test', { organizationId: null, details: { to, ok: r.ok } });
    res.status(r.ok ? 200 : 502).json({ status: r.ok ? 'ok' : 'error', message: r.message, data: mailer.publicView(await mailer.getConfigRow(null)) });
  } catch (err) { sendError(res, err); }
});

// ---------------------------------------------------------------- audit

router.get('/audit', async (req, res) => {
  try {
    const where = {};
    if (req.query.organizationId === 'platform') where.organizationId = null;
    else if (req.query.organizationId) where.organizationId = req.query.organizationId;
    if (req.query.action) where.action = { [Op.like]: `${String(req.query.action).replace(/[%_]/g, '')}%` };
    const [result, platformSettings] = await Promise.all([auditPage(where, req.query), getPlatformSettings()]);
    res.json({ ...result, auditRetentionDays: platformSettings.auditRetentionDays });
  } catch (err) { sendError(res, err); }
});

/**
 * How long audit rows are kept, and a way to run the nightly purge on
 * demand (e.g. right after lowering the retention window, or to verify it
 * works, without waiting for the next scheduled run).
 */
router.get('/audit/retention', async (req, res) => {
  try {
    const s = await getPlatformSettings();
    res.json({ data: { auditRetentionDays: s.auditRetentionDays } });
  } catch (err) { sendError(res, err); }
});

router.post('/audit/purge-now', async (req, res) => {
  try {
    const result = await auditRetention.purgeExpiredAuditLogs();
    await audit(req, 'platform.audit.purge', { organizationId: null, details: { deleted: result.deleted, days: result.days } });
    res.json({ data: result });
  } catch (err) { sendError(res, err); }
});

// ---------------------------------------------------------------- DPDP Legal Documents
const dpdpDocuments = require('../services/dpdpDocuments');

router.get('/dpdp/documents', async (req, res) => {
  try {
    const list = await dpdpDocuments.listDocuments({ ownerType: 'PLATFORM', type: req.query.type });
    res.json({ data: list });
  } catch (err) { sendError(res, err); }
});

router.post('/dpdp/documents/publish', async (req, res) => {
  try {
    const doc = await dpdpDocuments.publishDocument({
      ownerType: 'PLATFORM',
      organizationId: null,
      type: req.body.type,
      title: req.body.title,
      body: req.body.body,
      version: req.body.version,
      summary: req.body.summary,
      bodyMl: req.body.bodyMl,
      summaryMl: req.body.summaryMl,
      effectiveAt: req.body.effectiveAt,
      actor: req.user,
    });
    res.status(201).json({ data: doc });
  } catch (err) { sendError(res, err); }
});

// ---------------------------------------------------------------- Organisation Features
router.get('/feature-catalogue', (req, res) => {
  res.json({ data: orgFeatures.FEATURE_CATALOGUE });
});

router.get('/organizations/:id/features', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });
    const list = await orgFeatures.getFeatures(org.id);
    res.json({ data: list });
  } catch (err) { sendError(res, err); }
});

router.put('/organizations/:id/features', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });
    const { features } = req.body || {};
    if (!Array.isArray(features)) {
      return res.status(400).json({ status: 'error', message: 'Body must contain features array' });
    }
    await orgFeatures.setFeatures(org.id, features, req.user.id);
    const updated = await orgFeatures.getFeatures(org.id);
    await audit(req, 'org.features.update', {
      organizationId: org.id,
      targetType: 'organization',
      targetId: org.id,
      details: { orgCode: org.code, count: features.length },
    });
    res.json({ data: updated });
  } catch (err) { sendError(res, err); }
});

router.put('/organizations/:id/features/:featureCode', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });
    const { enabled, notes } = req.body || {};
    if (enabled === undefined) {
      return res.status(400).json({ status: 'error', message: 'enabled boolean is required' });
    }
    const row = await orgFeatures.setFeature(org.id, req.params.featureCode, enabled, req.user.id, notes);
    await audit(req, enabled ? 'org.feature.enable' : 'org.feature.disable', {
      organizationId: org.id,
      targetType: 'organization_feature',
      targetId: req.params.featureCode,
      details: { orgCode: org.code, feature: req.params.featureCode, enabled: Boolean(enabled), notes },
    });
    res.json({ data: row });
  } catch (err) { sendError(res, err); }
});

// ---------------------------------------------------------------- Organisation Role Permissions (Platform Provider Control)
router.get('/permission-catalogue', (req, res) => {
  res.json({
    data: {
      permissions: PERMISSIONS,
      templates: ROLE_TEMPLATES,
    },
  });
});

router.get('/organizations/:id/roles', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });
    let roles = await OrganizationRole.findAll({
      where: { organizationId: org.id },
      order: [['isProtected', 'DESC'], ['id', 'ASC']],
    });
    if (!roles.length) {
      await bootstrapOrganizationAccess({ organizationId: org.id });
      roles = await OrganizationRole.findAll({
        where: { organizationId: org.id },
        order: [['isProtected', 'DESC'], ['id', 'ASC']],
      });
    }
    const roleIds = roles.map((r) => r.id);
    const allPermissions = roleIds.length
      ? await OrganizationRolePermission.findAll({
          where: { organizationId: org.id, roleId: { [Op.in]: roleIds } },
          attributes: ['roleId', 'permissionCode'],
        })
      : [];
    const permMap = new Map();
    allPermissions.forEach((p) => {
      const list = permMap.get(p.roleId) || [];
      list.push(p.permissionCode);
      permMap.set(p.roleId, list);
    });
    const data = roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      templateCode: r.templateCode,
      isProtected: Boolean(r.isProtected),
      status: r.status,
      accessControlMode: org.accessControlMode,
      permissionCodes: permMap.get(r.id) || [],
    }));
    res.json({ data });
  } catch (err) { sendError(res, err); }
});

router.put('/organizations/:id/roles/:roleId/permissions', async (req, res) => {
  try {
    const { UserRoleAssignment } = require('../models');
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });
    const role = await OrganizationRole.findOne({
      where: { id: req.params.roleId, organizationId: org.id },
    });
    if (!role) return res.status(404).json({ status: 'error', message: 'Role not found for this organisation' });
    if (role.isProtected && (role.code === 'ORGANISATION_ADMIN' || role.templateCode === 'ORGANISATION_ADMIN')) {
      return res.status(400).json({ status: 'error', message: 'Organisation Admin role is protected and immutable.' });
    }
    const { permissionCodes } = req.body || {};
    if (!Array.isArray(permissionCodes)) {
      return res.status(400).json({ status: 'error', message: 'permissionCodes array is required' });
    }
    const cleanCodes = [...new Set(permissionCodes.map(String).filter(Boolean))];
    const validMap = new Map(PERMISSIONS.map((p) => [p.code, p]));
    const definition = ROLE_TEMPLATES.find((t) => t.code === role.templateCode) || ROLE_TEMPLATES.find((t) => t.code === 'EMPLOYEE');
    for (const code of cleanCodes) {
      if (!validMap.has(code)) {
        return res.status(400).json({ status: 'error', message: `Unknown permission: ${code}` });
      }
      if (role.templateCode !== 'ORGANISATION_ADMIN' && code === 'roles.manage') {
        return res.status(400).json({ status: 'error', message: 'Administrative role management permission cannot be delegated.' });
      }
      if (!definition || !definition.permissionCodes.includes(code)) {
        return res.status(400).json({ status: 'error', message: `Permission ${code} exceeds the ${role.templateCode || 'EMPLOYEE'} template ceiling.` });
      }
    }

    await sequelize.transaction(async (t) => {
      await OrganizationRolePermission.destroy({
        where: { organizationId: org.id, roleId: role.id },
        transaction: t,
      });
      if (cleanCodes.length) {
        await OrganizationRolePermission.bulkCreate(
          cleanCodes.map((code) => ({
            organizationId: org.id,
            roleId: role.id,
            permissionCode: code,
          })),
          { transaction: t }
        );
      }
      const assignments = await UserRoleAssignment.findAll({
        where: { organizationId: org.id, roleId: role.id, status: 'ACTIVE' },
        attributes: ['userId'],
        transaction: t,
      });
      const affectedUserIds = [...new Set(assignments.map((a) => a.userId))];
      if (affectedUserIds.length) {
        await users.invalidateUserAccess(affectedUserIds, {
          transaction: t,
          actor: req.user,
          reason: 'role.changed.super_admin',
        });
      }
    });
    await audit(req, 'org.role.permissions.super_admin_update', {
      organizationId: org.id,
      targetType: 'organization_role',
      targetId: role.id,
      details: { roleCode: role.code, roleName: role.name, count: cleanCodes.length, permissionCodes: cleanCodes },
    });
    res.json({ data: { roleId: role.id, code: role.code, name: role.name, permissionCodes: cleanCodes } });
  } catch (err) { sendError(res, err); }
});

// ---------------------------------------------------------------- Organisation Pay Scales (Super Admin)
router.get('/organizations/:id/pay-scales', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id, { attributes: ['id', 'code', 'name', 'bankClass'] });
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });

    const [scales, posts, catalogue] = await Promise.all([
      PayScale.findAll({
        where: { organizationId: org.id },
        include: [
          { model: PayStage, attributes: ['stageNo', 'amount'] },
          { model: PayRevision, attributes: ['id', 'name', 'effectiveDate', 'status'] },
        ],
        order: [['id', 'ASC']],
      }),
      PostCadre.findAll({
        where: { organizationId: org.id, status: 'ACTIVE' },
        attributes: ['id', 'code', 'name', 'defaultPayScaleId'],
      }),
      org.bankClass
        ? BankRuleCatalogue.findOne({
            where: { bankClass: org.bankClass, status: 'PUBLISHED' },
            order: [['version', 'DESC'], ['id', 'DESC']],
            attributes: ['id', 'name', 'version', 'effectiveDate', 'posts'],
          })
        : Promise.resolve(null),
    ]);

    const payScales = scales.map((s) => {
      const stages = (s.PayStages || []).slice().sort((a, b) => a.stageNo - b.stageNo).map((st) => st.amount);
      const linkedPosts = posts.filter((p) => p.defaultPayScaleId === s.id).map((p) => ({ id: p.id, code: p.code, name: p.name }));
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        scaleExpression: s.scaleExpression,
        payableDays: s.payableDays,
        monthDays: s.monthDays,
        effectiveFrom: s.effectiveFrom,
        status: s.status,
        revisionName: s.PayRevision?.name || null,
        minPay: stages.length ? stages[0] : null,
        maxPay: stages.length ? stages[stages.length - 1] : null,
        stageCount: stages.length,
        stages,
        linkedPosts,
      };
    });

    res.json({
      data: {
        bankClass: org.bankClass,
        bankClassLabel: payScaleLibrary.BANK_CLASS_LABELS[org.bankClass] || org.bankClass || null,
        payScales,
        catalogueRevision: catalogue
          ? {
              id: catalogue.id,
              name: catalogue.name,
              version: catalogue.version,
              effectiveDate: catalogue.effectiveDate,
              posts: Array.isArray(catalogue.posts) ? catalogue.posts : [],
            }
          : null,
      },
    });
  } catch (err) { sendError(res, err); }
});

router.post('/organizations/:id/pay-scales', async (req, res) => {
  try {
    const org = await Organization.findByPk(req.params.id);
    if (!org) return res.status(404).json({ status: 'error', message: 'Organisation not found' });

    const b = req.body || {};
    const code = String(b.code || '').trim().toUpperCase().slice(0, 64);
    const name = String(b.name || '').trim().slice(0, 128);
    if (!code || !name) return res.status(400).json({ status: 'error', message: 'Pay scale code and name are required.' });

    let amounts = [];
    const expr = String(b.scaleExpression || '').trim();
    if (expr) {
      try {
        amounts = expandScaleExpression(expr).amounts;
      } catch (e) {
        return res.status(400).json({ status: 'error', message: e.message || 'Invalid scale expression.' });
      }
    } else if (Array.isArray(b.stages) && b.stages.length) {
      amounts = b.stages.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0);
      if (amounts.length !== b.stages.length) {
        return res.status(400).json({ status: 'error', message: 'Each pay stage must be a positive whole rupee amount.' });
      }
    } else {
      return res.status(400).json({ status: 'error', message: 'Provide either a scaleExpression or stages array.' });
    }

    const effectiveFrom = b.effectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(String(b.effectiveFrom)) ? String(b.effectiveFrom) : todayIST();
    const payableDays = b.payableDays != null ? Number(b.payableDays) : 31;
    const monthDays = b.monthDays != null && b.monthDays !== '' ? Number(b.monthDays) : null;
    if (!Number.isInteger(payableDays) || payableDays < 1 || payableDays > 31) {
      return res.status(400).json({ status: 'error', message: 'payableDays must be between 1 and 31.' });
    }

    const existing = await PayScale.findOne({ where: { organizationId: org.id, code } });
    if (existing) return res.status(409).json({ status: 'error', message: `Pay scale code ${code} already exists for this organisation.` });

    const created = await sequelize.transaction(async (transaction) => {
      let revision = await PayRevision.findOne({
        where: { organizationId: org.id, status: 'ACTIVE' },
        order: [['id', 'DESC']],
        transaction,
      });
      if (!revision) {
        revision = await PayRevision.create({
          organizationId: org.id,
          name: `${org.bankClass || 'Bank'} Active Pay Revision`,
          effectiveDate: effectiveFrom,
          status: 'ACTIVE',
          description: 'Created via Platform Administration payroll setup',
        }, { transaction });
      }

      const scale = await PayScale.create({
        organizationId: org.id,
        payRevisionId: revision.id,
        code,
        name,
        scaleExpression: expr || null,
        payableDays,
        monthDays,
        effectiveFrom,
        status: 'ACTIVE',
      }, { transaction });

      await PayStage.bulkCreate(
        amounts.map((amount, idx) => ({ payScaleId: scale.id, stageNo: idx, amount })),
        { transaction }
      );

      const postCode = String(b.postCode || '').trim().toUpperCase().slice(0, 64);
      const postName = String(b.postName || '').trim().slice(0, 128);
      if (postCode && postName) {
        const [post] = await PostCadre.findOrCreate({
          where: { organizationId: org.id, code: postCode },
          defaults: { name: postName, defaultPayScaleId: scale.id, status: 'ACTIVE' },
          transaction,
        });
        if (!post.defaultPayScaleId) {
          await post.update({ defaultPayScaleId: scale.id }, { transaction });
        }
      }

      return scale;
    });

    await audit(req, 'org.payScale.super_admin_create', {
      organizationId: org.id,
      targetType: 'pay_scale',
      targetId: created.id,
      details: { code, name, stageCount: amounts.length, minPay: amounts[0], maxPay: amounts[amounts.length - 1] },
    });

    res.status(201).json({
      data: {
        id: created.id,
        code: created.code,
        name: created.name,
        scaleExpression: created.scaleExpression,
        stages: amounts,
      },
    });
  } catch (err) { sendError(res, err); }
});

router.post('/organizations/:id/sync-catalogue', async (req, res) => {
  try {
    const orgId = Number(req.params.id);
    if (!Number.isInteger(orgId) || orgId <= 0) return res.status(400).json({ status: 'error', message: 'Invalid organisation id.' });
    const b = req.body || {};
    const result = await applyPublishedCatalogue({
      organizationId: orgId,
      catalogueId: b.catalogueId ? Number(b.catalogueId) : undefined,
      effectiveDate: b.effectiveDate || undefined,
      actorId: req.user.id,
    });
    await audit(req, 'org.catalogue.sync', {
      organizationId: orgId,
      targetType: 'organization',
      targetId: orgId,
      details: result,
    });
    res.json({ data: result });
  } catch (err) { sendError(res, err); }
});

module.exports = router;

'use strict';
const express = require('express');
const { BankRuleCatalogue, OrganizationCatalogueAdoption } = require('../models');
const { authenticate, requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const catalogue = require('../services/bankRuleCatalogue');
const { CLASSES } = require('../seed/payScalesUCB');
const router = express.Router();
router.use(authenticate, requireRole('SUPER_ADMIN'));
const classes = Object.entries(CLASSES).map(([code, value]) => ({ code, label: value.label }));
function fail(res, err) {
  if (!err.status) console.error('[bank-catalogue]', err);
  res.status(err.status || 500).json({ status: 'error', message: err.status ? err.message : 'Could not complete the catalogue request. Please try again.' });
}
function action(handler) {
  return async (req, res) => { try { await handler(req, res); } catch (err) { fail(res, err); } };
}
async function record(req, name, id) {
  await audit(req, `bank-catalogue.${name}`, { organizationId: null, targetType: 'bank-rule-catalogue', targetId: id });
}
router.get('/metadata', (req, res) => res.json({ data: { classes, payrollFields: catalogue.payrollFields() } }));
router.get('/reference/:bankClass', action(async (req, res) => res.json({ data: catalogue.referenceForClass(req.params.bankClass) })));
router.get('/', action(async (req, res) => {
  const where = {};
  if (req.query.bankClass !== undefined) {
    if (!classes.some(c => c.code === req.query.bankClass)) throw new catalogue.CatalogueError('Unknown bank class.');
    where.bankClass = req.query.bankClass;
  }
  if (req.query.status !== undefined) {
    if (!['DRAFT', 'PUBLISHED', 'SUPERSEDED'].includes(req.query.status)) throw new catalogue.CatalogueError('Unknown catalogue status.');
    where.status = req.query.status;
  }
  const rows = await BankRuleCatalogue.findAll({ where, order: [['id', 'DESC']] });
  res.json({ data: await Promise.all(rows.map(async row => {
    const { posts, rules, payrollDefaults, notes, verificationNote, ...summary } = row.toJSON();
    return { ...summary, postCount: posts.length, ruleCount: rules.length, payrollSettingCount: Object.keys(payrollDefaults).length,
      adoptedBankCount: await OrganizationCatalogueAdoption.count({ where: { catalogueId: row.id, status: 'APPROVED' }, distinct: true, col: 'organizationId' }) };
  })) });
}));
router.post('/', action(async (req, res) => {
  const row = await catalogue.createDraft(req.user.id, req.body);
  await record(req, 'create', row.id);
  res.status(201).json({ data: row });
}));
router.post('/preview', action(async (req, res) => res.json({ data: catalogue.validateCatalogue(req.body) })));
router.post('/import/preview', express.raw({ type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', limit: '2mb' }), action(async (req, res) => {
  const parsed = await require('../services/importWorkbooks').parseRuleWorkbook(req.body, { filename: req.get('X-Import-Filename') });
  res.json({ data: require('../services/importPreview').signPreview('bank-rule-catalogue', req.user, parsed) });
}));
router.post('/import', action(async (req, res) => {
  const parsed = require('../services/importPreview').verifyPreview('bank-rule-catalogue', req.user, req.body?.preview);
  if (parsed.rows.some(row => row.errors?.length)) throw new catalogue.CatalogueError('Resolve workbook validation errors before importing.');
  const rules = parsed.rows.map(({ kind, sourceSheet, sourceRow, values }) => ({ kind, ...values, source: { sheet: sourceSheet, row: sourceRow } }));
  const payload = catalogue.validateCatalogue({ ...(req.body?.catalogue || {}), rules, payrollDefaults: parsed.payrollDefaults });
  const existing = await BankRuleCatalogue.findOne({ where: { bankClass: payload.bankClass, sourceWorkbookSha256: parsed.source.sha256 } });
  if (existing) return res.json({ data: existing, unchanged: true });
  const row = await BankRuleCatalogue.create({ ...payload, sourceWorkbookSha256: parsed.source.sha256, sourceWorkbookFilename: parsed.source.filename, createdByUserId: req.user.id });
  await audit(req, 'bank-catalogue.import', { organizationId: null, targetType: 'bank-rule-catalogue', targetId: row.id, details: { filename: parsed.source.filename, sha256: parsed.source.sha256, ruleCount: rules.length } });
  res.status(201).json({ data: row });
}));
router.param('id', (req, res, next, id) => {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return res.status(400).json({ status: 'error', message: 'Invalid catalogue ID.' });
  next();
});
router.get('/:id', action(async (req, res) => {
  const { Organization } = require('../models');
  const row = await BankRuleCatalogue.findByPk(req.params.id);
  if (!row) throw new catalogue.CatalogueError('Catalogue revision not found.', 404);
  const eligibleBankCount = await Organization.count({ where: { bankClass: row.bankClass, status: 'ACTIVE' } });
  res.json({ data: { ...row.toJSON(), eligibleBankCount } });
}));
router.put('/:id', action(async (req, res) => {
  const row = await catalogue.updateDraft(req.params.id, req.body || {});
  await record(req, 'update', row.id);
  res.json({ data: row });
}));
router.post('/:id/publish', action(async (req, res) => {
  const row = await catalogue.publish(req.params.id, req.user.id, req.body || {});
  await record(req, 'publish', row.id);
  res.json({ data: row });
}));
router.post('/:id/sync-organizations', action(async (req, res) => {
  const { Organization } = require('../models');
  const { applyPublishedCatalogue } = require('../services/catalogueAdoption');
  const row = await BankRuleCatalogue.findByPk(req.params.id);
  if (!row) throw new catalogue.CatalogueError('Catalogue revision not found.', 404);
  if (row.status !== 'PUBLISHED') throw new catalogue.CatalogueError('Only published catalogue revisions can be synced to organisations.', 400);

  const requestedIds = Array.isArray(req.body?.organizationIds)
    ? req.body.organizationIds.map(Number).filter(n => Number.isInteger(n) && n > 0)
    : null;
  const where = { bankClass: row.bankClass, status: 'ACTIVE' };
  if (requestedIds?.length) where.id = requestedIds;

  const orgs = await Organization.findAll({ where, order: [['id', 'ASC']] });
  const results = [];
  for (const org of orgs) {
    try {
      const applied = await applyPublishedCatalogue({
        organizationId: org.id,
        catalogueId: row.id,
        effectiveDate: req.body?.effectiveDate || undefined,
        actorId: req.user.id,
      });
      results.push({ organizationId: org.id, code: org.code, name: org.name, status: 'SYNCED', postCount: applied.postCount });
    } catch (err) {
      results.push({ organizationId: org.id, code: org.code, name: org.name, status: 'ERROR', message: err.message });
    }
  }
  const syncedCount = results.filter(r => r.status === 'SYNCED').length;
  await audit(req, 'bank-catalogue.sync-organizations', {
    organizationId: null,
    targetType: 'bank-rule-catalogue',
    targetId: row.id,
    details: { bankClass: row.bankClass, syncedCount, total: orgs.length },
  });
  res.json({ data: { catalogueId: row.id, bankClass: row.bankClass, total: orgs.length, syncedCount, results } });
}));
router.delete('/:id', action(async (req, res) => {
  await catalogue.deleteDraft(req.params.id, (req.body || {}).version);
  await record(req, 'delete-draft', req.params.id);
  res.json({ status: 'ok' });
}));
module.exports = router;

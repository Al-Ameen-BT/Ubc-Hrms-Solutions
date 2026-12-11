'use strict';
const { Op } = require('sequelize');
const { sequelize, Organization, BankRuleCatalogue, OrganizationCatalogueAdoption, PostCadre, PayRevision, PayScale, PayStage, AllowanceType, AllowanceTypePost, DeductionType, DeductionTypePost, LeaveType } = require('../models');
const { isDateOnly } = require('./dateUtils');
const { expandScaleExpression } = require('./payScaleExpr');

class AdoptionError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

async function verifiedRevision(organizationId, catalogueId, effectiveDate, transaction) {
  const [org, revision] = await Promise.all([
    Organization.findByPk(organizationId, { transaction }),
    BankRuleCatalogue.findByPk(catalogueId, { transaction }),
  ]);
  if (!org) throw new AdoptionError('Organisation not found.', 404);
  if (!revision || revision.status !== 'PUBLISHED') throw new AdoptionError('A published catalogue revision is required.', 409);
  if (org.bankClass !== revision.bankClass) throw new AdoptionError('Catalogue bank class does not match this organisation.', 400);
  if (!isDateOnly(effectiveDate) || effectiveDate < revision.effectiveDate) throw new AdoptionError('Effective date must be valid and on or after the government revision date.');
  return revision;
}

async function proposeAdoption({ organizationId, catalogueId, effectiveDate, actorId }) {
  await verifiedRevision(organizationId, catalogueId, effectiveDate);
  if (await OrganizationCatalogueAdoption.count({ where: { organizationId, effectiveDate, status: 'APPROVED' } })) throw new AdoptionError('An adoption already exists for this date.', 409);
  return OrganizationCatalogueAdoption.create({ organizationId, catalogueId, effectiveDate, preparedBy: actorId });
}

async function materializeRules(organizationId, revision, transaction) {
  const posts = await PostCadre.findAll({ where: { organizationId }, transaction });
  const postByCode = new Map(posts.map(post => [post.code, post]));
  for (const rule of revision.rules || []) {
    if (!rule?.kind || rule.enabled === false) continue;
    if (rule.kind === 'ALLOWANCE') {
      const [record] = await AllowanceType.findOrCreate({
        where: { organizationId, catalogueRuleCode: rule.code },
        defaults: {
          organizationId, catalogueRuleCode: rule.code, catalogueId: revision.id, name: rule.name,
          calculationType: rule.calculationType || 'FLAT', amount: rule.amount || 0,
          percentageBase: rule.percentageBase || null, percentageValue: rule.percentageValue || null,
          maxAmount: rule.maximum || null, frequency: rule.frequency || 'MONTHLY', month: rule.month || null,
          requiresEmployeeFlag: rule.requiresEmployeeFlag || null,
          customizableFields: rule.customizableFields || [], remarks: `Adopted from ${revision.name}`,
        }, transaction,
      });
      const postIds = (rule.eligiblePostCodes || []).map(code => postByCode.get(code)?.id).filter(Boolean);
      if (postIds.length) await AllowanceTypePost.bulkCreate(postIds.map(postCadreId => ({ allowanceTypeId: record.id, postCadreId })), { transaction, ignoreDuplicates: true });
    }
    if (rule.kind === 'DEDUCTION') {
      const [record] = await DeductionType.findOrCreate({
        where: { organizationId, catalogueRuleCode: rule.code },
        defaults: {
          organizationId, catalogueRuleCode: rule.code, catalogueId: revision.id, name: rule.name,
          category: rule.category || 'OTHER', calculationType: rule.calculationType || 'FLAT', amount: rule.amount || 0,
          percentageBase: rule.percentageBase || null, percentageValue: rule.percentageValue || null,
          employerAmount: rule.employerAmount || null, frequency: rule.frequency || 'MONTHLY', month: rule.month || null,
          customizableFields: rule.customizableFields || [], remarks: `Adopted from ${revision.name}`,
        }, transaction,
      });
      const postIds = (rule.eligiblePostCodes || []).map(code => postByCode.get(code)?.id).filter(Boolean);
      if (postIds.length) await DeductionTypePost.bulkCreate(postIds.map(postCadreId => ({ deductionTypeId: record.id, postCadreId })), { transaction, ignoreDuplicates: true });
    }
    if (rule.kind === 'LEAVE') {
      await LeaveType.findOrCreate({
        where: { organizationId, code: rule.code },
        defaults: {
          organizationId, code: rule.code, catalogueRuleCode: rule.code, catalogueId: revision.id, name: rule.name,
          accrualMethod: rule.accrualMethod || 'FIXED_ANNUAL', annualDays: rule.annualDays || 0,
          attendanceDaysPerCredit: rule.attendanceDaysPerCredit || null, maxAccumulation: rule.maxAccumulation || null,
          carryForward: rule.carryForward ?? true, paidPercent: rule.paidPercent ?? 100,
          customizableFields: rule.customizableFields || [], remarks: `Adopted from ${revision.name}`,
        }, transaction,
      });
    }
  }
}

async function materializePayScales(organizationId, revision, effectiveDate, postByCode, transaction) {
  const posts = Array.isArray(revision.posts) ? revision.posts : [];
  const scalePayloads = [];
  for (const post of posts) {
    if (!post?.code) continue;
    let amounts = Array.isArray(post.stages) && post.stages.length
      ? post.stages.map(Number).filter(Number.isFinite)
      : [];
    if (!amounts.length && post.scaleExpression) {
      try { amounts = expandScaleExpression(post.scaleExpression).amounts; } catch { amounts = []; }
    }
    if (amounts.length) scalePayloads.push({ post, amounts });
  }
  if (!scalePayloads.length) return null;

  const payRevision = await PayRevision.create({
    organizationId,
    name: revision.name || `Catalogue v${revision.version || 1}`,
    effectiveDate,
    description: `Adopted from platform bank rule catalogue (${revision.name}, v${revision.version || 1})`,
    status: 'ACTIVE',
  }, { transaction });

  for (const { post, amounts } of scalePayloads) {
    const postRecord = postByCode.get(post.code);
    if (!postRecord) continue;
    const codeSuffix = `CAT${payRevision.id}`;
    let code = `${post.code}-${codeSuffix}`;
    let n = 1;
    // eslint-disable-next-line no-await-in-loop
    while (await PayScale.findOne({ where: { organizationId, code }, transaction })) {
      code = `${post.code}-${codeSuffix}-${++n}`;
    }

    if (postRecord.defaultPayScaleId) {
      // eslint-disable-next-line no-await-in-loop
      const oldScale = await PayScale.findByPk(postRecord.defaultPayScaleId, { transaction });
      if (oldScale && oldScale.status === 'ACTIVE') {
        const dayBefore = new Date(`${effectiveDate}T00:00:00Z`);
        dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
        // eslint-disable-next-line no-await-in-loop
        await oldScale.update({ status: 'SUPERSEDED', effectiveTo: dayBefore.toISOString().slice(0, 10) }, { transaction });
      }
    }

    // eslint-disable-next-line no-await-in-loop
    const newScale = await PayScale.create({
      organizationId,
      payRevisionId: payRevision.id,
      code,
      name: `${post.name || postRecord.name} (${payRevision.name})`,
      scaleExpression: post.scaleExpression || null,
      payableDays: post.payableDays != null ? post.payableDays : 30,
      monthDays: post.monthDays != null ? post.monthDays : null,
      effectiveFrom: effectiveDate,
      status: 'ACTIVE',
    }, { transaction });

    // eslint-disable-next-line no-await-in-loop
    await PayStage.bulkCreate(
      amounts.map((amount, idx) => ({ payScaleId: newScale.id, stageNo: idx, amount })),
      { transaction }
    );
    // eslint-disable-next-line no-await-in-loop
    await postRecord.update({ defaultPayScaleId: newScale.id }, { transaction });
  }
  return payRevision;
}

async function decideAdoption({ organizationId, proposalId, decision, actorId, reason }) {
  if (!['APPROVED', 'REJECTED'].includes(decision)) throw new AdoptionError('Decision must be APPROVED or REJECTED.');
  return sequelize.transaction(async transaction => {
    await Organization.findByPk(organizationId, { transaction, lock: transaction.LOCK.UPDATE });
    const row = await OrganizationCatalogueAdoption.findOne({ where: { id: proposalId, organizationId }, transaction });
    if (!row) throw new AdoptionError('Adoption proposal not found.', 404);
    if (row.status !== 'PENDING') throw new AdoptionError('This adoption has already changed.', 409);
    if (Number(row.preparedBy) === Number(actorId)) throw new AdoptionError('A different approving authority must decide this proposal.', 403);
    if (decision === 'APPROVED') {
      const revision = await verifiedRevision(organizationId, row.catalogueId, row.effectiveDate, transaction);
      if (await OrganizationCatalogueAdoption.count({ where: { organizationId, effectiveDate: row.effectiveDate, status: 'APPROVED' }, transaction })) throw new AdoptionError('An adoption already exists for this date.', 409);
      const postByCode = new Map();
      for (const post of revision.posts || []) {
        // eslint-disable-next-line no-await-in-loop
        const [postRecord] = await PostCadre.findOrCreate({ where: { organizationId, code: post.code }, defaults: { organizationId, code: post.code, name: post.name }, transaction });
        postByCode.set(post.code, postRecord);
      }
      await materializePayScales(organizationId, revision, row.effectiveDate, postByCode, transaction);
      await materializeRules(organizationId, revision, transaction);
    }
    const [changed] = await OrganizationCatalogueAdoption.update({ status: decision, decidedBy: actorId, decidedAt: new Date(), decisionReason: reason ? String(reason).slice(0, 500) : null }, { where: { id: row.id, organizationId, status: 'PENDING' }, transaction });
    if (!changed) throw new AdoptionError('This adoption has already changed.', 409);
    return OrganizationCatalogueAdoption.findByPk(row.id, { transaction });
  });
}

async function adoptionForDate(organizationId, date, transaction) {
  if (!isDateOnly(date)) throw new AdoptionError('Valid date required.');
  return OrganizationCatalogueAdoption.findOne({ where: { organizationId, status: 'APPROVED', effectiveDate: { [Op.lte]: date } }, order: [['effectiveDate', 'DESC'], ['id', 'DESC']], transaction });
}

async function applyPublishedCatalogue({ organizationId, catalogueId, effectiveDate, actorId }) {
  return sequelize.transaction(async transaction => {
    const org = await Organization.findByPk(organizationId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!org) throw new AdoptionError('Organisation not found.', 404);
    const revision = catalogueId
      ? await BankRuleCatalogue.findByPk(catalogueId, { transaction })
      : await BankRuleCatalogue.findOne({
          where: { bankClass: org.bankClass, status: 'PUBLISHED' },
          order: [['version', 'DESC'], ['id', 'DESC']],
          transaction,
        });
    if (!revision || revision.status !== 'PUBLISHED') {
      throw new AdoptionError('No published catalogue revision found for this bank class.', 404);
    }
    if (org.bankClass !== revision.bankClass) {
      throw new AdoptionError('Catalogue bank class does not match this organisation.', 400);
    }
    const effDate = effectiveDate || revision.effectiveDate;
    if (!isDateOnly(effDate) || effDate < revision.effectiveDate) {
      throw new AdoptionError('Effective date must be valid and on or after the revision effective date.', 400);
    }

    const postByCode = new Map();
    for (const post of revision.posts || []) {
      if (!post?.code) continue;
      // eslint-disable-next-line no-await-in-loop
      const [postRecord] = await PostCadre.findOrCreate({
        where: { organizationId: org.id, code: post.code },
        defaults: { organizationId: org.id, code: post.code, name: post.name || post.code },
        transaction,
      });
      postByCode.set(post.code, postRecord);
    }

    await materializePayScales(org.id, revision, effDate, postByCode, transaction);
    await materializeRules(org.id, revision, transaction);

    const existingApproved = await OrganizationCatalogueAdoption.findOne({
      where: { organizationId: org.id, effectiveDate: effDate, status: 'APPROVED' },
      transaction,
    });
    if (!existingApproved) {
      await OrganizationCatalogueAdoption.create({
        organizationId: org.id,
        catalogueId: revision.id,
        effectiveDate: effDate,
        status: 'APPROVED',
        preparedBy: actorId,
        decidedBy: actorId,
        decidedAt: new Date(),
        decisionReason: 'Synced from Platform Admin',
      }, { transaction });
    }

    return {
      catalogueId: revision.id,
      catalogueName: revision.name,
      version: revision.version,
      effectiveDate: effDate,
      postCount: postByCode.size,
    };
  });
}

module.exports = { AdoptionError, proposeAdoption, decideAdoption, adoptionForDate, materializeRules, applyPublishedCatalogue };

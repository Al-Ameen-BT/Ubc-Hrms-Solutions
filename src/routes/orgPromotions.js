'use strict';
const express = require('express');
const models = require('../models');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const promotions = require('../services/employeePromotions');
const { safeRoleChanges } = require('./orgTransfers');
const { inputShape, tenantResource, sendError, UserAdminError } = require('../services/userAdmin');

const router = express.Router();
router.use(authenticate);

const attributes = [
  'id', 'employeeId', 'targetPositionId', 'targetBranchId', 'targetDepartmentId', 'targetPostCadreId',
  'previousPositionId', 'previousPostCadreId', 'previousPayScaleId', 'previousStageId', 'previousBasicPay',
  'notionalBasicPay', 'newPayScaleId', 'newStageId', 'newBasicPay', 'calculationTrace',
  'seniorityRank', 'serviceYearsAtProposal', 'eligibilitySnapshot', 'roleChanges',
  'effectiveDate', 'boardResolutionRef', 'reason', 'status',
  'preparedBy', 'decidedBy', 'decidedAt', 'decisionReason', 'activatedAt', 'createdAt',
];

const listIncludes = [
  { model: models.Employee, attributes: ['id', 'empCode', 'name', 'doj', 'educationalQualification'] },
  { model: models.OrganizationPosition, as: 'TargetPosition', attributes: ['id', 'code', 'name'] },
  { model: models.OrganizationPosition, as: 'PreviousPosition', attributes: ['id', 'code', 'name'] },
  { model: models.OrganizationBranch, as: 'TargetBranch', attributes: ['id', 'code', 'name'] },
  { model: models.OrganizationDepartment, as: 'TargetDepartment', attributes: ['id', 'code', 'name'] },
  { model: models.PostCadre, as: 'TargetPostCadre', attributes: ['id', 'code', 'name', 'cadreLevel'] },
  { model: models.PostCadre, as: 'PreviousPostCadre', attributes: ['id', 'code', 'name', 'cadreLevel'] },
  { model: models.PayScale, as: 'PreviousPayScale', attributes: ['id', 'code', 'name'] },
  { model: models.PayScale, as: 'NewPayScale', attributes: ['id', 'code', 'name'] },
  { model: models.PayStage, as: 'PreviousStage', attributes: ['id', 'stageNo', 'amount'] },
  { model: models.PayStage, as: 'NewStage', attributes: ['id', 'stageNo', 'amount'] },
  { model: models.User, as: 'Preparer', attributes: ['id', 'name', 'email'] },
  { model: models.User, as: 'Approver', attributes: ['id', 'name', 'email'] },
];

function serialize(row) {
  const plain = row.get ? row.get({ plain: true }) : row;
  return {
    ...Object.fromEntries(attributes.map(k => [k, k === 'roleChanges' ? safeRoleChanges(plain[k]) : plain[k]])),
    Employee: plain.Employee || null,
    TargetPosition: plain.TargetPosition || null,
    PreviousPosition: plain.PreviousPosition || null,
    TargetBranch: plain.TargetBranch || null,
    TargetDepartment: plain.TargetDepartment || null,
    TargetPostCadre: plain.TargetPostCadre || null,
    PreviousPostCadre: plain.PreviousPostCadre || null,
    PreviousPayScale: plain.PreviousPayScale || null,
    NewPayScale: plain.NewPayScale || null,
    PreviousStage: plain.PreviousStage || null,
    NewStage: plain.NewStage || null,
    Preparer: plain.Preparer || null,
    Approver: plain.Approver || null,
  };
}

const handle = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ data: await work(req) });
  } catch (error) {
    sendError(res, error);
  }
};

async function load(req, res, next) {
  try {
    req.promotion = await tenantResource(models.EmployeePromotion, req.params.id, req.user.organizationId);
    next();
  } catch (error) {
    sendError(res, error);
  }
}

router.get('/', requirePermission('promotions.view'), handle(async req => {
  const where = { organizationId: req.user.organizationId };
  if (req.query.status && ['PENDING', 'APPROVED', 'REJECTED', 'ACTIVATED'].includes(String(req.query.status).toUpperCase())) {
    where.status = String(req.query.status).toUpperCase();
  }
  const rows = await models.EmployeePromotion.findAll({
    where,
    attributes,
    include: listIncludes,
    order: [['id', 'DESC']],
  });
  return rows.map(serialize);
}));

router.get('/eligible', requirePermission('promotions.view'), handle(async req => {
  if (!req.query.positionId) throw new UserAdminError(400, 'positionId query parameter is required');
  await tenantResource(models.OrganizationPosition, req.query.positionId, req.user.organizationId);
  return promotions.getEligibleEmployees({
    organizationId: req.user.organizationId,
    positionId: req.query.positionId,
    effectiveDate: req.query.effectiveDate,
  });
}));

router.post('/preview', requirePermission('promotions.view'), handle(async req => {
  const body = inputShape(req.body || {}, ['employeeId', 'targetPositionId', 'newPayScaleId', 'effectiveDate']);
  if (!body.employeeId || !body.targetPositionId) throw new UserAdminError(400, 'employeeId and targetPositionId are required');
  await tenantResource(models.Employee, body.employeeId, req.user.organizationId);
  await tenantResource(models.OrganizationPosition, body.targetPositionId, req.user.organizationId);
  if (body.newPayScaleId != null) await tenantResource(models.PayScale, body.newPayScaleId, req.user.organizationId);
  return promotions.previewPromotionFixation({
    organizationId: req.user.organizationId,
    ...body,
  });
}));

router.post('/', requirePermission('promotions.propose'), handle(async req => {
  const body = inputShape(req.body || {}, ['employeeId', 'targetPositionId', 'newPayScaleId', 'effectiveDate', 'reason', 'boardResolutionRef', 'roleChanges']);
  for (const [key, type] of [['employeeId', 'Employee'], ['targetPositionId', 'OrganizationPosition'], ['newPayScaleId', 'PayScale']]) {
    if (body[key] != null) await tenantResource(models[type], body[key], req.user.organizationId);
  }
  if (body.roleChanges && typeof body.roleChanges === 'object') {
    for (const key of ['closeAssignmentIds', 'retainAssignmentIds']) {
      if (Array.isArray(body.roleChanges[key])) {
        for (const idVal of body.roleChanges[key]) await tenantResource(models.UserRoleAssignment, idVal, req.user.organizationId);
      }
    }
    if (Array.isArray(body.roleChanges.start)) {
      for (const start of body.roleChanges.start) {
        if (start?.roleId != null) await tenantResource(models.OrganizationRole, start.roleId, req.user.organizationId);
        for (const [key, type] of [['branchIds', 'OrganizationBranch'], ['departmentIds', 'OrganizationDepartment']]) {
          if (Array.isArray(start?.[key])) {
            for (const idVal of start[key]) await tenantResource(models[type], idVal, req.user.organizationId);
          }
        }
      }
    }
  }
  const created = await promotions.proposePromotion({ ...body, organizationId: req.user.organizationId }, req.user);
  const full = await models.EmployeePromotion.findByPk(created.id, { attributes, include: listIncludes });
  return serialize(full);
}, 201));

router.post('/activate-due', requirePermission('promotions.approve'), handle(async req => {
  const activated = await promotions.activateApprovedPromotions();
  return { activatedCount: activated.length, activatedIds: activated.map(p => p.id) };
}));

router.get('/:id', load, requirePermission('promotions.view'), handle(async req => {
  const full = await models.EmployeePromotion.findByPk(req.promotion.id, { attributes, include: listIncludes });
  return serialize(full);
}));

for (const decision of ['approve', 'reject']) {
  router.post(`/:id/${decision}`, load, requirePermission('promotions.approve'), handle(async req => {
    const body = inputShape(req.body || {}, ['reason', 'boardResolutionRef']);
    if (body.reason !== undefined && (typeof body.reason !== 'string' || body.reason.length > 500)) {
      throw new UserAdminError(400, 'Decision reason must be at most 500 characters');
    }
    if (body.boardResolutionRef !== undefined && body.boardResolutionRef !== null && (typeof body.boardResolutionRef !== 'string' || body.boardResolutionRef.length > 128)) {
      throw new UserAdminError(400, 'Board resolution reference must be at most 128 characters');
    }
    const updated = await promotions[`${decision}Promotion`](req.promotion.id, {
      ...req.user,
      decisionReason: body.reason,
      boardResolutionRef: body.boardResolutionRef,
    });
    const full = await models.EmployeePromotion.findByPk(updated.id, { attributes, include: listIncludes });
    return serialize(full);
  }));
}

module.exports = router;

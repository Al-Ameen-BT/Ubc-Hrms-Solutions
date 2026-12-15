'use strict';
const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/permissions');
const service = require('../services/approvalWorkflows');
const leave = require('../services/leave');
const { sequelize, Employee, User } = require('../models');

const router = express.Router();
router.use(authenticate);

function sendError(res, err) {
  return res.status(err.status || 500).json({ status: 'error', message: err.message });
}

router.get('/', requireAnyPermission('roles.manage', 'settings.view'), async (req, res) => {
  try {
    res.json({ data: await service.listWorkflows(req.user.organizationId) });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/leave-routing-audit', requireAnyPermission('roles.manage', 'settings.view'), async (req, res) => {
  try {
    res.json({ data: await service.auditLeaveRouting(req.user.organizationId) });
  } catch (err) {
    sendError(res, err);
  }
});

// Same resolver as a real application (it only reads), so what the admin sees is what employees get.
router.post('/leave-preview', requireAnyPermission('roles.manage', 'settings.view'), async (req, res) => {
  try {
    const empCode = typeof req.body?.employeeCode === 'string' ? req.body.employeeCode.trim() : '';
    if (!empCode || empCode.length > 50) return res.status(400).json({ status: 'error', message: 'employeeCode is required.' });
    const employee = await Employee.findOne({ where: { organizationId: req.user.organizationId, empCode, status: 'ACTIVE' } });
    if (!employee) return res.status(404).json({ status: 'error', message: 'Active employee not found.' });
    let chain;
    try {
      chain = await sequelize.transaction(transaction => leave.leaveApprovalChain(employee, null, transaction));
    } catch (err) {
      if (!(err instanceof leave.LeaveError)) throw err;
      return res.json({ data: { employeeCode: empCode, resolvable: false, message: err.message, steps: [] } });
    }
    const users = await User.findAll({ where: { id: chain.map(step => step.approverUserId) }, attributes: ['id', 'name'] });
    res.json({ data: {
      employeeCode: empCode,
      resolvable: true,
      steps: chain.map((step, i) => ({ stepOrder: i + 1, level: step.level, approverUserId: step.approverUserId, approverName: users.find(u => String(u.id) === String(step.approverUserId))?.name || null })),
    } });
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/:processType', requirePermission('roles.manage'), async (req, res) => {
  try {
    const data = await service.upsertWorkflow({
      organizationId: req.user.organizationId,
      processType: req.params.processType,
      data: req.body || {},
      actor: req.user,
    });
    res.json({ data });
  } catch (err) {
    sendError(res, err);
  }
});

router.delete('/:processType', requirePermission('roles.manage'), async (req, res) => {
  try {
    const data = await service.deleteWorkflow({
      organizationId: req.user.organizationId,
      processType: req.params.processType,
      actor: req.user,
    });
    res.json({ data });
  } catch (err) {
    sendError(res, err);
  }
});

module.exports = router;

'use strict';
const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/permissions');
const service = require('../services/approvalWorkflows');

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

router.post('/simulate', requireAnyPermission('roles.manage', 'settings.view'), async (req, res) => {
  try {
    const data = await service.simulateWorkflow({
      organizationId: req.user.organizationId,
      processType: req.body?.processType,
      branchId: req.body?.branchId ? Number(req.body.branchId) : null,
    });
    res.json({ data });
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

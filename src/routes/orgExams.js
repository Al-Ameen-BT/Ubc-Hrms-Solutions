'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const exams = require('../services/examManagement');
const { sendError } = require('../services/userAdmin');

const router = express.Router();
router.use(authenticate);

const handle = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ data: await work(req) });
  } catch (error) {
    sendError(res, error);
  }
};

router.get('/policies', requirePermission('exams.view'), handle(req => exams.listOrgPolicies(req.user.organizationId)));

router.get('/compliance', requirePermission('exams.view'), handle(req => {
  const branchScope = req.access?.grants?.find(g => g.action === 'exams.view' && g.scope === 'SELECTED_BRANCHES');
  return exams.getOrgComplianceReport({
    organizationId: req.user.organizationId,
    branchIds: branchScope ? branchScope.branchIds : null,
    templateId: req.query.templateId ? Number(req.query.templateId) : null,
  });
}));

module.exports = router;

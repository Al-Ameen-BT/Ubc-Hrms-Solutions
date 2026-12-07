'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const exams = require('../services/examManagement');
const { buildExamCertificatePdf } = require('../services/examCertificatePdf');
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

router.get('/assignments/:assignmentId/certificate.pdf', requirePermission('exams.view'), async (req, res) => {
  try {
    const branchScope = req.access?.grants?.find(g => g.action === 'exams.view' && g.scope === 'SELECTED_BRANCHES');
    const cert = await exams.getCertificateForOrg({
      assignmentId: req.params.assignmentId,
      organizationId: req.user.organizationId,
      branchIds: branchScope ? branchScope.branchIds : null,
    });
    const pdf = await buildExamCertificatePdf(cert);
    const safeNum = String(cert.certificateNumber || req.params.assignmentId).replace(/[^A-Za-z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="certificate-${safeNum}.pdf"`);
    res.send(pdf);
  } catch (error) {
    sendError(res, error);
  }
});

module.exports = router;

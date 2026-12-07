'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const exams = require('../services/examManagement');
const { buildExamCertificatePdf } = require('../services/examCertificatePdf');
const { sendError, UserAdminError } = require('../services/userAdmin');

const router = express.Router();
router.use(authenticate);

function requireEmployee(req) {
  if (!req.user?.employeeId) throw new UserAdminError(403, 'Employee account link required to take exams');
  return req.user.employeeId;
}

const handle = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ data: await work(req) });
  } catch (error) {
    sendError(res, error);
  }
};

router.get('/', requirePermission('exams.take'), handle(req => exams.listMyExams(requireEmployee(req), req.user.organizationId)));

router.post('/:assignmentId/start', requirePermission('exams.take'), handle(req => exams.startExamAttempt({
  assignmentId: req.params.assignmentId,
  employeeId: requireEmployee(req),
  organizationId: req.user.organizationId,
  language: req.body?.language || 'en',
}, req.user), 201));

router.post('/attempts/:attemptId/submit', requirePermission('exams.take'), handle(req => exams.submitExamAttempt({
  attemptId: req.params.attemptId,
  employeeId: requireEmployee(req),
  organizationId: req.user.organizationId,
  answers: req.body?.answers || [],
}, req.user)));

router.get('/:assignmentId/certificate', requirePermission('exams.take'), handle(req => exams.getCertificate({
  assignmentId: req.params.assignmentId,
  employeeId: requireEmployee(req),
  organizationId: req.user.organizationId,
})));

router.get('/:assignmentId/certificate.pdf', requirePermission('exams.take'), async (req, res) => {
  try {
    const cert = await exams.getCertificate({
      assignmentId: req.params.assignmentId,
      employeeId: requireEmployee(req),
      organizationId: req.user.organizationId,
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

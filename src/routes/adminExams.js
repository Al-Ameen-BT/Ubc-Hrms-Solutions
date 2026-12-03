'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const exams = require('../services/examManagement');
const { sendError } = require('../services/userAdmin');
const { Organization, User } = require('../models');

const router = express.Router();
router.use(authenticate);

function requirePlatformAccess(capability) {
  return (req, res, next) => {
    if (req.user?.role === 'SUPER_ADMIN') return next();
    if (capability && exams.hasPlatformCapability(req.user, capability)) return next();
    return res.status(403).json({ status: 'error', message: 'Super Admin or delegated platform capability required' });
  };
}

const handle = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ data: await work(req) });
  } catch (error) {
    sendError(res, error);
  }
};

// Courses & Modules
router.get('/courses', requirePlatformAccess('exam.content.edit'), handle(req => exams.listCourses({
  scope: req.query.scope,
  organizationId: req.query.organizationId ? Number(req.query.organizationId) : undefined,
})));

router.post('/courses', requirePlatformAccess('exam.content.edit'), handle(req => exams.createCourse(req.body, req.user), 201));
router.post('/courses/:id/modules', requirePlatformAccess('exam.content.edit'), handle(req => exams.addCourseModule(req.params.id, req.body, req.user), 201));
router.post('/courses/:id/publish', requirePlatformAccess(null), handle(req => exams.publishCourse(req.params.id, req.user)));

// Question Bank & Translation Workflow
router.get('/questions', requirePlatformAccess('exam.translate'), handle(req => exams.listQuestions(req.query)));
router.post('/questions', requirePlatformAccess('exam.content.edit'), handle(req => exams.createQuestion(req.body, req.user), 201));
router.put('/questions/:id/translation', requirePlatformAccess('exam.translate'), handle(req => exams.updateQuestionTranslation(req.params.id, req.body, req.user)));
router.post('/questions/:id/review', requirePlatformAccess('exam.review'), handle(req => exams.reviewQuestion(req.params.id, req.body, req.user)));
router.post('/questions/:id/publish', requirePlatformAccess(null), handle(req => exams.publishQuestion(req.params.id, req.user)));

// Exam Templates
router.get('/templates', requirePlatformAccess('exam.content.edit'), handle(() => exams.listTemplates()));
router.post('/templates', requirePlatformAccess(null), handle(req => exams.createTemplate(req.body, req.user), 201));
router.post('/templates/:id/publish', requirePlatformAccess(null), handle(req => exams.publishTemplate(req.params.id, req.user)));

// Per-Organisation Policies
router.get('/policies', requirePlatformAccess(null), handle(req => exams.listOrgPolicies(req.query.organizationId ? Number(req.query.organizationId) : null)));
router.put('/policies', requirePlatformAccess(null), handle(req => exams.upsertOrgPolicy(req.body, req.user)));

// Assignments & Cross-Org Compliance
router.post('/assign', requirePlatformAccess(null), handle(req => exams.assignExam(req.body, req.user), 201));
router.get('/compliance', requirePlatformAccess(null), handle(() => exams.getCrossOrgComplianceSummary()));
router.get('/compliance/:orgId', requirePlatformAccess(null), handle(req => exams.getOrgComplianceReport({
  organizationId: Number(req.params.orgId),
  templateId: req.query.templateId ? Number(req.query.templateId) : null,
})));

// Organisations & Delegated Platform Capabilities
router.get('/organizations', requirePlatformAccess(null), handle(() => Organization.findAll({
  attributes: ['id', 'code', 'name', 'status'],
  order: [['name', 'ASC']],
})));

router.put('/users/:userId/capabilities', requirePlatformAccess(null), handle(async req => {
  const user = await User.findByPk(req.params.userId);
  if (!user) throw new exams.ExamError('User not found', 404);
  const allowed = ['exam.content.edit', 'exam.translate', 'exam.review'];
  const caps = Array.isArray(req.body?.capabilities) ? req.body.capabilities.filter(c => allowed.includes(c)) : [];
  await user.update({ platformCapabilities: caps });
  return { id: user.id, email: user.email, platformCapabilities: user.platformCapabilities };
}));

module.exports = router;

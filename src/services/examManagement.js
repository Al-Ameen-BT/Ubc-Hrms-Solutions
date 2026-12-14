'use strict';

const { Op, Transaction } = require('sequelize');
const {
  sequelize,
  Organization,
  OrganizationBranch,
  Employee,
  PostCadre,
  AuditLog,
  ExamCourse,
  ExamCourseModule,
  ExamQuestion,
  ExamTemplate,
  ExamOrgPolicy,
  ExamAssignment,
  ExamAttempt,
} = require('../models');
const { todayIST } = require('./orgAccess');
const notifications = require('./notifications');

class ExamError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = (message, status = 400) => { throw new ExamError(message, status); };

function hasPlatformCapability(user, capability) {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN' && user.platformCapabilities == null) return true;
  return Array.isArray(user.platformCapabilities) && user.platformCapabilities.includes(capability);
}

function addDays(dateOnly, days) {
  const d = new Date(`${dateOnly}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(days || 365));
  return d.toISOString().slice(0, 10);
}

function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function logAudit({ organizationId = null, actor, action, targetType, targetId, details = null }, transaction) {
  await AuditLog.create({
    organizationId,
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || null,
    action,
    targetType,
    targetId: targetId != null ? String(targetId) : null,
    details,
  }, { transaction });
}

// ---------------------------------------------------------------------------
// Content Library: Courses & Modules
// ---------------------------------------------------------------------------

async function listCourses({ organizationId, scope } = {}) {
  const where = {};
  if (scope) where.scope = scope;
  if (organizationId !== undefined) where.organizationId = organizationId;
  return ExamCourse.findAll({
    where,
    include: [{ model: ExamCourseModule, as: 'Modules' }],
    order: [['id', 'DESC'], [{ model: ExamCourseModule, as: 'Modules' }, 'sortOrder', 'ASC']],
  });
}

async function createCourse(input, actor) {
  if (!hasPlatformCapability(actor, 'exam.content.edit')) fail('Permission denied', 403);
  const { scope = 'GLOBAL', organizationId = null, code, titleEn, titleMl = null, descriptionEn = null, descriptionMl = null, modules = [] } = input || {};
  if (!code || !titleEn) fail('Course code and English title are required');
  if (scope === 'ORG_SPECIFIC' && !organizationId) fail('organizationId is required for ORG_SPECIFIC course');
  if (scope === 'GLOBAL' && organizationId != null) fail('GLOBAL course must not specify organizationId');

  return sequelize.transaction(async transaction => {
    const latest = await ExamCourse.findOne({ where: { code }, order: [['version', 'DESC']], transaction });
    const version = latest ? latest.version + 1 : 1;
    const course = await ExamCourse.create({
      organizationId: scope === 'ORG_SPECIFIC' ? Number(organizationId) : null,
      scope,
      code: String(code).trim(),
      titleEn: String(titleEn).trim(),
      titleMl: titleMl ? String(titleMl).trim() : null,
      descriptionEn,
      descriptionMl,
      version,
      status: 'DRAFT',
      createdBy: actor?.id || null,
    }, { transaction });

    for (let i = 0; i < modules.length; i += 1) {
      const m = modules[i];
      if (!m?.titleEn) continue;
      await ExamCourseModule.create({
        courseId: course.id,
        sortOrder: m.sortOrder ?? (i + 1),
        titleEn: String(m.titleEn).trim(),
        titleMl: m.titleMl ? String(m.titleMl).trim() : null,
        contentEn: m.contentEn || null,
        contentMl: m.contentMl || null,
      }, { transaction });
    }

    await logAudit({
      organizationId: course.organizationId,
      actor,
      action: 'exam.course.create',
      targetType: 'ExamCourse',
      targetId: course.id,
      details: { code: course.code, version: course.version, scope },
    }, transaction);

    return ExamCourse.findByPk(course.id, { include: [{ model: ExamCourseModule, as: 'Modules' }], transaction });
  });
}

async function addCourseModule(courseId, moduleInput, actor) {
  if (!hasPlatformCapability(actor, 'exam.content.edit')) fail('Permission denied', 403);
  const course = await ExamCourse.findByPk(courseId);
  if (!course) fail('Course not found', 404);
  if (course.status !== 'DRAFT') fail('Only DRAFT courses can be edited; create a new version instead', 409);
  if (!moduleInput?.titleEn) fail('Module English title is required');

  const count = await ExamCourseModule.count({ where: { courseId: course.id } });
  return ExamCourseModule.create({
    courseId: course.id,
    sortOrder: moduleInput.sortOrder ?? (count + 1),
    titleEn: String(moduleInput.titleEn).trim(),
    titleMl: moduleInput.titleMl ? String(moduleInput.titleMl).trim() : null,
    contentEn: moduleInput.contentEn || null,
    contentMl: moduleInput.contentMl || null,
  });
}

async function publishCourse(courseId, actor) {
  if (actor?.role !== 'SUPER_ADMIN') fail('Only Super Admin can publish courses', 403);
  const course = await ExamCourse.findByPk(courseId);
  if (!course) fail('Course not found', 404);
  if (course.status === 'PUBLISHED') return course;

  await course.update({ status: 'PUBLISHED', publishedBy: actor.id, publishedAt: new Date() });
  await logAudit({
    organizationId: course.organizationId,
    actor,
    action: 'exam.course.publish',
    targetType: 'ExamCourse',
    targetId: course.id,
    details: { code: course.code, version: course.version },
  });
  return course;
}

// ---------------------------------------------------------------------------
// Question Bank & Bilingual Translation Workflow
// ---------------------------------------------------------------------------

async function listQuestions(filters = {}) {
  const where = {};
  if (filters.scope) where.scope = filters.scope;
  if (filters.organizationId !== undefined) where.organizationId = filters.organizationId;
  if (filters.courseId) where.courseId = Number(filters.courseId);
  if (filters.topic) where.topic = filters.topic;
  if (filters.published !== undefined) where.published = filters.published === true || filters.published === 'true';
  if (filters.enStatus) where.enStatus = filters.enStatus;
  if (filters.mlStatus) where.mlStatus = filters.mlStatus;
  return ExamQuestion.findAll({ where, order: [['id', 'DESC']] });
}

function validateOptions(options, label) {
  if (!Array.isArray(options) || options.length !== 4 || options.some(o => !String(o || '').trim())) {
    fail(`${label} must contain exactly 4 non-empty options`);
  }
  return options.map(o => String(o).trim());
}

async function createQuestion(input, actor) {
  if (!hasPlatformCapability(actor, 'exam.content.edit')) fail('Permission denied', 403);
  const {
    scope = 'GLOBAL', organizationId = null, courseId = null,
    topic = 'General', difficulty = 'MEDIUM', riskArea = null, regulatoryRef = null,
    questionEn, questionMl = null, optionsEn, optionsMl = null, correctIndex,
    explanationEn = null, explanationMl = null,
  } = input || {};

  if (!questionEn || !String(questionEn).trim()) fail('English question text (questionEn) is required');
  const cleanOptionsEn = validateOptions(optionsEn, 'optionsEn');
  const idx = Number(correctIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx > 3) fail('correctIndex must be an integer between 0 and 3');
  if (scope === 'ORG_SPECIFIC' && !organizationId) fail('organizationId is required for ORG_SPECIFIC question');

  let cleanOptionsMl = null;
  if (optionsMl != null) cleanOptionsMl = validateOptions(optionsMl, 'optionsMl');
  const hasMl = !!(questionMl && String(questionMl).trim() && cleanOptionsMl);

  const q = await ExamQuestion.create({
    organizationId: scope === 'ORG_SPECIFIC' ? Number(organizationId) : null,
    scope,
    courseId: courseId ? Number(courseId) : null,
    topic: String(topic).trim(),
    difficulty,
    riskArea,
    regulatoryRef,
    questionEn: String(questionEn).trim(),
    questionMl: questionMl ? String(questionMl).trim() : null,
    optionsEn: cleanOptionsEn,
    optionsMl: cleanOptionsMl,
    correctIndex: idx,
    explanationEn,
    explanationMl,
    enStatus: 'DRAFT',
    mlStatus: hasMl ? 'TRANSLATED' : 'DRAFT',
    published: false,
    version: 1,
    createdBy: actor?.id || null,
  });

  await logAudit({
    organizationId: q.organizationId,
    actor,
    action: 'exam.question.create',
    targetType: 'ExamQuestion',
    targetId: q.id,
    details: { topic: q.topic, scope: q.scope },
  });
  return q;
}

async function updateQuestionTranslation(questionId, input, actor) {
  if (!hasPlatformCapability(actor, 'exam.content.edit') && !hasPlatformCapability(actor, 'exam.translate')) {
    fail('Permission denied', 403);
  }
  const q = await ExamQuestion.findByPk(questionId);
  if (!q) fail('Question not found', 404);

  const updates = {};
  if (input.questionEn !== undefined) {
    updates.questionEn = String(input.questionEn).trim();
    updates.enStatus = 'TRANSLATED';
    updates.published = false;
  }
  if (input.optionsEn !== undefined) {
    updates.optionsEn = validateOptions(input.optionsEn, 'optionsEn');
    updates.enStatus = 'TRANSLATED';
    updates.published = false;
  }
  if (input.explanationEn !== undefined) updates.explanationEn = input.explanationEn;

  if (input.questionMl !== undefined) {
    updates.questionMl = String(input.questionMl).trim();
    updates.mlStatus = 'TRANSLATED';
    updates.published = false;
  }
  if (input.optionsMl !== undefined) {
    updates.optionsMl = validateOptions(input.optionsMl, 'optionsMl');
    updates.mlStatus = 'TRANSLATED';
    updates.published = false;
  }
  if (input.explanationMl !== undefined) updates.explanationMl = input.explanationMl;

  if (q.published) {
    updates.version = q.version + 1;
  }

  await q.update(updates);
  await logAudit({
    organizationId: q.organizationId,
    actor,
    action: 'exam.question.translate',
    targetType: 'ExamQuestion',
    targetId: q.id,
    details: { enStatus: q.enStatus, mlStatus: q.mlStatus },
  });
  return q;
}

async function reviewQuestion(questionId, { language, status }, actor) {
  if (!['en', 'ml'].includes(language)) fail('language must be en or ml');
  if (!['DRAFT', 'TRANSLATED', 'REVIEWED', 'APPROVED'].includes(status)) fail('Invalid translation status');
  if (status === 'APPROVED' && actor?.role !== 'SUPER_ADMIN') {
    fail('Only Super Admin can approve translations', 403);
  }
  if (status === 'REVIEWED' && !hasPlatformCapability(actor, 'exam.review')) {
    fail('Permission denied to review translations', 403);
  }

  const q = await ExamQuestion.findByPk(questionId);
  if (!q) fail('Question not found', 404);

  if (language === 'ml' && status === 'APPROVED' && (!q.questionMl || !Array.isArray(q.optionsMl) || q.optionsMl.length !== 4)) {
    fail('Cannot approve Malayalam (ml) translation when questionMl or optionsMl is missing', 409);
  }

  const field = language === 'en' ? 'enStatus' : 'mlStatus';
  const updates = { [field]: status };
  if (status === 'REVIEWED') updates.reviewedBy = actor?.id || null;
  if (status === 'APPROVED') {
    updates.approvedBy = actor.id;
    updates.approvedAt = new Date();
  }
  if (status !== 'APPROVED') updates.published = false;

  await q.update(updates);
  await logAudit({
    organizationId: q.organizationId,
    actor,
    action: 'exam.question.review',
    targetType: 'ExamQuestion',
    targetId: q.id,
    details: { language, status },
  });
  return q;
}

async function publishQuestion(questionId, actor) {
  if (actor?.role !== 'SUPER_ADMIN') fail('Only Super Admin can publish questions', 403);
  const q = await ExamQuestion.findByPk(questionId);
  if (!q) fail('Question not found', 404);

  // Bilingual Approval Gate
  if (q.enStatus !== 'APPROVED' || q.mlStatus !== 'APPROVED') {
    fail('Question cannot be published until both English (en) and Malayalam (ml) translations are approved', 409);
  }
  if (!q.questionMl || !Array.isArray(q.optionsMl) || q.optionsMl.length !== 4) {
    fail('Malayalam (ml) question text and 4 options are required before publishing', 409);
  }

  await q.update({ published: true, approvedBy: actor.id, approvedAt: q.approvedAt || new Date() });
  await logAudit({
    organizationId: q.organizationId,
    actor,
    action: 'exam.question.publish',
    targetType: 'ExamQuestion',
    targetId: q.id,
    details: { version: q.version },
  });
  return q;
}

// ---------------------------------------------------------------------------
// Exam Templates & Per-Org Policies
// ---------------------------------------------------------------------------

async function listTemplates() {
  return ExamTemplate.findAll({
    include: [{ model: ExamCourse, attributes: ['id', 'code', 'titleEn', 'titleMl', 'version'] }],
    order: [['id', 'DESC']],
  });
}

async function createTemplate(input, actor) {
  if (actor?.role !== 'SUPER_ADMIN') fail('Only Super Admin can create exam templates', 403);
  const {
    code, name, description = null, courseId = null,
    questionCount = 10, timeLimitMinutes = 30, passPercent = 80,
    shuffleQuestions = true, shuffleOptions = true,
    topicQuotas = null, difficultyMix = null,
    integrityOptions = { sessionLock: false, logTabSwitch: true, blockCopyPaste: true },
  } = input || {};

  if (!code || !name) fail('Template code and name are required');
  if (Number(questionCount) < 1) fail('questionCount must be at least 1');
  if (Number(passPercent) < 1 || Number(passPercent) > 100) fail('passPercent must be between 1 and 100');

  const tpl = await ExamTemplate.create({
    code: String(code).trim(),
    name: String(name).trim(),
    description,
    courseId: courseId ? Number(courseId) : null,
    questionCount: Number(questionCount),
    timeLimitMinutes: Number(timeLimitMinutes),
    passPercent: Number(passPercent),
    shuffleQuestions: !!shuffleQuestions,
    shuffleOptions: !!shuffleOptions,
    topicQuotas,
    difficultyMix,
    integrityOptions,
    status: 'DRAFT',
    version: 1,
    createdBy: actor.id,
  });

  await logAudit({
    actor,
    action: 'exam.template.create',
    targetType: 'ExamTemplate',
    targetId: tpl.id,
    details: { code: tpl.code, questionCount: tpl.questionCount },
  });
  return tpl;
}

async function publishTemplate(templateId, actor) {
  if (actor?.role !== 'SUPER_ADMIN') fail('Only Super Admin can publish exam templates', 403);
  const tpl = await ExamTemplate.findByPk(templateId);
  if (!tpl) fail('Exam template not found', 404);

  const publishedCount = await ExamQuestion.count({
    where: {
      published: true,
      scope: 'GLOBAL',
      ...(tpl.courseId ? { courseId: tpl.courseId } : {}),
    },
  });
  if (publishedCount < tpl.questionCount) {
    fail(`Template requires ${tpl.questionCount} published global questions, but only ${publishedCount} are published`, 409);
  }

  await tpl.update({ status: 'PUBLISHED', publishedBy: actor.id, publishedAt: new Date() });
  await logAudit({
    actor,
    action: 'exam.template.publish',
    targetType: 'ExamTemplate',
    targetId: tpl.id,
    details: { code: tpl.code, version: tpl.version },
  });
  return tpl;
}

async function listOrgPolicies(organizationId = null) {
  const where = {};
  if (organizationId != null) where.organizationId = Number(organizationId);
  return ExamOrgPolicy.findAll({
    where,
    include: [
      { model: Organization, attributes: ['id', 'code', 'name'] },
      { model: ExamTemplate, attributes: ['id', 'code', 'name', 'questionCount', 'timeLimitMinutes', 'passPercent', 'status'] },
    ],
    order: [['id', 'DESC']],
  });
}

async function upsertOrgPolicy(input, actor) {
  if (actor?.role !== 'SUPER_ADMIN') fail('Only Super Admin can configure per-organisation exam policies', 403);
  const {
    organizationId, templateId,
    enabled = true, enforcementMode = 'PILOT',
    passPercentOverride = null, timeLimitOverride = null,
    maxAttempts = 3, validityDays = 365,
    allowedLanguages = ['en', 'ml'], showBothLanguages = true,
    resultVisibility = 'SCORE_AND_ANSWERS',
  } = input || {};

  if (!organizationId || !templateId) fail('organizationId and templateId are required');
  const org = await Organization.findByPk(organizationId);
  if (!org) fail('Organisation not found', 404);
  const tpl = await ExamTemplate.findByPk(templateId);
  if (!tpl) fail('Exam template not found', 404);

  const [policy, created] = await ExamOrgPolicy.findOrCreate({
    where: { organizationId: org.id, templateId: tpl.id },
    defaults: {
      organizationId: org.id,
      templateId: tpl.id,
      enabled: !!enabled,
      enforcementMode,
      passPercentOverride: passPercentOverride != null && passPercentOverride !== '' ? Number(passPercentOverride) : null,
      timeLimitOverride: timeLimitOverride != null && timeLimitOverride !== '' ? Number(timeLimitOverride) : null,
      maxAttempts: Number(maxAttempts),
      validityDays: Number(validityDays),
      allowedLanguages: Array.isArray(allowedLanguages) && allowedLanguages.length ? allowedLanguages : ['en', 'ml'],
      showBothLanguages: !!showBothLanguages,
      resultVisibility,
      updatedBy: actor.id,
    },
  });

  if (!created) {
    await policy.update({
      enabled: !!enabled,
      enforcementMode,
      passPercentOverride: passPercentOverride != null && passPercentOverride !== '' ? Number(passPercentOverride) : null,
      timeLimitOverride: timeLimitOverride != null && timeLimitOverride !== '' ? Number(timeLimitOverride) : null,
      maxAttempts: Number(maxAttempts),
      validityDays: Number(validityDays),
      allowedLanguages: Array.isArray(allowedLanguages) && allowedLanguages.length ? allowedLanguages : ['en', 'ml'],
      showBothLanguages: !!showBothLanguages,
      resultVisibility,
      updatedBy: actor.id,
    });
  }

  await logAudit({
    organizationId: org.id,
    actor,
    action: 'exam.policy.upsert',
    targetType: 'ExamOrgPolicy',
    targetId: policy.id,
    details: { templateId: tpl.id, enabled: policy.enabled, enforcementMode: policy.enforcementMode },
  });
  return policy;
}

// ---------------------------------------------------------------------------
// Assignments & Compliance Reporting
// ---------------------------------------------------------------------------

async function assignExam(input, actor) {
  if (actor?.role !== 'SUPER_ADMIN') fail('Only Super Admin can assign exams to organisations', 403);
  const {
    organizationId, templateId,
    assignedScope = 'ORGANISATION', branchId = null, postCadreId = null, employeeIds = [],
    openDate = null, dueDate = null, closeDate = null,
  } = input || {};

  if (!organizationId || !templateId) fail('organizationId and templateId are required');
  const policy = await ExamOrgPolicy.findOne({ where: { organizationId: Number(organizationId), templateId: Number(templateId) } });
  if (!policy) fail('Configure an exam policy for this organisation and template before assigning', 409);
  if (!policy.enabled) fail('Exam policy is disabled for this organisation', 409);

  const empWhere = { organizationId: Number(organizationId), status: 'ACTIVE', employmentStatus: 'ACTIVE' };
  if (assignedScope === 'BRANCH') {
    if (!branchId) fail('branchId is required for BRANCH scope');
    empWhere.branchId = Number(branchId);
  } else if (assignedScope === 'POST_CADRE') {
    if (!postCadreId) fail('postCadreId is required for POST_CADRE scope');
    empWhere.postCadreId = Number(postCadreId);
  } else if (assignedScope === 'INDIVIDUAL') {
    if (!Array.isArray(employeeIds) || !employeeIds.length) fail('employeeIds array is required for INDIVIDUAL scope');
    empWhere.id = { [Op.in]: employeeIds.map(Number) };
  }

  const employees = await Employee.findAll({ where: empWhere, attributes: ['id'] });
  if (!employees.length) fail('No matching active employees found for assignment', 404);

  let createdCount = 0;
  let updatedCount = 0;

  await sequelize.transaction(async transaction => {
    for (const emp of employees) {
      const existing = await ExamAssignment.findOne({
        where: { organizationId: Number(organizationId), employeeId: emp.id, templateId: Number(templateId) },
        transaction,
      });
      if (!existing) {
        await ExamAssignment.create({
          organizationId: Number(organizationId),
          policyId: policy.id,
          templateId: Number(templateId),
          employeeId: emp.id,
          assignedScope,
          openDate,
          dueDate,
          closeDate,
          status: 'ASSIGNED',
          assignedBy: actor.id,
        }, { transaction });
        createdCount += 1;
      } else {
        await existing.update({ openDate, dueDate, closeDate }, { transaction });
        updatedCount += 1;
      }
    }

    await logAudit({
      organizationId: Number(organizationId),
      actor,
      action: 'exam.assignment.bulk',
      targetType: 'ExamTemplate',
      targetId: templateId,
      details: { assignedScope, createdCount, updatedCount, dueDate },
    }, transaction);
  });

  try {
    const tpl = await ExamTemplate.findByPk(templateId, { attributes: ['name'] });
    await notifications.notifyEmployees({
      organizationId: Number(organizationId),
      senderUserId: null,
      employeeIds: employees.map(e => e.id),
      title: `New Exam Assigned: ${tpl?.name || 'Compliance Assessment'}`,
      message: dueDate
        ? `You have been assigned "${tpl?.name || 'an exam'}". Please complete it on or before ${dueDate}.`
        : `You have been assigned "${tpl?.name || 'an exam'}". Open My Exams to review and complete it.`,
    });
  } catch { /* non-blocking notification */ }

  return { createdCount, updatedCount, totalTargeted: employees.length };
}

async function getOrgComplianceReport({ organizationId, branchIds = null, templateId = null }) {
  const where = { organizationId: Number(organizationId) };
  if (templateId) where.templateId = Number(templateId);

  const empWhere = { organizationId: Number(organizationId) };
  if (Array.isArray(branchIds) && branchIds.length) {
    empWhere.branchId = { [Op.in]: branchIds };
  }

  const assignments = await ExamAssignment.findAll({
    where,
    include: [
      { model: Employee, where: empWhere, attributes: ['id', 'empCode', 'name', 'branchId', 'branchName', 'designation'] },
      { model: ExamTemplate, attributes: ['id', 'code', 'name', 'passPercent'] },
      { model: ExamOrgPolicy, attributes: ['id', 'enforcementMode', 'passPercentOverride', 'maxAttempts', 'validityDays'] },
    ],
    order: [['id', 'DESC']],
  });

  const summary = {
    total: assignments.length,
    passed: assignments.filter(a => a.status === 'PASSED').length,
    inProgress: assignments.filter(a => a.status === 'IN_PROGRESS').length,
    assigned: assignments.filter(a => a.status === 'ASSIGNED').length,
    failed: assignments.filter(a => a.status === 'FAILED').length,
    expired: assignments.filter(a => a.status === 'EXPIRED').length,
  };
  summary.compliancePercent = summary.total ? Math.round((summary.passed / summary.total) * 100) : 0;

  return { summary, assignments };
}

async function getCrossOrgComplianceSummary() {
  const [orgs, assignments] = await Promise.all([
    Organization.findAll({ attributes: ['id', 'code', 'name', 'status'], order: [['name', 'ASC']] }),
    ExamAssignment.findAll({ attributes: ['organizationId', 'status'] }),
  ]);

  return orgs.map(org => {
    const rows = assignments.filter(a => Number(a.organizationId) === Number(org.id));
    const passed = rows.filter(a => a.status === 'PASSED').length;
    const failed = rows.filter(a => a.status === 'FAILED').length;
    const pending = rows.filter(a => ['ASSIGNED', 'IN_PROGRESS'].includes(a.status)).length;
    return {
      organizationId: org.id,
      code: org.code,
      name: org.name,
      totalAssigned: rows.length,
      passed,
      failed,
      pending,
      compliancePercent: rows.length ? Math.round((passed / rows.length) * 100) : 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Employee Exam Taking, Scoring & Certificates
// ---------------------------------------------------------------------------

async function listMyExams(employeeId, organizationId) {
  const assignments = await ExamAssignment.findAll({
    where: { employeeId: Number(employeeId), organizationId: Number(organizationId) },
    include: [
      {
        model: ExamTemplate,
        include: [{ model: ExamCourse, include: [{ model: ExamCourseModule, as: 'Modules' }] }],
      },
      { model: ExamOrgPolicy },
      { model: ExamAttempt, attributes: ['id', 'scorePercent', 'passed', 'languageUsed', 'status', 'startedAt', 'submittedAt', 'topicBreakdown'] },
    ],
    order: [['id', 'DESC']],
  });

  return assignments.filter(a => a.ExamOrgPolicy?.enabled !== false);
}

async function startExamAttempt({ assignmentId, employeeId, organizationId, language = 'en' }, actor) {
  const assignment = await ExamAssignment.findOne({
    where: { id: Number(assignmentId), employeeId: Number(employeeId), organizationId: Number(organizationId) },
    include: [{ model: ExamTemplate }, { model: ExamOrgPolicy }],
  });
  if (!assignment) fail('Exam assignment not found', 404);
  const policy = assignment.ExamOrgPolicy;
  const tpl = assignment.ExamTemplate;
  if (!policy || !policy.enabled) fail('This exam is currently disabled for your organisation', 409);

  const today = todayIST();
  if (assignment.openDate && today < assignment.openDate) fail(`Exam opens on ${assignment.openDate}`, 409);
  if (assignment.closeDate && today > assignment.closeDate) fail(`Exam closed on ${assignment.closeDate}`, 409);
  if (assignment.status === 'PASSED') fail('You have already passed this exam', 409);
  if (assignment.attemptsUsed >= policy.maxAttempts) fail(`Maximum attempts (${policy.maxAttempts}) reached`, 409);

  if (!['en', 'ml', 'both'].includes(language)) fail('Language must be en, ml, or both');
  if (language === 'both' && !policy.showBothLanguages) fail('Bilingual side-by-side mode is not enabled for this exam', 409);
  if (language !== 'both' && Array.isArray(policy.allowedLanguages) && !policy.allowedLanguages.includes(language)) {
    fail(`Language "${language}" is not allowed by your organisation policy`, 409);
  }

  // Resume existing IN_PROGRESS attempt if present
  const existingInProgress = await ExamAttempt.findOne({
    where: { assignmentId: assignment.id, status: 'IN_PROGRESS' },
    order: [['id', 'DESC']],
  });
  if (existingInProgress) {
    return {
      attemptId: existingInProgress.id,
      languageUsed: existingInProgress.languageUsed,
      timeLimitMinutes: policy.timeLimitOverride || tpl.timeLimitMinutes,
      integrityOptions: tpl.integrityOptions,
      questions: existingInProgress.questionSnapshot.map(q => ({
        questionId: q.questionId,
        topic: q.topic,
        questionEn: q.questionEn,
        questionMl: q.questionMl,
        optionsEn: q.optionsEn,
        optionsMl: q.optionsMl,
      })),
    };
  }

  // Fetch published questions (GLOBAL or ORG_SPECIFIC for this org)
  const pool = await ExamQuestion.findAll({
    where: {
      published: true,
      [Op.or]: [
        { scope: 'GLOBAL' },
        { scope: 'ORG_SPECIFIC', organizationId: Number(organizationId) },
      ],
      ...(tpl.courseId ? { courseId: tpl.courseId } : {}),
    },
  });

  if (pool.length < tpl.questionCount) {
    fail(`Not enough published bilingual questions (${pool.length}/${tpl.questionCount}) to start exam`, 409);
  }

  let selected = tpl.shuffleQuestions ? shuffleArray(pool) : pool;
  selected = selected.slice(0, tpl.questionCount);

  const snapshot = selected.map(q => {
    let optionsEn = [...q.optionsEn];
    let optionsMl = [...(q.optionsMl || q.optionsEn)];
    let correctIndex = q.correctIndex;

    if (tpl.shuffleOptions) {
      const indices = shuffleArray([0, 1, 2, 3]);
      optionsEn = indices.map(i => q.optionsEn[i]);
      optionsMl = indices.map(i => (q.optionsMl || q.optionsEn)[i]);
      correctIndex = indices.indexOf(q.correctIndex);
    }

    return {
      questionId: q.id,
      version: q.version,
      topic: q.topic,
      questionEn: q.questionEn,
      questionMl: q.questionMl,
      optionsEn,
      optionsMl,
      correctIndex,
      explanationEn: q.explanationEn,
      explanationMl: q.explanationMl,
    };
  });

  const attempt = await sequelize.transaction(async transaction => {
    const created = await ExamAttempt.create({
      organizationId: Number(organizationId),
      assignmentId: assignment.id,
      employeeId: Number(employeeId),
      templateId: tpl.id,
      templateVersion: tpl.version,
      languageUsed: language,
      questionSnapshot: snapshot,
      answers: [],
      startedAt: new Date(),
      status: 'IN_PROGRESS',
    }, { transaction });

    await assignment.update({ status: 'IN_PROGRESS' }, { transaction });
    return created;
  });

  return {
    attemptId: attempt.id,
    languageUsed: attempt.languageUsed,
    timeLimitMinutes: policy.timeLimitOverride || tpl.timeLimitMinutes,
    integrityOptions: tpl.integrityOptions,
    questions: snapshot.map(q => ({
      questionId: q.questionId,
      topic: q.topic,
      questionEn: q.questionEn,
      questionMl: q.questionMl,
      optionsEn: q.optionsEn,
      optionsMl: q.optionsMl,
    })),
  };
}

async function submitExamAttempt({ attemptId, employeeId, organizationId, answers = [] }, actor) {
  const attempt = await ExamAttempt.findOne({
    where: { id: Number(attemptId), employeeId: Number(employeeId), organizationId: Number(organizationId) },
  });
  if (!attempt) fail('Exam attempt not found', 404);
  if (attempt.status !== 'IN_PROGRESS') fail('This exam attempt has already been submitted or invalidated', 409);

  const assignment = await ExamAssignment.findByPk(attempt.assignmentId, {
    include: [{ model: ExamTemplate }, { model: ExamOrgPolicy }],
  });
  const policy = assignment.ExamOrgPolicy;
  const tpl = assignment.ExamTemplate;
  const effectivePassPercent = policy.passPercentOverride ?? tpl.passPercent;

  const answerMap = new Map((Array.isArray(answers) ? answers : []).map(a => [Number(a.questionId), Number(a.selectedIndex)]));
  const topicStats = {};
  let correctCount = 0;

  const gradedAnswers = attempt.questionSnapshot.map(q => {
    const selectedIndex = answerMap.has(q.questionId) ? answerMap.get(q.questionId) : null;
    const isCorrect = selectedIndex !== null && selectedIndex === q.correctIndex;
    if (isCorrect) correctCount += 1;

    if (!topicStats[q.topic]) topicStats[q.topic] = { correct: 0, total: 0, percent: 0 };
    topicStats[q.topic].total += 1;
    if (isCorrect) topicStats[q.topic].correct += 1;

    return {
      questionId: q.questionId,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
    };
  });

  for (const topic of Object.keys(topicStats)) {
    const t = topicStats[topic];
    t.percent = t.total ? Math.round((t.correct / t.total) * 100) : 0;
  }

  const totalQuestions = attempt.questionSnapshot.length || 1;
  const scorePercent = Math.round((correctCount / totalQuestions) * 100);
  const passed = scorePercent >= effectivePassPercent;
  const today = todayIST();

  await sequelize.transaction(async transaction => {
    await attempt.update({
      answers: gradedAnswers,
      topicBreakdown: topicStats,
      scorePercent,
      passed,
      submittedAt: new Date(),
      status: 'SUBMITTED',
    }, { transaction });

    const nextAttemptsUsed = assignment.attemptsUsed + 1;
    const bestScore = assignment.bestScorePercent == null
      ? scorePercent
      : Math.max(assignment.bestScorePercent, scorePercent);

    const assignmentUpdates = {
      attemptsUsed: nextAttemptsUsed,
      bestScorePercent: bestScore,
      status: passed ? 'PASSED' : (nextAttemptsUsed >= policy.maxAttempts ? 'FAILED' : 'ASSIGNED'),
    };
    if (passed) {
      assignmentUpdates.passedAt = today;
      assignmentUpdates.expiresAt = addDays(today, policy.validityDays);
      assignmentUpdates.certificateNumber = `CERT-EXM-${organizationId}-${assignment.id}-${today.slice(0, 4)}`;
    }
    await assignment.update(assignmentUpdates, { transaction });

    await logAudit({
      organizationId: Number(organizationId),
      actor,
      action: passed ? 'exam.attempt.pass' : 'exam.attempt.fail',
      targetType: 'ExamAttempt',
      targetId: attempt.id,
      details: { assignmentId: assignment.id, scorePercent, passed },
    }, transaction);
  });

  try {
    await notifications.notifyEmployees({
      organizationId: Number(organizationId),
      senderUserId: null,
      employeeIds: [Number(employeeId)],
      title: passed ? `Exam Passed: ${tpl.name}` : `Exam Completed: ${tpl.name}`,
      message: passed
        ? `Congratulations! You scored ${scorePercent}% in "${tpl.name}". Your completion certificate is ready to download.`
        : `You scored ${scorePercent}% in "${tpl.name}" (pass mark ${effectivePassPercent}%). Your participation certificate is available to download.`,
    });
  } catch { /* non-blocking notification */ }

  return {
    attemptId: attempt.id,
    scorePercent,
    passPercent: effectivePassPercent,
    passed,
    topicBreakdown: topicStats,
    certificateNumber: passed ? `CERT-EXM-${organizationId}-${assignment.id}-${today.slice(0, 4)}` : `CERT-ATT-${organizationId}-${assignment.id}`,
    details: policy.resultVisibility === 'SCORE_AND_ANSWERS'
      ? attempt.questionSnapshot.map((q, idx) => ({
        questionId: q.questionId,
        topic: q.topic,
        questionEn: q.questionEn,
        questionMl: q.questionMl,
        selectedIndex: gradedAnswers[idx].selectedIndex,
        correctIndex: q.correctIndex,
        isCorrect: gradedAnswers[idx].isCorrect,
        explanationEn: q.explanationEn,
        explanationMl: q.explanationMl,
      }))
      : null,
  };
}

function formatCertificatePayload(assignment) {
  const isPassed = assignment.status === 'PASSED';
  const issueDate = assignment.passedAt
    || (assignment.updatedAt ? new Date(assignment.updatedAt).toISOString().slice(0, 10) : todayIST());
  return {
    organizationId: assignment.organizationId,
    certificateType: isPassed ? 'COMPLETION' : 'PARTICIPATION',
    certificateTitle: isPassed ? 'Certificate of Completion' : 'Certificate of Participation',
    certificateNumber: assignment.certificateNumber || `CERT-ATT-${assignment.organizationId}-${assignment.id}`,
    status: assignment.status,
    attemptsUsed: assignment.attemptsUsed,
    passPercent: assignment.ExamOrgPolicy?.passPercentOverride ?? assignment.ExamTemplate?.passPercent ?? 80,
    organizationName: assignment.Organization?.name || '',
    employeeName: assignment.Employee?.name || '',
    empCode: assignment.Employee?.empCode || '',
    designation: assignment.Employee?.designation || '',
    branchName: assignment.Employee?.branchName || '',
    examName: assignment.ExamTemplate?.name || '',
    courseTitleEn: assignment.ExamTemplate?.ExamCourse?.titleEn || assignment.ExamTemplate?.name || '',
    courseTitleMl: assignment.ExamTemplate?.ExamCourse?.titleMl || '',
    scorePercent: assignment.bestScorePercent,
    passedAt: issueDate,
    expiresAt: isPassed ? assignment.expiresAt : null,
  };
}

async function getCertificate({ assignmentId, employeeId, organizationId }) {
  const assignment = await ExamAssignment.findOne({
    where: { id: Number(assignmentId), employeeId: Number(employeeId), organizationId: Number(organizationId) },
    include: [
      { model: Organization, attributes: ['id', 'code', 'name'] },
      { model: Employee, attributes: ['id', 'empCode', 'name', 'designation', 'branchName'] },
      { model: ExamTemplate, include: [{ model: ExamCourse, attributes: ['titleEn', 'titleMl'] }] },
      { model: ExamOrgPolicy, attributes: ['passPercentOverride'] },
    ],
  });
  if (!assignment) fail('Exam assignment not found', 404);
  if (assignment.status !== 'PASSED' && !(assignment.attemptsUsed > 0)) {
    fail('Certificate is available after attending the exam', 409);
  }
  return formatCertificatePayload(assignment);
}

async function getCertificateForOrg({ assignmentId, organizationId, branchIds = null }) {
  const empWhere = { organizationId: Number(organizationId) };
  if (Array.isArray(branchIds) && branchIds.length) {
    empWhere.branchId = { [Op.in]: branchIds };
  }
  const assignment = await ExamAssignment.findOne({
    where: { id: Number(assignmentId), organizationId: Number(organizationId) },
    include: [
      { model: Organization, attributes: ['id', 'code', 'name'] },
      { model: Employee, where: empWhere, attributes: ['id', 'empCode', 'name', 'designation', 'branchName'] },
      { model: ExamTemplate, include: [{ model: ExamCourse, attributes: ['titleEn', 'titleMl'] }] },
      { model: ExamOrgPolicy, attributes: ['passPercentOverride'] },
    ],
  });
  if (!assignment) fail('Exam assignment not found', 404);
  if (assignment.status !== 'PASSED' && !(assignment.attemptsUsed > 0)) {
    fail('Certificate is available after the employee attends the exam', 409);
  }
  return formatCertificatePayload(assignment);
}

module.exports = {
  ExamError,
  hasPlatformCapability,
  listCourses,
  createCourse,
  addCourseModule,
  publishCourse,
  listQuestions,
  createQuestion,
  updateQuestionTranslation,
  reviewQuestion,
  publishQuestion,
  listTemplates,
  createTemplate,
  publishTemplate,
  listOrgPolicies,
  upsertOrgPolicy,
  assignExam,
  getOrgComplianceReport,
  getCrossOrgComplianceSummary,
  listMyExams,
  startExamAttempt,
  submitExamAttempt,
  getCertificate,
  getCertificateForOrg,
};

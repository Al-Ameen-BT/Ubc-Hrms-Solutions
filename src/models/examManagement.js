'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ExamCourse = sequelize.define('ExamCourse', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'organization_id' },
  scope: { type: DataTypes.ENUM('GLOBAL', 'ORG_SPECIFIC'), allowNull: false, defaultValue: 'GLOBAL' },
  code: { type: DataTypes.STRING(64), allowNull: false },
  titleEn: { type: DataTypes.STRING(255), allowNull: false, field: 'title_en' },
  titleMl: { type: DataTypes.STRING(255), allowNull: true, field: 'title_ml' },
  descriptionEn: { type: DataTypes.TEXT, allowNull: true, field: 'description_en' },
  descriptionMl: { type: DataTypes.TEXT, allowNull: true, field: 'description_ml' },
  version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
  status: { type: DataTypes.ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED'), allowNull: false, defaultValue: 'DRAFT' },
  publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
  createdBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'created_by' },
  publishedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'published_by' },
}, {
  tableName: 'exam_course',
  indexes: [
    { name: 'uq_exam_course_code_ver', unique: true, fields: ['code', 'version'] },
    { name: 'idx_exam_course_org_st', fields: ['organization_id', 'status'] },
  ],
});

const ExamCourseModule = sequelize.define('ExamCourseModule', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  courseId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'course_id' },
  sortOrder: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'sort_order' },
  titleEn: { type: DataTypes.STRING(255), allowNull: false, field: 'title_en' },
  titleMl: { type: DataTypes.STRING(255), allowNull: true, field: 'title_ml' },
  contentEn: { type: DataTypes.TEXT, allowNull: true, field: 'content_en' },
  contentMl: { type: DataTypes.TEXT, allowNull: true, field: 'content_ml' },
}, {
  tableName: 'exam_course_module',
  indexes: [
    { name: 'idx_exam_mod_course', fields: ['course_id', 'sort_order'] },
  ],
});

const ExamQuestion = sequelize.define('ExamQuestion', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'organization_id' },
  scope: { type: DataTypes.ENUM('GLOBAL', 'ORG_SPECIFIC'), allowNull: false, defaultValue: 'GLOBAL' },
  courseId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'course_id' },
  topic: { type: DataTypes.STRING(128), allowNull: false, defaultValue: 'General' },
  difficulty: { type: DataTypes.ENUM('EASY', 'MEDIUM', 'HARD'), allowNull: false, defaultValue: 'MEDIUM' },
  riskArea: { type: DataTypes.STRING(128), allowNull: true, field: 'risk_area' },
  regulatoryRef: { type: DataTypes.STRING(128), allowNull: true, field: 'regulatory_ref' },

  questionEn: { type: DataTypes.TEXT, allowNull: false, field: 'question_en' },
  questionMl: { type: DataTypes.TEXT, allowNull: true, field: 'question_ml' },
  optionsEn: { type: DataTypes.JSON, allowNull: false, field: 'options_en' },
  optionsMl: { type: DataTypes.JSON, allowNull: true, field: 'options_ml' },
  correctIndex: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'correct_index' },
  explanationEn: { type: DataTypes.TEXT, allowNull: true, field: 'explanation_en' },
  explanationMl: { type: DataTypes.TEXT, allowNull: true, field: 'explanation_ml' },

  enStatus: { type: DataTypes.ENUM('DRAFT', 'TRANSLATED', 'REVIEWED', 'APPROVED'), allowNull: false, defaultValue: 'DRAFT', field: 'en_status' },
  mlStatus: { type: DataTypes.ENUM('DRAFT', 'TRANSLATED', 'REVIEWED', 'APPROVED'), allowNull: false, defaultValue: 'DRAFT', field: 'ml_status' },
  published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },

  createdBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'created_by' },
  reviewedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'reviewed_by' },
  approvedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
}, {
  tableName: 'exam_question',
  indexes: [
    { name: 'idx_exam_q_org_pub', fields: ['organization_id', 'published'] },
    { name: 'idx_exam_q_topic', fields: ['topic', 'difficulty'] },
  ],
});

const ExamTemplate = sequelize.define('ExamTemplate', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  code: { type: DataTypes.STRING(64), allowNull: false },
  name: { type: DataTypes.STRING(255), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  courseId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'course_id' },
  questionCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 10, field: 'question_count' },
  timeLimitMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 30, field: 'time_limit_minutes' },
  passPercent: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 80, field: 'pass_percent' },
  shuffleQuestions: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'shuffle_questions' },
  shuffleOptions: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'shuffle_options' },
  topicQuotas: { type: DataTypes.JSON, allowNull: true, field: 'topic_quotas' },
  difficultyMix: { type: DataTypes.JSON, allowNull: true, field: 'difficulty_mix' },
  integrityOptions: { type: DataTypes.JSON, allowNull: false, defaultValue: { sessionLock: false, logTabSwitch: true, blockCopyPaste: true }, field: 'integrity_options' },
  status: { type: DataTypes.ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED'), allowNull: false, defaultValue: 'DRAFT' },
  version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
  createdBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'created_by' },
  publishedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'published_by' },
  publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
}, {
  tableName: 'exam_template',
  indexes: [
    { name: 'uq_exam_tpl_code', unique: true, fields: ['code'] },
  ],
});

const ExamOrgPolicy = sequelize.define('ExamOrgPolicy', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  templateId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'template_id' },
  enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  enforcementMode: { type: DataTypes.ENUM('PILOT', 'WARNING', 'ENFORCED'), allowNull: false, defaultValue: 'PILOT', field: 'enforcement_mode' },
  passPercentOverride: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'pass_percent_override' },
  timeLimitOverride: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'time_limit_override' },
  maxAttempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 3, field: 'max_attempts' },
  validityDays: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 365, field: 'validity_days' },
  allowedLanguages: { type: DataTypes.JSON, allowNull: false, defaultValue: ['en', 'ml'], field: 'allowed_languages' },
  showBothLanguages: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'show_both_languages' },
  resultVisibility: { type: DataTypes.ENUM('SCORE_ONLY', 'SCORE_AND_ANSWERS'), allowNull: false, defaultValue: 'SCORE_AND_ANSWERS', field: 'result_visibility' },
  updatedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'updated_by' },
}, {
  tableName: 'exam_org_policy',
  indexes: [
    { name: 'uq_exam_org_tpl', unique: true, fields: ['organization_id', 'template_id'] },
  ],
});

const ExamAssignment = sequelize.define('ExamAssignment', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  policyId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'policy_id' },
  templateId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'template_id' },
  employeeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'employee_id' },
  assignedScope: { type: DataTypes.ENUM('ORGANISATION', 'BRANCH', 'POST_CADRE', 'INDIVIDUAL'), allowNull: false, defaultValue: 'INDIVIDUAL', field: 'assigned_scope' },
  openDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'open_date' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  closeDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'close_date' },
  status: { type: DataTypes.ENUM('ASSIGNED', 'IN_PROGRESS', 'PASSED', 'FAILED', 'EXPIRED'), allowNull: false, defaultValue: 'ASSIGNED' },
  attemptsUsed: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'attempts_used' },
  bestScorePercent: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'best_score_percent' },
  passedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'passed_at' },
  expiresAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_at' },
  certificateNumber: { type: DataTypes.STRING(64), allowNull: true, field: 'certificate_number' },
  assignedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'assigned_by' },
}, {
  tableName: 'exam_assignment',
  indexes: [
    { name: 'uq_exam_assign_emp_tpl', unique: true, fields: ['organization_id', 'employee_id', 'template_id'] },
    { name: 'idx_exam_assign_status', fields: ['organization_id', 'status'] },
  ],
});

const ExamAttempt = sequelize.define('ExamAttempt', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  assignmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'assignment_id' },
  employeeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'employee_id' },
  templateId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'template_id' },
  templateVersion: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'template_version' },
  languageUsed: { type: DataTypes.ENUM('en', 'ml', 'both'), allowNull: false, defaultValue: 'en', field: 'language_used' },
  questionSnapshot: { type: DataTypes.JSON, allowNull: false, field: 'question_snapshot' },
  answers: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  topicBreakdown: { type: DataTypes.JSON, allowNull: true, field: 'topic_breakdown' },
  scorePercent: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'score_percent' },
  passed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  startedAt: { type: DataTypes.DATE, allowNull: false, field: 'started_at' },
  submittedAt: { type: DataTypes.DATE, allowNull: true, field: 'submitted_at' },
  status: { type: DataTypes.ENUM('IN_PROGRESS', 'SUBMITTED', 'INVALIDATED'), allowNull: false, defaultValue: 'IN_PROGRESS' },
}, {
  tableName: 'exam_attempt',
  indexes: [
    { name: 'idx_exam_att_assign', fields: ['assignment_id'] },
    { name: 'idx_exam_att_emp', fields: ['organization_id', 'employee_id'] },
  ],
});

module.exports = {
  ExamCourse,
  ExamCourseModule,
  ExamQuestion,
  ExamTemplate,
  ExamOrgPolicy,
  ExamAssignment,
  ExamAttempt,
};

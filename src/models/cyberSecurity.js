'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const CyberSecuritySetting = sequelize.define('CyberSecuritySetting', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, unique: true, field: 'organization_id' },
  passPercent: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 80, field: 'pass_percent' },
  validityDays: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 365, field: 'validity_days' },
  mandatory: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  updatedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'updated_by' },
}, {
  tableName: 'cyber_security_settings',
});

const CyberSecurityTrainingRecord = sequelize.define('CyberSecurityTrainingRecord', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  employeeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'employee_id' },
  userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'user_id' },
  completedModules: { type: DataTypes.JSON, allowNull: false, defaultValue: [], field: 'completed_modules' },
  attemptsCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'attempts_count' },
  lastScorePercent: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'last_score_percent' },
  passed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  passedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'passed_at' },
  expiresAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_at' },
  certificateNumber: { type: DataTypes.STRING(64), allowNull: true, field: 'certificate_number' },
  lastAttemptDetails: { type: DataTypes.JSON, allowNull: true, field: 'last_attempt_details' },
}, {
  tableName: 'cyber_security_training_records',
  indexes: [
    { unique: true, fields: ['organization_id', 'employee_id'] },
    { name: 'idx_cyb_rec_org_pass_exp', fields: ['organization_id', 'passed', 'expires_at'] },
  ],
});

const CyberSecurityModule = sequelize.define('CyberSecurityModule', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  slug: { type: DataTypes.STRING(64), allowNull: false },
  sortOrder: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'sort_order' },
  title: { type: DataTypes.STRING(255), allowNull: false },
  durationMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 5, field: 'duration_minutes' },
  summary: { type: DataTypes.TEXT, allowNull: true },
  keyPoints: { type: DataTypes.JSON, allowNull: false, defaultValue: [], field: 'key_points' },
  status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
  updatedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'updated_by' },
}, {
  tableName: 'cyber_security_modules',
  indexes: [
    { name: 'uq_cyb_mod_slug', unique: true, fields: ['slug'] },
    { name: 'idx_cyb_mod_sort', fields: ['status', 'sort_order'] },
  ],
});

const CyberSecurityQuestion = sequelize.define('CyberSecurityQuestion', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  slug: { type: DataTypes.STRING(64), allowNull: false },
  sortOrder: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'sort_order' },
  question: { type: DataTypes.TEXT, allowNull: false },
  options: { type: DataTypes.JSON, allowNull: false },
  correctIndex: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'correct_index' },
  explanation: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
  updatedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'updated_by' },
}, {
  tableName: 'cyber_security_questions',
  indexes: [
    { name: 'uq_cyb_q_slug', unique: true, fields: ['slug'] },
    { name: 'idx_cyb_q_sort', fields: ['status', 'sort_order'] },
  ],
});

module.exports = { CyberSecuritySetting, CyberSecurityTrainingRecord, CyberSecurityModule, CyberSecurityQuestion };

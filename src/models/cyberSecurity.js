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
    { fields: ['organization_id', 'passed', 'expires_at'] },
  ],
});

module.exports = { CyberSecuritySetting, CyberSecurityTrainingRecord };

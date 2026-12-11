'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ImportValidationError = sequelize.define('ImportValidationError', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  importJobId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'import_job_id' },
  stagingRecordId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'staging_record_id' },
  fieldKey: { type: DataTypes.STRING(150), allowNull: true, field: 'field_key' },
  errorCode: { type: DataTypes.STRING(100), allowNull: false, field: 'error_code' },
  severity: { type: DataTypes.ENUM('error', 'warning'), allowNull: false, defaultValue: 'error' },
  message: { type: DataTypes.TEXT, allowNull: false },
  originalValue: { type: DataTypes.TEXT, allowNull: true, field: 'original_value' },
  suggestedValue: { type: DataTypes.TEXT, allowNull: true, field: 'suggested_value' },
}, {
  tableName: 'import_validation_errors',
  timestamps: true,
  updatedAt: false,
  underscored: true,
  indexes: [
    { name: 'idx_import_error_job_sev', fields: ['import_job_id', 'severity'] },
    { name: 'idx_import_error_staging', fields: ['staging_record_id'] },
  ],
});

module.exports = ImportValidationError;

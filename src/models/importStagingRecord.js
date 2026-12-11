'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ImportStagingRecord = sequelize.define('ImportStagingRecord', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  importJobId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'import_job_id' },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  sourceSheet: { type: DataTypes.STRING(150), allowNull: false, defaultValue: 'Sheet1', field: 'source_sheet' },
  sourceRowNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'source_row_number' },
  sourceData: { type: DataTypes.JSON, allowNull: false, defaultValue: {}, field: 'source_data' },
  normalizedData: { type: DataTypes.JSON, allowNull: false, defaultValue: {}, field: 'normalized_data' },
  recordStatus: {
    type: DataTypes.ENUM('PENDING', 'VALID', 'WARNING', 'REJECTED', 'SKIPPED', 'COMMITTED', 'FAILED'),
    allowNull: false,
    defaultValue: 'PENDING',
    field: 'record_status',
  },
  operationType: {
    type: DataTypes.ENUM('INSERT', 'UPDATE', 'SKIP'),
    allowNull: true,
    field: 'operation_type',
  },
  matchedRecordId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'matched_record_id' },
  validationSummary: { type: DataTypes.JSON, allowNull: false, defaultValue: {}, field: 'validation_summary' },
}, {
  tableName: 'import_staging_records',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'uq_import_stage_job_sheet_row', unique: true, fields: ['import_job_id', 'source_sheet', 'source_row_number'] },
    { name: 'idx_import_stage_job_status', fields: ['import_job_id', 'record_status'] },
    { name: 'idx_import_stage_org_job', fields: ['organization_id', 'import_job_id'] },
  ],
});

module.exports = ImportStagingRecord;

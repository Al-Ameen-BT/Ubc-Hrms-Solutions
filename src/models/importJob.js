'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ImportJob = sequelize.define('ImportJob', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  jobUid: { type: DataTypes.STRING(36), allowNull: false, unique: true, field: 'job_uid' },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  moduleKey: { type: DataTypes.STRING(64), allowNull: false, field: 'module_key' },
  schemaVersion: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'schema_version' },
  uploadedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'uploaded_by' },
  mappingProfileId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'mapping_profile_id' },
  originalFilename: { type: DataTypes.STRING(255), allowNull: true, field: 'original_filename' },
  fileStorageKey: { type: DataTypes.STRING(512), allowNull: true, field: 'file_storage_key' },
  fileSha256: { type: DataTypes.STRING(64), allowNull: true, field: 'file_sha256' },
  fileFormat: { type: DataTypes.STRING(16), allowNull: true, field: 'file_format' },
  importMode: {
    type: DataTypes.ENUM('INSERT', 'UPDATE', 'UPSERT', 'REPLACE'),
    allowNull: false,
    defaultValue: 'UPSERT',
    field: 'import_mode',
  },
  status: {
    type: DataTypes.ENUM(
      'CREATED',
      'UPLOADED',
      'PARSING',
      'MAPPING_REQUIRED',
      'READY_FOR_VALIDATION',
      'VALIDATING',
      'REVIEW_REQUIRED',
      'READY_TO_IMPORT',
      'IMPORTING',
      'COMPLETED',
      'COMPLETED_WITH_ERRORS',
      'FAILED',
      'CANCELLED',
      'EXPIRED',
      'ROLLED_BACK'
    ),
    allowNull: false,
    defaultValue: 'CREATED',
  },
  selectedSheet: { type: DataTypes.STRING(150), allowNull: true, field: 'selected_sheet' },
  headerRowIndex: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'header_row_index' },
  totalRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'total_rows' },
  processedRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'processed_rows' },
  validRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'valid_rows' },
  warningRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'warning_rows' },
  rejectedRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'rejected_rows' },
  insertedRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'inserted_rows' },
  updatedRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'updated_rows' },
  skippedRows: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'skipped_rows' },
  idempotencyKey: { type: DataTypes.STRING(128), allowNull: true, field: 'idempotency_key' },
  options: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  profileData: { type: DataTypes.JSON, allowNull: true, field: 'profile_data' },
  mappingConfig: { type: DataTypes.JSON, allowNull: true, field: 'mapping_config' },
  transformationConfig: { type: DataTypes.JSON, allowNull: true, field: 'transformation_config' },
  errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
  startedAt: { type: DataTypes.DATE, allowNull: true, field: 'started_at' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
}, {
  tableName: 'import_jobs',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'idx_import_job_org_created', fields: ['organization_id', 'created_at'] },
    { name: 'idx_import_job_org_status', fields: ['organization_id', 'status'] },
    { name: 'uq_import_job_org_idempotency', unique: true, fields: ['organization_id', 'idempotency_key'] },
  ],
});

module.exports = ImportJob;

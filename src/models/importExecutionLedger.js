'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ImportExecutionLedger = sequelize.define('ImportExecutionLedger', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  importJobId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'import_job_id' },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  batchNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'batch_number' },
  stagingRecordId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'staging_record_id' },
  targetEntity: { type: DataTypes.STRING(64), allowNull: false, field: 'target_entity' },
  targetRecordId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'target_record_id' },
  operationType: { type: DataTypes.ENUM('INSERT', 'UPDATE'), allowNull: false, field: 'operation_type' },
  beforeState: { type: DataTypes.JSON, allowNull: true, field: 'before_state' },
  afterState: { type: DataTypes.JSON, allowNull: true, field: 'after_state' },
  rolledBack: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'rolled_back' },
  rollbackStatus: { type: DataTypes.STRING(64), allowNull: true, field: 'rollback_status' },
}, {
  tableName: 'import_execution_ledger',
  timestamps: true,
  updatedAt: false,
  underscored: true,
  indexes: [
    { name: 'idx_import_ledger_job_batch', fields: ['import_job_id', 'batch_number'] },
    { name: 'idx_import_ledger_org_target', fields: ['organization_id', 'target_entity', 'target_record_id'] },
  ],
});

module.exports = ImportExecutionLedger;

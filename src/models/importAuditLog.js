'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ImportAuditLog = sequelize.define('ImportAuditLog', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  importJobId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'import_job_id' },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  actorUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'actor_user_id' },
  action: { type: DataTypes.STRING(80), allowNull: false },
  details: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
}, {
  tableName: 'import_audit_logs',
  timestamps: true,
  updatedAt: false,
  underscored: true,
  indexes: [
    { name: 'idx_import_audit_job_created', fields: ['import_job_id', 'created_at'] },
    { name: 'idx_import_audit_org_created', fields: ['organization_id', 'created_at'] },
  ],
});

module.exports = ImportAuditLog;

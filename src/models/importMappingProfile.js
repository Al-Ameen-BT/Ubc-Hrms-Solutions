'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const ImportMappingProfile = sequelize.define('ImportMappingProfile', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'organization_id' },
  moduleKey: { type: DataTypes.STRING(64), allowNull: false, field: 'module_key' },
  schemaVersion: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'schema_version' },
  profileName: { type: DataTypes.STRING(150), allowNull: false, field: 'profile_name' },
  scope: {
    type: DataTypes.ENUM('PERSONAL', 'ORGANISATION', 'GLOBAL'),
    allowNull: false,
    defaultValue: 'ORGANISATION',
  },
  sourceSignature: { type: DataTypes.STRING(128), allowNull: true, field: 'source_signature' },
  sourceHeaders: { type: DataTypes.JSON, allowNull: false, defaultValue: [], field: 'source_headers' },
  mappingConfig: { type: DataTypes.JSON, allowNull: false, defaultValue: {}, field: 'mapping_config' },
  transformationConfig: { type: DataTypes.JSON, allowNull: false, defaultValue: {}, field: 'transformation_config' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  createdBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'created_by' },
}, {
  tableName: 'import_mapping_profiles',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'idx_import_profile_org_module', fields: ['organization_id', 'module_key', 'is_active'] },
    { name: 'idx_import_profile_signature', fields: ['source_signature'] },
  ],
});

module.exports = ImportMappingProfile;

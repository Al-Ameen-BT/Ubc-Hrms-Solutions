'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const BiometricDevice = sequelize.define('BiometricDevice', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  branchId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'branch_id' },
  deviceName: { type: DataTypes.STRING(120), allowNull: false, field: 'device_name' },
  serialNumber: { type: DataTypes.STRING(100), allowNull: false, field: 'serial_number' },
  vendor: {
    type: DataTypes.ENUM('ZKTECO', 'ESSL', 'MANTRA', 'HIKVISION', 'MATRIX', 'GENERIC_PUSH'),
    allowNull: false,
    defaultValue: 'GENERIC_PUSH',
  },
  ipAddress: { type: DataTypes.STRING(64), allowNull: true, field: 'ip_address' },
  locationLabel: { type: DataTypes.STRING(160), allowNull: true, field: 'location_label' },
  apiKeyHash: { type: DataTypes.STRING(64), allowNull: false, field: 'api_key_hash' },
  apiKeyPrefix: { type: DataTypes.STRING(16), allowNull: false, field: 'api_key_prefix' },
  status: { type: DataTypes.ENUM('ACTIVE', 'DISABLED'), allowNull: false, defaultValue: 'ACTIVE' },
  lastHeartbeatAt: { type: DataTypes.DATE, allowNull: true, field: 'last_heartbeat_at' },
  lastPunchAt: { type: DataTypes.DATE, allowNull: true, field: 'last_punch_at' },
  lastSyncCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'last_sync_count' },
  createdBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'biometric_device',
  indexes: [
    { name: 'uq_biometric_device_org_serial', unique: true, fields: ['organization_id', 'serial_number'] },
    { name: 'uq_biometric_device_key_hash', unique: true, fields: ['api_key_hash'] },
    { name: 'idx_biometric_device_branch', fields: ['organization_id', 'branch_id', 'status'] },
  ],
});

module.exports = BiometricDevice;

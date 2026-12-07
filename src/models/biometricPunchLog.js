'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const BiometricPunchLog = sequelize.define('BiometricPunchLog', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  branchId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'branch_id' },
  deviceId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'device_id' },
  employeeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'employee_id' },
  biometricUserCode: { type: DataTypes.STRING(64), allowNull: false, field: 'biometric_user_code' },
  punchAt: { type: DataTypes.DATE, allowNull: false, field: 'punch_at' },
  localDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'local_date' },
  punchType: { type: DataTypes.ENUM('IN', 'OUT', 'AUTO'), allowNull: false, defaultValue: 'AUTO', field: 'punch_type' },
  verifyMode: { type: DataTypes.ENUM('FINGERPRINT', 'FACE', 'CARD', 'PIN', 'UNKNOWN'), allowNull: false, defaultValue: 'FINGERPRINT', field: 'verify_mode' },
  syncStatus: { type: DataTypes.ENUM('RECORDED', 'UNMATCHED_EMPLOYEE', 'DUPLICATE_IGNORED'), allowNull: false, defaultValue: 'RECORDED', field: 'sync_status' },
  rawPayload: { type: DataTypes.JSON, allowNull: true, field: 'raw_payload' },
}, {
  tableName: 'biometric_punch_log',
  indexes: [
    { name: 'uq_biometric_punch_dedup', unique: true, fields: ['device_id', 'biometric_user_code', 'punch_at'] },
    { name: 'idx_biometric_punch_branch_date', fields: ['organization_id', 'branch_id', 'local_date'] },
    { name: 'idx_biometric_punch_emp_date', fields: ['employee_id', 'local_date'] },
  ],
});

module.exports = BiometricPunchLog;

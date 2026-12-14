'use strict';
const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const PROCESS_TYPES = [
  'LEAVE',
  'EXPENSE_CLAIM',
  'FINANCIAL_CHANGE',
  'TRANSFER',
  'PROMOTION',
  'PAYROLL_RUN',
];

const LEAVE_ROUTING_MODES = [
  'STRICT_SINGLE_HOLDER',
  'FIRST_ELIGIBLE_HOLDER',
  'ESCALATE_ON_VACANCY',
];

const OrgApprovalWorkflow = sequelize.define('OrgApprovalWorkflow', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  processType: { type: DataTypes.ENUM(...PROCESS_TYPES), allowNull: false, field: 'process_type' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  leaveRoutingMode: {
    type: DataTypes.ENUM(...LEAVE_ROUTING_MODES),
    allowNull: false,
    defaultValue: 'STRICT_SINGLE_HOLDER',
    field: 'leave_routing_mode',
  },
  transferStrictSeparation: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    field: 'transfer_strict_separation',
  },
  minAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'min_amount' },
  maxAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'max_amount' },
  steps: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  updatedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'updated_by' },
}, {
  tableName: 'org_approval_workflow',
  indexes: [
    { unique: true, name: 'uq_org_approval_workflow_org_process', fields: ['organization_id', 'process_type'] },
  ],
});

OrgApprovalWorkflow.PROCESS_TYPES = PROCESS_TYPES;
OrgApprovalWorkflow.LEAVE_ROUTING_MODES = LEAVE_ROUTING_MODES;

module.exports = OrgApprovalWorkflow;

'use strict';
const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

/**
 * A leave application — filed by HR or the employee, decided by an approver. See
 * services/leave.js. `days` is the inclusive calendar-day span
 * (toDate - fromDate + 1); half-day/working-day-only granularity is not
 * modelled in this first slice.
 */
const LeaveApplication = sequelize.define('LeaveApplication', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  employeeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'employee_id' },
  leaveTypeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'leave_type_id' },
  fromDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'from_date' },
  toDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'to_date' },
  days: { type: DataTypes.DECIMAL(6, 1), allowNull: false },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  status: { type: DataTypes.ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'), allowNull: false, defaultValue: 'PENDING' },
  appliedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'applied_by' },
  selectedApproverUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'selected_approver_user_id' },
  // Ordered approval steps fixed at submission: [{ level, approverUserId, decision, decidedAt, decidedBy }].
  approvalChain: { type: DataTypes.JSON, allowNull: true, field: 'approval_chain' },
  // When the current approver's 3-day window ends; null = no deadline (no approval needed, or filed before timeouts).
  approvalDueAt: { type: DataTypes.DATE, allowNull: true, field: 'approval_due_at' },
  decidedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  decisionReason: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_reason' },
}, {
  tableName: 'leave_application',
});

module.exports = LeaveApplication;

'use strict';
const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const EmployeePromotion = sequelize.define('EmployeePromotion', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  employeeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'employee_id' },

  // Target position & post/cadre
  targetPositionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'target_position_id' },
  targetBranchId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'target_branch_id' },
  targetDepartmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'target_department_id' },
  targetPostCadreId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'target_post_cadre_id' },

  // Previous position & pay snapshot
  previousPositionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'previous_position_id' },
  previousPostCadreId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'previous_post_cadre_id' },
  previousPayScaleId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'previous_pay_scale_id' },
  previousStageId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'previous_stage_id' },
  previousBasicPay: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'previous_basic_pay' },

  // Pay fixation result (Notional next stage in old scale -> >= in new scale)
  notionalBasicPay: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'notional_basic_pay' },
  newPayScaleId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'new_pay_scale_id' },
  newStageId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'new_stage_id' },
  newBasicPay: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'new_basic_pay' },
  calculationTrace: { type: DataTypes.JSON, allowNull: true, field: 'calculation_trace' },

  // Seniority & eligibility snapshot at proposal time
  seniorityRank: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'seniority_rank' },
  serviceYearsAtProposal: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'service_years_at_proposal' },
  eligibilitySnapshot: { type: DataTypes.JSON, allowNull: true, field: 'eligibility_snapshot' },

  // Optional RBAC role changes when promoted to new position
  roleChanges: { type: DataTypes.JSON, allowNull: false, field: 'role_changes' },

  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  boardResolutionRef: { type: DataTypes.STRING(128), allowNull: true, field: 'board_resolution_ref' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.ENUM('PENDING', 'APPROVED', 'REJECTED', 'ACTIVATED'), allowNull: false, defaultValue: 'PENDING' },

  preparedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'prepared_by' },
  decidedBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  decisionReason: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_reason' },
  activatedAt: { type: DataTypes.DATE, allowNull: true, field: 'activated_at' },
}, {
  tableName: 'employee_promotion',
  indexes: [
    { name: 'idx_promo_due', fields: ['status', 'effective_date'] },
    { name: 'idx_promo_emp', fields: ['organization_id', 'employee_id'] },
    { name: 'idx_promo_pos', fields: ['organization_id', 'target_position_id'] },
  ],
  hooks: {
    beforeUpdate(row) {
      const permitted = ['status', 'activatedAt', 'updatedAt'];
      if (row.previous('status') === 'PENDING') {
        permitted.push('decidedBy', 'decidedAt', 'decisionReason', 'boardResolutionRef');
      }
      if ((row.changed() || []).some(key => !permitted.includes(key)) || ['ACTIVATED', 'REJECTED'].includes(row.previous('status'))) {
        throw new Error('Promotion history and decision metadata are immutable');
      }
    },
  },
});

module.exports = EmployeePromotion;

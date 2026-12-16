'use strict';

/**
 * Idempotent additive migrations — for columns added to a model AFTER a
 * table already exists in a deployed database. `sequelize.sync()` (used by
 * db:init and /admin/setup/init-db) only creates missing TABLES; it never
 * alters an existing one, so a new column on an existing model needs to be
 * added explicitly. Each step here checks whether the column already
 * exists before adding it, so this is safe to run on every deploy — new
 * environments (nothing to add, table doesn't exist yet) and already-
 * migrated ones (columns already present) both no-op cleanly.
 *
 * Exported as a function so it can run both as a standalone script
 * (`node src/scripts/migrate.js`) and from within the token-gated
 * /admin/setup/init-db endpoint for deployments with no shell access.
 */

const { DataTypes, Op } = require('sequelize');
const {
  sequelize,
  DaRevision,
  ArrearsCase,
  LeaveApplication,
  Organization,
  OrganizationBranch,
  Employee, OrgPayrollSetting,
  User,
  EmployeeTransfer,
  PayStage,
  EmployeeCompensationAssignment,
  DpdpDocument,
  DpdpAcknowledgement,
  DpdpDataRequest,
  DpdpIncident,
  DpdpOrganizationProfile,
  OrganizationFeature,
  AllowanceType,
  DeductionType,
  DeductionTypePost,
  OverdraftSlab,
  LeaveType,
  BankRuleCatalogue,
  OrgLeaveSetting,
  EmployeeBankAccount,
  OrganizationPosition,
} = require('../models');

const StageNumberMigration = sequelize.define('StageNumberMigration', {
  key: { type: DataTypes.STRING(64), primaryKey: true },
  appliedAt: { type: DataTypes.DATE, allowNull: false, field: 'applied_at' },
}, { tableName: 'stage_number_migration', timestamps: false });
const ZERO_BASED_STAGE_MIGRATION = 'pay-stages-zero-based-v1';

async function migrateStageNumbers() {
  await StageNumberMigration.sync();
  return sequelize.transaction(async transaction => {
    const applied = await StageNumberMigration.findByPk(ZERO_BASED_STAGE_MIGRATION, { transaction, lock: transaction.LOCK.UPDATE });
    if (applied) return false;

    const [lowestStage, lowestAssignment] = await Promise.all([
      PayStage.min('stageNo', { transaction }),
      EmployeeCompensationAssignment.min('stageNo', { where: { stageNo: { [Op.ne]: null } }, transaction }),
    ]);
    if (lowestStage != null && Number(lowestStage) < 1 || lowestAssignment != null && Number(lowestAssignment) < 1) {
      throw new Error('Stage-number migration marker is missing but zero-based stage data already exists; refusing to renumber mixed data.');
    }

    // Move through a disjoint range so each scale's unique stage numbers never collide.
    await PayStage.update({ stageNo: sequelize.literal('stage_no + 1000000') }, { where: {}, transaction });
    await PayStage.update({ stageNo: sequelize.literal('stage_no - 1000001') }, { where: {}, transaction });
    await EmployeeCompensationAssignment.update(
      { stageNo: sequelize.literal('stage_no - 1') },
      { where: { stageNo: { [Op.ne]: null } }, transaction },
    );
    await StageNumberMigration.create({ key: ZERO_BASED_STAGE_MIGRATION, appliedAt: new Date() }, { transaction });
    return true;
  });
}

async function addColumnIfMissing(queryInterface, table, column, spec) {
  const desc = await queryInterface.describeTable(table);
  if (desc[column]) return false;
  const targetSpec = queryInterface.sequelize.getDialect() === 'sqlite' && spec && spec.unique
    ? { ...spec, unique: false }
    : spec;
  await queryInterface.addColumn(table, column, targetSpec);
  return true;
}

/**
 * On MySQL, repeated calls to Model.sync() create duplicate indexes for attributes
 * marked with `unique: true` (e.g. `code_2`, `code_3`, `email_2`... up to 64), eventually
 * causing ER_TOO_MANY_KEYS (max 64 keys allowed). This drops all duplicate numeric-suffixed
 * indexes so tables never hit the 64-index ceiling.
 */
async function cleanDuplicateIndexes(seq = sequelize) {
  if (seq.getDialect() !== 'mysql') return [];
  try {
    const [rows] = await seq.query(`
      SELECT DISTINCT TABLE_NAME, INDEX_NAME
      FROM information_schema.statistics
      WHERE TABLE_SCHEMA = DATABASE()
        AND INDEX_NAME != 'PRIMARY'
        AND INDEX_NAME REGEXP '_[0-9]+$'
      ORDER BY TABLE_NAME, INDEX_NAME
    `);
    const dropped = [];
    for (const row of rows) {
      try {
        await seq.query(`ALTER TABLE \`${row.TABLE_NAME}\` DROP INDEX \`${row.INDEX_NAME}\``);
        dropped.push(`${row.TABLE_NAME}.${row.INDEX_NAME}`);
      } catch (err) {
        // Safe to ignore if index already gone
      }
    }
    return dropped;
  } catch (err) {
    return [];
  }
}

/**
 * Only sync tables that do not already exist in the database, avoiding running
 * `sync()` against existing tables which would trigger duplicate index creation on MySQL.
 */
async function syncMissingTables(seq = sequelize) {
  const qi = seq.getQueryInterface();
  const rawTables = await qi.showAllTables();
  const existingTables = new Set(
    rawTables.map(t => {
      if (typeof t === 'string') return t.toLowerCase();
      if (t && typeof t === 'object') return (t.tableName || Object.values(t)[0] || '').toLowerCase();
      return String(t).toLowerCase();
    })
  );
  if (existingTables.size === 0) {
    await seq.sync();
    return;
  }
  for (const model of Object.values(seq.models)) {
    const rawName = model.getTableName();
    const tableName = (typeof rawName === 'string' ? rawName : rawName.tableName || '').toLowerCase();
    if (tableName && !existingTables.has(tableName)) {
      await model.sync();
    }
  }
}

/**
 * Column additions, in order. Run one at a time (not Promise.all): parallel
 * ALTER TABLEs against the same table can deadlock on MySQL and fail
 * outright on SQLite.
 */
const COLUMN_STEPS = [
  ['da_revision', 'prepared_by', DaRevision.rawAttributes.preparedBy],
  ['da_revision', 'approved_by', DaRevision.rawAttributes.approvedBy],
  ['da_revision', 'approved_at', DaRevision.rawAttributes.approvedAt],
  ['arrears_case', 'plan_approved_by', ArrearsCase.rawAttributes.planApprovedBy],
  ['arrears_case', 'plan_approved_at', ArrearsCase.rawAttributes.planApprovedAt],
  ['leave_application', 'selected_approver_user_id', LeaveApplication.rawAttributes.selectedApproverUserId],
  // Organisation access is opt-in; identifiers remain unmapped until explicitly resolved.
  ['organization', 'access_control_mode', Organization.rawAttributes.accessControlMode],
  ['organization', 'brand_palette', Organization.rawAttributes.brandPalette],
  ['users', 'theme_preference', User.rawAttributes.themePreference],
  ['users', 'access_version', User.rawAttributes.accessVersion],
  ['employee', 'branch_id', Employee.rawAttributes.branchId],
  ['employee', 'department_id', Employee.rawAttributes.departmentId],
  ['employee', 'position_id', Employee.rawAttributes.positionId],
  ['organization_branch', 'number', OrganizationBranch.rawAttributes.number],
  ['organization_branch', 'unit_type', OrganizationBranch.rawAttributes.unitType],
  ['organization_branch', 'status', OrganizationBranch.rawAttributes.status],
  ['organization_branch', 'display_order', OrganizationBranch.rawAttributes.displayOrder],
  ['organization_branch', 'email', OrganizationBranch.rawAttributes.email],
  // Slice: MFA
  ['users', 'mfa_enabled', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  ['users', 'mfa_secret', { type: DataTypes.STRING(255), allowNull: true }],
  ['users', 'mfa_enrolled_at', { type: DataTypes.DATE, allowNull: true }],
  ['users', 'mfa_method', User.rawAttributes.mfaMethod],
  ['users', 'mfa_email_code_hash', User.rawAttributes.mfaEmailCodeHash],
  ['users', 'mfa_email_code_expires_at', User.rawAttributes.mfaEmailCodeExpiresAt],
  ['users', 'mfa_email_code_attempts', User.rawAttributes.mfaEmailCodeAttempts],
  // Slice: licensing, contact details
  ['organization', 'license_expires_at', { type: DataTypes.DATEONLY, allowNull: true }],
  ['organization', 'license_plan', { type: DataTypes.STRING(32), allowNull: true }],
  ['organization', 'license_starts_at', { type: DataTypes.DATEONLY, allowNull: true }],
  ['organization', 'max_users', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['organization', 'max_employees', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['organization', 'license_notes', { type: DataTypes.STRING(500), allowNull: true }],
  ['organization', 'contact_email', { type: DataTypes.STRING(255), allowNull: true }],
  ['organization', 'contact_phone', { type: DataTypes.STRING(64), allowNull: true }],
  ['organization', 'website', { type: DataTypes.STRING(255), allowNull: true }],
  // Slice: bank class + pay scale library, part-time contingent employment type
  ['organization', 'bank_class', { type: DataTypes.ENUM('SPECIAL_GRADE', 'CLASS_I', 'CLASS_II', 'CLASS_III', 'CLASS_IV', 'CLASS_V'), allowNull: true }],
  ['organization', 'requires_catalogue_adoption', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  ['payroll_run', 'input_fingerprint', { type: DataTypes.STRING(64), allowNull: true }],
  ['employee', 'employment_type', { type: DataTypes.ENUM('REGULAR', 'PART_TIME_CONTINGENT'), allowNull: false, defaultValue: 'REGULAR' }],
  ['employee', 'direct_pay', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  // Slice: payroll salary structure & deductions (Phase 1). Note:
  // org_payroll_setting is a brand-new table, created automatically by
  // sequelize.sync() — no column step needed for it here.
  ['employee', 'risk_allowance', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'other_allowance', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'vpf_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: true }],
  ['employee', 'welfare_fund_opt_in', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  ['employee', 'welfare_fund_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'gsli_opt_in', { type: DataTypes.BOOLEAN, allowNull: true }],
  ['employee', 'gsli_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'pt_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'tax_regime', { type: DataTypes.ENUM('NEW', 'OLD'), allowNull: false, defaultValue: 'NEW' }],
  ['employee', 'tax_other_deductions', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'last_promotion_date', { type: DataTypes.DATEONLY, allowNull: true }],
  ['employee', 'stagnation_stages_granted', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }],
  // Slice: Medical Allowance, Bonus, Festival Advance / Overdraft / Recurring
  // Deposit. org_payroll_setting already exists as a table (from the slice
  // above), so its new columns need explicit steps; the three new
  // employee_* loan tables are brand new and created automatically by
  // sequelize.sync() — no column steps needed for them here.
  ['org_payroll_setting', 'medical_allowance_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 4000 }],
  ['org_payroll_setting', 'medical_allowance_month', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 12 }],
  ['org_payroll_setting', 'bonus_month', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 4 }],
  ['org_payroll_setting', 'bonus_result', { type: DataTypes.ENUM('PROFIT', 'LOSS'), allowNull: true }],
  ['org_payroll_setting', 'bonus_profit_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 20 }],
  ['org_payroll_setting', 'bonus_profit_max_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 16800 }],
  ['org_payroll_setting', 'bonus_loss_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 8.33 }],
  ['org_payroll_setting', 'bonus_loss_max_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 7000 }],
  // Slice: Overdraft interest rate (snapshotted per-loan), LIC, Housing
  // Loan, Vehicle Loan. employee_lic / employee_housing_loan /
  // employee_vehicle_loan are brand new tables, auto-created by
  // sequelize.sync() — no column steps needed for them here.
  ['org_payroll_setting', 'od_interest_rate_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 6.5 }],
  ['employee_overdraft', 'interest_rate_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 0 }],
  ['employee_overdraft', 'total_repayment_amount', { type: DataTypes.DECIMAL(12, 2), allowNull: true }],
  ['employee_overdraft', 'monthly_payment', { type: DataTypes.DECIMAL(12, 2), allowNull: true }],
  ['employee_housing_loan', 'total_repayment_amount', { type: DataTypes.DECIMAL(12, 2), allowNull: true }],
  ['employee_housing_loan', 'monthly_payment', { type: DataTypes.DECIMAL(12, 2), allowNull: true }],
  ['employee_vehicle_loan', 'total_repayment_amount', { type: DataTypes.DECIMAL(12, 2), allowNull: true }],
  ['employee_vehicle_loan', 'monthly_payment', { type: DataTypes.DECIMAL(12, 2), allowNull: true }],
  // Slice: employee personal/HR details, employee documents, DA
  // fixed/variable, City Compensatory & Conveyance Allowances, Vehicle Loan
  // interest rate + multiple-loans toggle, admin/HR-only loan edit/delete.
  // employee_document is a brand new table, auto-created by sequelize.sync().
  ['employee', 'father_name', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'spouse_name', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'gender', { type: DataTypes.ENUM('MALE', 'FEMALE', 'OTHER'), allowNull: true }],
  ['employee', 'blood_group', { type: DataTypes.STRING(8), allowNull: true }],
  ['employee', 'educational_qualification', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'photo_asset_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['employee', 'pan_number', { type: DataTypes.STRING(16), allowNull: true }],
  ['employee', 'uan_number', { type: DataTypes.STRING(20), allowNull: true }],
  ['employee', 'pf_number', { type: DataTypes.STRING(32), allowNull: true }],
  ['employee', 'office_email', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'personal_email', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'residence_address', { type: DataTypes.TEXT, allowNull: true }],
  ['employee', 'emergency_contact_name', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'emergency_contact_number', { type: DataTypes.STRING(20), allowNull: true }],
  ['employee', 'emergency_contact_relation', { type: DataTypes.STRING(64), allowNull: true }],
  ['employee', 'bank_name', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'bank_account_number', { type: DataTypes.STRING(32), allowNull: true }],
  ['employee', 'bank_ifsc', { type: DataTypes.STRING(16), allowNull: true }],
  ['employee', 'branch_name', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'branch_code', { type: DataTypes.STRING(32), allowNull: true }],
  ['employee', 'designation', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'department', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'grade_details', { type: DataTypes.STRING(255), allowNull: true }],
  ['employee', 'date_of_confirmation', { type: DataTypes.DATEONLY, allowNull: true }],
  ['employee', 'date_of_retirement', { type: DataTypes.DATEONLY, allowNull: true }],
  ['employee', 'da_type', { type: DataTypes.ENUM('VARIABLE', 'FIXED'), allowNull: false, defaultValue: 'VARIABLE' }],
  ['employee', 'fixed_da_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'cca_opt_in', { type: DataTypes.BOOLEAN, allowNull: true }],
  ['employee', 'cca_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'conveyance_opt_in', { type: DataTypes.BOOLEAN, allowNull: true }],
  ['employee', 'conveyance_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['org_payroll_setting', 'cca_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 }],
  ['org_payroll_setting', 'conveyance_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 }],
  ['org_payroll_setting', 'vehicle_loan_allow_multiple', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  ['org_payroll_setting', 'vehicle_loan_interest_rate_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 9 }],
  ['employee_vehicle_loan', 'interest_rate_percent', { type: DataTypes.DECIMAL(6, 3), allowNull: true }],
  // Slice: Grade Details on the payslip (PayScale's own reference figures)
  ['pay_scale', 'payable_days', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, defaultValue: 31 }],
  ['pay_scale', 'month_days', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  // Slice: PF calculation base option, GO/Service Book document uploads,
  // attendance/LOP. government_order_document / service_history_document /
  // employee_attendance are brand new tables, auto-created by
  // sequelize.sync() — no column steps needed for them here.
  ['org_payroll_setting', 'pf_calculation_base', { type: DataTypes.ENUM('BASIC', 'BASIC_PLUS_DA'), allowNull: false, defaultValue: 'BASIC' }],
  // Slice: payroll engine (a real monthly processing run — see
  // payroll_run / payroll_run_line, brand-new tables, no column steps
  // needed), audit log retention, payslip email delivery.
  ['platform_settings', 'audit_retention_days', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 180 }],
  ['payroll_run_line', 'payslip_emailed_at', { type: DataTypes.DATE, allowNull: true }],
  ['payroll_run_line', 'payslip_email_error', { type: DataTypes.STRING(500), allowNull: true }],
  // Slice: configurable retirement age, per-organisation mandatory employee
  // fields, Organisation Profile (bank identity + board members — new
  // organization_branch / organization_board_member tables, no column
  // steps needed for them), Aadhaar number, document header/footer.
  ['org_payroll_setting', 'retirement_age', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 58 }],
  // Slice: Welfare fund statutory deductions and slab values
  ['org_payroll_setting', 'welfare_fund_rule', { type: DataTypes.ENUM('SLAB', 'FLAT'), allowNull: false, defaultValue: 'SLAB' }],
  ['org_payroll_setting', 'welfare_fund_threshold', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 10000 }],
  ['org_payroll_setting', 'welfare_fund_above_employee', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 300 }],
  ['org_payroll_setting', 'welfare_fund_above_employer', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 250 }],
  ['org_payroll_setting', 'welfare_fund_below_employee', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 250 }],
  ['org_payroll_setting', 'welfare_fund_below_employer', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 200 }],
  ['org_payroll_setting', 'welfare_fund_base_employee', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 45 }],
  ['org_payroll_setting', 'welfare_fund_base_employer', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 45 }],
  ['organization', 'mandatory_employee_fields', { type: DataTypes.JSON, allowNull: true }],
  ['organization', 'established_year', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['organization', 'registration_number', { type: DataTypes.STRING(128), allowNull: true }],
  ['organization', 'rbi_license_number', { type: DataTypes.STRING(128), allowNull: true }],
  ['organization', 'rbi_license_date', { type: DataTypes.DATEONLY, allowNull: true }],
  ['organization', 'gstn', { type: DataTypes.STRING(32), allowNull: true }],
  ['organization', 'pan_number', { type: DataTypes.STRING(16), allowNull: true }],
  ['employee', 'aadhaar_number', { type: DataTypes.STRING(16), allowNull: true }],
  // Slice: DA Arrears Management. da_revision / da_revision_document /
  // arrears_case / arrears_month_detail / arrears_installment were all
  // brand-new tables when this module first shipped — no column steps
  // needed for their original columns. This entry is for a FOLLOW-UP
  // change (arrears are paid separately from salary, not through a payroll
  // run — see services/arrears.js): two new columns on the
  // already-existing arrears_installment table.
  ['arrears_installment', 'paid_by', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['arrears_installment', 'service_history_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  // Slice: custom Allowance master, Year-End Process, Leave Policy, multi
  // bank account. allowance_type / allowance_type_post / year_end_closure /
  // leave_type / employee_leave_balance / leave_application /
  // employee_bank_account are all brand-new tables — no column steps
  // needed for their own columns. These are the new columns added to
  // ALREADY-EXISTING tables.
  ['org_payroll_setting', 'year_type', { type: DataTypes.ENUM('CALENDAR', 'FINANCIAL'), allowNull: false, defaultValue: 'FINANCIAL' }],
  ['org_leave_setting', 'leave_year_cycle', { type: DataTypes.ENUM('CALENDAR', 'FINANCIAL'), allowNull: false, defaultValue: 'CALENDAR' }],
  ['employee', 'salary_credit_account_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['employee_overdraft', 'account_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  ['employee_recurring_deposit', 'account_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
  // Slice: per-organisation custom domain (CNAME). Two additive columns on
  // the existing `organization` table so a bank can be served on its own
  // subdomain instead of /o/<CODE>. Uniqueness is enforced in the route
  // layer (case-insensitive clash check) rather than a UNIQUE index here —
  // SQLite's ALTER TABLE cannot add one, and duplicates would have to exist
  // only from a manual DB edit, which the route check already prevents.
  ['organization', 'custom_domain', { type: DataTypes.STRING(255), allowNull: true }],
  ['organization', 'custom_domain_verified_at', { type: DataTypes.DATE, allowNull: true }],
  // Slice: HRA calculation basis (PERCENT vs FIXED), fixed HRA amount, and ceiling/max amount
  ['org_payroll_setting', 'hra_type', { type: DataTypes.ENUM('PERCENT', 'FIXED'), allowNull: false, defaultValue: 'PERCENT' }],
  ['org_payroll_setting', 'hra_fixed_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['org_payroll_setting', 'hra_max_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  ['employee', 'hra_type', { type: DataTypes.ENUM('PERCENT', 'FIXED'), allowNull: false, defaultValue: 'PERCENT' }],
  ['employee', 'fixed_hra_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
  // Controlled catalogue and employee import pipelines.
  ['employee', 'physically_handicapped', Employee.rawAttributes.physicallyHandicapped],
  ['employee', 'education_verified', Employee.rawAttributes.educationVerified],
  ['employee_bank_account', 'cbs_branch_code', EmployeeBankAccount.rawAttributes.cbsBranchCode],
  ['employee_bank_account', 'cbs_account_type', EmployeeBankAccount.rawAttributes.cbsAccountType],
  ['employee_bank_account', 'pay_mode', EmployeeBankAccount.rawAttributes.payMode],
  ['allowance_type', 'calculation_type', AllowanceType.rawAttributes.calculationType],
  ['allowance_type', 'percentage_base', AllowanceType.rawAttributes.percentageBase],
  ['allowance_type', 'percentage_value', AllowanceType.rawAttributes.percentageValue],
  ['allowance_type', 'max_amount', AllowanceType.rawAttributes.maxAmount],
  ['allowance_type', 'requires_employee_flag', AllowanceType.rawAttributes.requiresEmployeeFlag],
  ['allowance_type', 'catalogue_id', AllowanceType.rawAttributes.catalogueId],
  ['allowance_type', 'catalogue_rule_code', AllowanceType.rawAttributes.catalogueRuleCode],
  ['allowance_type', 'customizable_fields', AllowanceType.rawAttributes.customizableFields],
  ['deduction_type', 'catalogue_id', DeductionType.rawAttributes.catalogueId],
  ['deduction_type', 'catalogue_rule_code', DeductionType.rawAttributes.catalogueRuleCode],
  ['deduction_type', 'customizable_fields', DeductionType.rawAttributes.customizableFields],
  ['leave_type', 'attendance_days_per_credit', LeaveType.rawAttributes.attendanceDaysPerCredit],
  ['leave_type', 'catalogue_id', LeaveType.rawAttributes.catalogueId],
  ['leave_type', 'catalogue_rule_code', LeaveType.rawAttributes.catalogueRuleCode],
  ['leave_type', 'customizable_fields', LeaveType.rawAttributes.customizableFields],
  ['bank_rule_catalogue', 'source_workbook_sha256', BankRuleCatalogue.rawAttributes.sourceWorkbookSha256],
  ['bank_rule_catalogue', 'source_workbook_filename', BankRuleCatalogue.rawAttributes.sourceWorkbookFilename],
  // Slice: Leave calculation settings & sandwich rule (common holidays included in leaves other than CL and LOP)
  ['leave_type', 'include_holidays', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  ['leave_type', 'is_lop', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
  // Slice: DPDP document, data request, and incident management tracking columns
  ['dpdp_document', 'body_ml', DpdpDocument.rawAttributes.bodyMl],
  ['dpdp_document', 'summary_ml', DpdpDocument.rawAttributes.summaryMl],
  ['dpdp_data_request', 'case_id', DpdpDataRequest.rawAttributes.caseId],
  ['dpdp_data_request', 'principal_type', DpdpDataRequest.rawAttributes.principalType],
  ['dpdp_data_request', 'principal_reference', DpdpDataRequest.rawAttributes.principalReference],
  ['dpdp_data_request', 'principal_name', DpdpDataRequest.rawAttributes.principalName],
  ['dpdp_data_request', 'principal_contact', DpdpDataRequest.rawAttributes.principalContact],
  ['dpdp_data_request', 'owner_user_id', DpdpDataRequest.rawAttributes.ownerUserId],
  ['dpdp_data_request', 'identity_verified_at', DpdpDataRequest.rawAttributes.identityVerifiedAt],
  ['dpdp_data_request', 'identity_verified_by', DpdpDataRequest.rawAttributes.identityVerifiedBy],
  ['dpdp_data_request', 'identity_verification_method', DpdpDataRequest.rawAttributes.identityVerificationMethod],
  ['dpdp_data_request', 'due_at', DpdpDataRequest.rawAttributes.dueAt],
  ['dpdp_data_request', 'closed_at', DpdpDataRequest.rawAttributes.closedAt],
  ['dpdp_incident', 'aware_at', DpdpIncident.rawAttributes.awareAt],
  ['dpdp_incident', 'board_detailed_due_at', DpdpIncident.rawAttributes.boardDetailedDueAt],
  ['dpdp_incident', 'root_cause', DpdpIncident.rawAttributes.rootCause],
  ['dpdp_incident', 'corrective_actions', DpdpIncident.rawAttributes.correctiveActions],
  ['dpdp_incident', 'affected_principal_notification_status', DpdpIncident.rawAttributes.affectedPrincipalNotificationStatus],
  ['dpdp_incident', 'board_notification_status', DpdpIncident.rawAttributes.boardNotificationStatus],
  ['organization_position', 'min_service_years', OrganizationPosition.rawAttributes.minServiceYears],
  ['organization_position', 'required_qualification', OrganizationPosition.rawAttributes.requiredQualification],
  ['organization_position', 'eligible_from_post_cadre_id', OrganizationPosition.rawAttributes.eligibleFromPostCadreId],
  ['organization_position', 'target_pay_scale_id', OrganizationPosition.rawAttributes.targetPayScaleId],
  // Slice: PF wage ceilings, EPS/EPF employer split and per-employee applicability
  ['org_payroll_setting', 'pf_employee_wage_ceiling', OrgPayrollSetting.rawAttributes.pfEmployeeWageCeiling],
  ['org_payroll_setting', 'pf_employer_wage_ceiling', OrgPayrollSetting.rawAttributes.pfEmployerWageCeiling],
  ['org_payroll_setting', 'pf_eps_percent', OrgPayrollSetting.rawAttributes.pfEpsPercent],
  ['org_payroll_setting', 'pf_eps_wage_ceiling', OrgPayrollSetting.rawAttributes.pfEpsWageCeiling],
  ['employee', 'pf_applicable', Employee.rawAttributes.pfApplicable],
  ['employee', 'eps_applicable', Employee.rawAttributes.epsApplicable],
  // Slice: DA/leave pay rules and post promotion cycles
  ['org_payroll_setting', 'da_protected_basic_limit', OrgPayrollSetting.rawAttributes.daProtectedBasicLimit],
  ['org_payroll_setting', 'leave_deducts_basic', OrgPayrollSetting.rawAttributes.leaveDeductsBasic],
  ['post_cadre', 'promotion_cycle_years', { type: DataTypes.JSON, allowNull: true }],
  ['users', 'platform_capabilities', User.rawAttributes.platformCapabilities],
];

/**
 * Column WIDENINGS — changing an existing column's allowed values (e.g. a
 * new ENUM option). Unlike COLUMN_STEPS these aren't additive (the column
 * is already there), so there's nothing to "skip if present"; they're
 * safe to re-run every time instead, since re-applying the same
 * (already-widened) definition is a no-op on a dialect (e.g. MySQL) whose
 * ALTER TABLE ... MODIFY COLUMN changes only that column in place.
 *
 * SQLite has no such in-place ALTER COLUMN: Sequelize's sqlite
 * queryInterface.changeColumn() works around this by rebuilding the WHOLE
 * table (new table with the target column def, copy rows, drop, rename) —
 * and, in this sequelize version, that rebuild does not faithfully carry
 * over a COMPOSITE unique index (e.g. employee's (organization_id,
 * emp_code)): it silently turns it into two separate single-column UNIQUE
 * constraints (breaking "one employee per empCode per organisation" into
 * "one employee per organisation" and "one employee per empCode" globally)
 * and drops AUTOINCREMENT / ON DELETE CASCADE along the way. That's a
 * data-integrity-breaking rewrite, not a safe no-op, so on SQLite these
 * steps are skipped entirely — a dev SQLite DB created (or recreated) via
 * sequelize.sync() already has the wider type straight from the model
 * definition (and SQLite's TEXT-backed "ENUM" is unchecked at the storage
 * layer anyway), so there is nothing to widen there in the first place.
 */
const ENUM_WIDEN_STEPS = [
  // DA type gained a third option ('BOTH' = variable + fixed together).
  ['employee', 'da_type', { type: DataTypes.ENUM('VARIABLE', 'FIXED', 'BOTH'), allowNull: false, defaultValue: 'VARIABLE' }],
  // Service Book event types gained DA_ARREARS_PAYMENT (posted automatically
  // when an arrears installment is paid — see services/arrears.js#payInstallment).
  ['employee_service_history', 'event_type', {
    type: DataTypes.ENUM(
      'APPOINTMENT', 'PROBATION', 'CONFIRMATION', 'INCREMENT', 'PROMOTION',
      'TRANSFER', 'HIGHER_GRADE', 'PAY_REVISION', 'SUSPENSION', 'LWA',
      'BREAK_IN_SERVICE', 'DISCIPLINARY', 'RETIREMENT', 'DA_ARREARS_PAYMENT', 'OTHER'
    ),
    allowNull: false,
  }],
  ['organization_responsibility_assignment', 'responsibility', {
    type: DataTypes.ENUM('BRANCH_MANAGER', 'SENIOR_MANAGER', 'GENERAL_MANAGER', 'DATA_PROTECTION_OFFICER'),
    allowNull: false,
  }],
  ['leave_type', 'accrual_method', LeaveType.rawAttributes.accrualMethod],
  ['leave_type', 'code', LeaveType.rawAttributes.code],
];

async function migrate() {
  const qi = sequelize.getQueryInterface();
  const added = [];
  if (sequelize.getDialect() === 'mysql') {
    const droppedIndexes = await cleanDuplicateIndexes(sequelize);
    if (droppedIndexes.length) added.push(`cleaned_duplicate_indexes(${droppedIndexes.length})`);
  }
  // Sync missing tables non-destructively without re-adding indexes to existing tables
  await syncMissingTables(sequelize);
  await OrgLeaveSetting.sync().catch(() => {});
  await LeaveType.update({ includeHolidays: true }, { where: { code: ['EL', 'HPL', 'ML'], includeHolidays: false } }).catch(() => {});
  for (const [table, column, spec] of COLUMN_STEPS) {
    // eslint-disable-next-line no-await-in-loop
    if (await addColumnIfMissing(qi, table, column, spec)) added.push(`${table}.${column}`);
  }
  const indexes = await qi.showIndex('organization_branch');
  for (const index of OrganizationBranch.options.indexes) {
    if (!indexes.some(existing => existing.name === index.name)) {
      await qi.addIndex('organization_branch', index.fields, index);
      added.push(`organization_branch.${index.name}`);
    }
  }
  for (const [table, index] of [
    ['allowance_type', { name: 'uq_allowance_catalogue_rule', unique: true, fields: ['organization_id', 'catalogue_rule_code'] }],
    ['deduction_type', { name: 'uq_deduction_catalogue_rule', unique: true, fields: ['organization_id', 'catalogue_rule_code'] }],
    ['bank_rule_catalogue', { name: 'uq_catalogue_class_workbook', unique: true, fields: ['bank_class', 'source_workbook_sha256'] }],
  ]) {
    const existing = await qi.showIndex(table);
    if (!existing.some(currentIndex => currentIndex.name === index.name)) {
      await qi.addIndex(table, index.fields, index);
      added.push(`${table}.${index.name}`);
    }
  }
  if (sequelize.getDialect() !== 'sqlite') {
    for (const [table, column, spec] of ENUM_WIDEN_STEPS) {
      // eslint-disable-next-line no-await-in-loop
      await qi.changeColumn(table, column, spec).catch(() => {});
    }
  }
  if (await migrateStageNumbers()) added.push('data.pay_stages_zero_based');
  return added;
}

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      console.log(`Connected (${sequelize.getDialect()}). Checking for missing columns...`);
      const added = await migrate();
      console.log(added.length ? `Added: ${added.join(', ')}` : 'Nothing to add — already up to date.');
      await sequelize.close();
    } catch (err) {
      console.error('migrate failed:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = { migrate, migrateStageNumbers, cleanDuplicateIndexes, syncMissingTables };

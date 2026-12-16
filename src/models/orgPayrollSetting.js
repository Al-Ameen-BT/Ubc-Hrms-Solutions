'use strict';
const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

/**
 * One row per organisation — the configurable rates/limits behind the
 * salary components on the Employee form (DA%, HRA%, PF%, GSLI, OD limits,
 * Professional Tax schedule, stagnation-increment rule). Never hard-coded:
 * every bank can set its own values, and a KSR rate revision is a settings
 * change, not a code change. Created lazily with defaults on first read —
 * see services/payrollSettings.js.
 */
const OrgPayrollSetting = sequelize.define('OrgPayrollSetting', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, unique: true, field: 'organization_id' },

  // Earnings
  daPercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 1.2, field: 'da_percent' },
  hraType: { type: DataTypes.ENUM('PERCENT', 'FIXED'), allowNull: false, defaultValue: 'PERCENT', field: 'hra_type' },
  hraPercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 10, field: 'hra_percent' },
  hraFixedAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'hra_fixed_amount' },
  hraMaxAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'hra_max_amount' },

  // Basic pay up to this amount keeps full DA on unpaid/part-paid leave; above it DA follows the Basic paid. NULL/0 = no protection.
  daProtectedBasicLimit: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'da_protected_basic_limit' },
  // Deduct Basic for approved leave using each leave type's paidPercent.
  leaveDeductsBasic: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'leave_deducts_basic' },

  // Provident Fund — contribution base is configurable: some banks compute
  // PF (and VPF) on Basic alone, others on Basic+DA (the more common
  // statutory convention). Defaults to BASIC, matching how this product has
  // always computed it, so existing organisations see no change unless they
  // switch it.
  pfEmployeePercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 12, field: 'pf_employee_percent' },
  pfEmployerPercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 12, field: 'pf_employer_percent' },
  pfCalculationBase: { type: DataTypes.ENUM('BASIC', 'BASIC_PLUS_DA'), allowNull: false, defaultValue: 'BASIC', field: 'pf_calculation_base' },
  // Monthly PF wage ceilings; NULL/0 = contribute on full wages.
  pfEmployeeWageCeiling: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'pf_employee_wage_ceiling' },
  pfEmployerWageCeiling: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'pf_employer_wage_ceiling' },
  // Part of the employer share that goes to pension (EPS); the rest is EPF. NULL/0 = no split.
  pfEpsPercent: { type: DataTypes.DECIMAL(6, 3), allowNull: true, field: 'pf_eps_percent' },
  pfEpsWageCeiling: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 25000, field: 'pf_eps_wage_ceiling' },

  // Group Savings Linked Insurance — only employees who joined before the
  // cutoff date are eligible; the amount is a flat fee the bank can change.
  gsliAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 20, field: 'gsli_amount' },
  gsliCutoffDate: { type: DataTypes.DATEONLY, allowNull: false, defaultValue: '2014-09-01', field: 'gsli_cutoff_date' },

  // Welfare Fund — Kerala Co-operative / Banking statutory welfare fund
  // Standard deduction is ₹45 for employee and employer.
  // Slab based on Basic + DA:
  // If Basic + DA > 10,000: employee = ₹300, employer = ₹250.
  // If Basic + DA <= 10,000: employee = ₹250, employer = ₹200.
  welfareFundRule: { type: DataTypes.ENUM('SLAB', 'FLAT'), allowNull: false, defaultValue: 'SLAB', field: 'welfare_fund_rule' },
  welfareFundThreshold: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 10000, field: 'welfare_fund_threshold' },
  welfareFundAboveEmployee: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 300, field: 'welfare_fund_above_employee' },
  welfareFundAboveEmployer: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 250, field: 'welfare_fund_above_employer' },
  welfareFundBelowEmployee: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 250, field: 'welfare_fund_below_employee' },
  welfareFundBelowEmployer: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 200, field: 'welfare_fund_below_employer' },
  welfareFundBaseEmployee: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 45, field: 'welfare_fund_base_employee' },
  welfareFundBaseEmployer: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 45, field: 'welfare_fund_base_employer' },

  // Professional Tax — schedule only; the amount itself is entered per
  // employee (no statutory slab table is built in — see Employee.ptAmount).
  ptSchedule: { type: DataTypes.ENUM('MONTHLY', 'HALF_YEARLY'), allowNull: false, defaultValue: 'HALF_YEARLY', field: 'pt_schedule' },
  ptMonth1: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 8, field: 'pt_month1' }, // August
  ptMonth2: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 2, field: 'pt_month2' }, // February

  // Legacy overdraft settings retained for existing data. New overdrafts use
  // a fixed minimum offer of (Basic + DA) × 15 and a maximum of 84 months.
  odMultiplier: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 15, field: 'od_multiplier' },
  odMaxAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 400000, field: 'od_max_amount' },
  odMaxRepayMonths: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 84, field: 'od_max_repay_months' },
  odInterestRatePercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 6.5, field: 'od_interest_rate_percent' },

  // Festival Advance: up to 1 month (Basic+DA), repaid within this many months
  festivalAdvanceRepayMonths: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 10, field: 'festival_advance_repay_months' },

  // Stagnation increment: an employee with no promotion for this many years
  // gets this many extra stages on their current pay scale (see
  // services/payslip.js / the Service Book "higher grade" event).
  stagnationYears: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 8, field: 'stagnation_years' },
  stagnationExtraStages: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 2, field: 'stagnation_extra_stages' },

  // Medical Allowance: a flat once-a-year amount, paid entirely in one month.
  medicalAllowanceAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 4000, field: 'medical_allowance_amount' },
  medicalAllowanceMonth: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 12, field: 'medical_allowance_month' }, // December

  // Bonus: once a year (default April), formula depends on the bank's
  // declared financial result for the year — set here by the Org Admin
  // before that month's payroll. NULL = not yet declared (no bonus paid).
  bonusMonth: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 4, field: 'bonus_month' }, // April
  bonusResult: { type: DataTypes.ENUM('PROFIT', 'LOSS'), allowNull: true, field: 'bonus_result' },
  bonusProfitPercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 20, field: 'bonus_profit_percent' }, // legacy setting, ignored by payroll
  bonusProfitMaxAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 16800, field: 'bonus_profit_max_amount' },
  bonusLossPercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 8.33, field: 'bonus_loss_percent' },
  bonusLossMaxAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 7000, field: 'bonus_loss_max_amount' },

  // City Compensatory Allowance / Conveyance Allowance — both optional, off
  // by default (amount 0). An employee is paid the org default unless they
  // have their own ccaOptIn/ccaAmount override (see Employee model).
  ccaAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0, field: 'cca_amount' },
  conveyanceAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0, field: 'conveyance_amount' },

  // Vehicle Loan: off by default, matching how the product has worked so
  // far (one at a time). An org admin can turn this on once the bank wants
  // to allow employees more than one simultaneous Vehicle Loan.
  vehicleLoanAllowMultiple: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'vehicle_loan_allow_multiple' },
  vehicleLoanInterestRatePercent: { type: DataTypes.DECIMAL(6, 3), allowNull: false, defaultValue: 9, field: 'vehicle_loan_interest_rate_percent' },

  // Standard retirement age (years from DOB) — used to auto-calculate every
  // employee's Date of Retirement (services/loans.js retirementDate()) when
  // Employee.dateOfRetirement isn't explicitly set/overridden for that
  // person. Kerala UCBs vary on this, so it's per-organisation, not a
  // platform-wide constant.
  retirementAge: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 58, field: 'retirement_age' },

  // Year-End Process: which 12-month window this organisation treats as
  // its "year" for year-end closing/reporting — CALENDAR (1 Jan-31 Dec) or
  // FINANCIAL (1 Apr-31 Mar, the common Indian financial year). See
  // services/yearEnd.js yearBounds()/yearLabelFor().
  yearType: { type: DataTypes.ENUM('CALENDAR', 'FINANCIAL'), allowNull: false, defaultValue: 'FINANCIAL', field: 'year_type' },
}, {
  tableName: 'org_payroll_setting',
});

module.exports = OrgPayrollSetting;

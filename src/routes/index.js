'use strict';

const express = require('express');
const crudRouter = require('./crudFactory');
const { PostCadre, GovernmentOrder, RuleReference, PayScale } = require('../models');

const router = express.Router();

// Public (no token): branding for the login pages.
router.use('/public', require('./public'));

// Sign-in, MFA, password reset.
router.use('/auth', require('./auth'));
const deviceRoutes = require('./employeeDevices');
router.use('/me/devices', deviceRoutes.employee);
router.use('/mobile', deviceRoutes.mobile);
router.use('/me/exams', require('./meExams'));
router.use('/me', require('./me'));
router.use('/notifications', require('./notifications'));
router.use('/biometric', require('./biometricPush'));

// Super Admin platform administration.
router.use('/admin/exams', require('./adminExams'));
router.use('/admin/cyber-security', require('./adminCyberSecurity'));
router.use('/admin', require('./admin'));
router.use('/admin/bank-rule-catalogue', require('./bankRuleCatalogue'));

// An Org Admin's own organisation settings.
router.use('/org/dpdp', require('./dpdp'));
router.use('/org/cyber-security', require('./orgCyberSecurity'));
router.use('/org/exams', require('./orgExams'));
router.use('/org/employee-policy', require('./orgEmployeePolicy'));
router.use('/org/catalogue-adoptions', require('./orgCatalogueAdoption'));
router.use('/org/compensation', require('./orgCompensation'));
router.use('/org/financial-changes', require('./orgFinancialChanges'));
router.use('/org/imports/employee-financial', require('./employeeFinancialImport'));
router.use('/org/imports/employee-onboarding', require('./employeeOnboardingImport'));
router.use('/org/holidays', require('./orgHolidays'));
router.use('/org/time', require('./orgTime'));
router.use('/org/expenses', require('./orgExpenses'));
router.use('/org/structure', require('./orgStructure'));
router.use('/org/transfers', require('./orgTransfers'));
router.use('/org/promotions', require('./orgPromotions'));
router.use('/org/approval-workflows', require('./orgApprovalWorkflows'));
router.use('/org', require('./orgRoles'));
router.use('/org', require('./orgStructure').legacy);
router.use('/org', require('./orgSettings'));

// Org user management (Org Admin for own org; Super Admin for any).
router.use('/organizations/:orgId/users', require('./orgUsers'));

// ---------------------------------------------------------- master data
// All tenant-scoped via crudFactory. Default roles: read = every staff role
// except EMPLOYEE; write = ORG_ADMIN, HR_ADMIN (SUPER_ADMIN always).

router.use('/post-cadres', crudRouter(PostCadre, {
  fields: ['organizationId', 'code', 'name', 'cadre', 'cadreLevel', 'parentPostId', 'defaultPayScaleId', 'promotionCycleYears', 'status'],
  softDeleteValue: 'INACTIVE',
  refs: { parentPostId: PostCadre, defaultPayScaleId: PayScale },
  readPermission: ['structure.view', 'positions.view', 'hr.view', 'compensation.view'],
  writeSuperAdminOnly: true,
}));

// Uploaded scan for a GO — fixed sub-paths, mounted BEFORE the generic
// crudRouter below so they aren't swallowed by its /:id routes.
router.use('/government-orders', require('./governmentOrderDocuments'));

router.use('/government-orders', crudRouter(GovernmentOrder, {
  fields: ['organizationId', 'goNumber', 'goDate', 'issuingAuthority', 'subject', 'documentUrl', 'description', 'status'],
  softDeleteValue: 'SUPERSEDED',
}));

router.use('/ksr-rules', crudRouter(RuleReference, {
  fields: [
    'organizationId', 'ruleType', 'title', 'part', 'chapter', 'ruleNumber',
    'applicableEmployeeCategory', 'applicablePostCadreId', 'conditions', 'calculationMethod',
    'governmentOrderId', 'goNumber', 'goDate', 'issuingAuthority', 'documentUrl', 'description',
    'isVerified', 'status', 'effectiveFrom', 'effectiveTo',
  ],
  softDeleteValue: 'SUPERSEDED',
  refs: { applicablePostCadreId: PostCadre, governmentOrderId: GovernmentOrder },
}));

const payScales = require('./payScales');
router.use('/pay-revisions', payScales.revisions);
router.use('/pay-scales', payScales.scales);

router.use('/allowance-types', require('./allowanceTypes'));
router.use('/deduction-types', require('./deductionTypes'));
router.use('/overdraft-slabs', require('./overdraftSlabs'));

// Intelligent bulk data import engine.
router.use('/imports', require('../modules/intelligent-import/router'));

// Leave Policy / Leave Management — see routes/leave.js
const leaveRoutes = require('./leave');
router.use('/leave-types', leaveRoutes.types);
router.use('/leave-applications', leaveRoutes.applications);
router.use('/leave-settings', leaveRoutes.leaveSettings);
const serviceBook = require('./serviceBook');
router.use('/employees', serviceBook);
router.use('/employees', leaveRoutes.employeeLeave);
router.use('/employees', serviceBook.employeeCrud);

router.use('/organizations/:orgId/payroll-runs', require('./payroll'));
router.use('/organizations/:orgId/year-end', require('./yearEnd'));
router.use('/organizations/:orgId/reports', require('./reports'));

// DA Arrears Management — see routes/arrears.js
const arrearsRoutes = require('./arrears');
router.use('/da-revisions', arrearsRoutes.revisions);
router.use('/arrears-cases', arrearsRoutes.cases);

module.exports = router;

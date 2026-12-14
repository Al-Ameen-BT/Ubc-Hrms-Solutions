'use strict';

const sequelize = require('../config/sequelize');

const Organization = require('./organization');
const GovernmentOrder = require('./governmentOrder');
const RuleReference = require('./ruleReference');
const RuleAmendment = require('./ruleAmendment');
const PostCadre = require('./postCadre');
const PayRevision = require('./payRevision');
const PayScale = require('./payScale');
const PayStage = require('./payStage');
const IncrementPolicy = require('./incrementPolicy');
const PayFixationPolicy = require('./payFixationPolicy');
const Employee = require('./employee');
const EmployeeServiceEvent = require('./employeeServiceEvent');
const EmployeeIncrementStatus = require('./employeeIncrementStatus');
const EmployeePayHistory = require('./employeePayHistory');
const EmployeeServiceHistory = require('./employeeServiceHistory');
const User = require('./user');
const PlatformSetting = require('./platformSetting');
const BrandAsset = require('./brandAsset');
const SmtpConfig = require('./smtpConfig');
const PasswordResetToken = require('./passwordResetToken');
const AuditLog = require('./auditLog');
const OrgPayrollSetting = require('./orgPayrollSetting');
const EmployeeFestivalAdvance = require('./employeeFestivalAdvance');
const EmployeeOverdraft = require('./employeeOverdraft');
const EmployeeRecurringDeposit = require('./employeeRecurringDeposit');
const EmployeeLic = require('./employeeLic');
const EmployeeHousingLoan = require('./employeeHousingLoan');
const EmployeeVehicleLoan = require('./employeeVehicleLoan');
const EmployeeDocument = require('./employeeDocument');
const GovernmentOrderDocument = require('./governmentOrderDocument');
const ServiceHistoryDocument = require('./serviceHistoryDocument');
const EmployeeAttendance = require('./employeeAttendance');
const PayrollRun = require('./payrollRun');
const OrganizationBranch = require('./organizationBranch');
const OrganizationDepartment = require('./organizationDepartment');
const OrganizationPosition = require('./organizationPosition');
const EmployeeOrganizationAssignment = require('./employeeOrganizationAssignment');
const OrganizationResponsibilityAssignment = require('./organizationResponsibilityAssignment');
const OrgApprovalWorkflow = require('./orgApprovalWorkflow');
const OrganizationRole = require('./organizationRole');
const OrganizationRolePermission = require('./organizationRolePermission');
const UserRoleAssignment = require('./userRoleAssignment');
const UserRoleBranch = require('./userRoleBranch');
const UserRoleDepartment = require('./userRoleDepartment');
const OrganizationBoardMember = require('./organizationBoardMember');
const PayrollRunLine = require('./payrollRunLine');
const OrganizationDocument = require('./organizationDocument');
const DaRevision = require('./daRevision');
const DaRevisionDocument = require('./daRevisionDocument');
const ArrearsCase = require('./arrearsCase');
const ArrearsMonthDetail = require('./arrearsMonthDetail');
const ArrearsInstallment = require('./arrearsInstallment');
const AllowanceType = require('./allowanceType');
const AllowanceTypePost = require('./allowanceTypePost');
const DeductionType = require('./deductionType');
const DeductionTypePost = require('./deductionTypePost');
const OverdraftSlab = require('./overdraftSlab');
const YearEndClosure = require('./yearEndClosure');
const LeaveYearEndSnapshot = require('./leaveYearEndSnapshot');
const LeaveType = require('./leaveType');
const OrgLeaveSetting = require('./orgLeaveSetting');
const EmployeeLeaveBalance = require('./employeeLeaveBalance');
const LeaveApplication = require('./leaveApplication');
const EmployeeBankAccount = require('./employeeBankAccount');
const EmployeeOfficeInformation = require('./employeeOfficeInformation');
const EmployeeServiceInformation = require('./employeeServiceInformation');
const EmployeeContactAddress = require('./employeeContactAddress');
const EmployeePayrollAdjustment = require('./employeePayrollAdjustment');
const BankRuleCatalogue = require('./bankRuleCatalogue');
const OrganizationCatalogueAdoption = require('./organizationCatalogueAdoption');
const EmployeeCompensationAssignment = require('./employeeCompensationAssignment');
const EmployeeTransfer = require('./employeeTransfer');
const EmployeePromotion = require('./employeePromotion');
const EmployeePolicy = require('./employeePolicy');
const EmployeePolicyAcknowledgement = require('./employeePolicyAcknowledgement');
const OrganizationHoliday = require('./organizationHoliday');
const EmployeeTimeEntry = require('./employeeTimeEntry');
const ExpenseClaim = require('./expenseClaim');
const ExpenseReceipt = require('./expenseReceipt');
const FinancialChangeProposal = require('./financialChangeProposal');
const { CyberSecuritySetting, CyberSecurityTrainingRecord, CyberSecurityModule, CyberSecurityQuestion } = require('./cyberSecurity');
const {
  ExamCourse, ExamCourseModule, ExamQuestion, ExamTemplate, ExamOrgPolicy, ExamAssignment, ExamAttempt,
} = require('./examManagement');
const EmployeeMobileDevice = require('./employeeMobileDevice');
const EmployeeDeviceLink = require('./employeeDeviceLink');
const DpdpDocument = require('./dpdpDocument');
const DpdpAcknowledgement = require('./dpdpAcknowledgement');
const DpdpDataRequest = require('./dpdpDataRequest');
const DpdpIncident = require('./dpdpIncident');
const DpdpOrganizationProfile = require('./dpdpOrganizationProfile');
const DpdpRetentionRule = require('./dpdpRetentionRule')(sequelize);
const DpdpProcessingActivity = require('./dpdpProcessingActivity');
const DpdpProcessor = require('./dpdpProcessor');
const DpdpSharingEvent = require('./dpdpSharingEvent');
const DpdpControlAssessment = require('./dpdpControlAssessment');
const DpdpConsentPurpose = require('./dpdpConsentPurpose');
const DpdpConsentRecord = require('./dpdpConsentRecord');
const DpdpRequestEvent = require('./dpdpRequestEvent');
const DpdpNomination = require('./dpdpNomination');
const DpdpRetentionProposal = require('./dpdpRetentionProposal');
const DpdpDeletionResult = require('./dpdpDeletionResult');
const NotificationBroadcast = require('./notificationBroadcast');
const UserNotification = require('./userNotification');
const PushSubscription = require('./pushSubscription');
const OrganizationFeature = require('./organizationFeature');
const BootstrapAdminHandover = require('./bootstrapAdminHandover');
const BiometricDevice = require('./biometricDevice');
const BiometricPunchLog = require('./biometricPunchLog');
const ImportJob = require('./importJob');
const ImportMappingProfile = require('./importMappingProfile');
const ImportStagingRecord = require('./importStagingRecord');
const ImportValidationError = require('./importValidationError');
const ImportExecutionLedger = require('./importExecutionLedger');
const ImportAuditLog = require('./importAuditLog');

Organization.hasMany(BiometricDevice, { foreignKey: 'organizationId' });
BiometricDevice.belongsTo(Organization, { foreignKey: 'organizationId' });
OrganizationBranch.hasMany(BiometricDevice, { foreignKey: 'branchId' });
BiometricDevice.belongsTo(OrganizationBranch, { foreignKey: 'branchId' });

BiometricDevice.hasMany(BiometricPunchLog, { foreignKey: 'deviceId' });
BiometricPunchLog.belongsTo(BiometricDevice, { foreignKey: 'deviceId' });
OrganizationBranch.hasMany(BiometricPunchLog, { foreignKey: 'branchId' });
BiometricPunchLog.belongsTo(OrganizationBranch, { foreignKey: 'branchId' });
Employee.hasMany(BiometricPunchLog, { foreignKey: 'employeeId' });
BiometricPunchLog.belongsTo(Employee, { foreignKey: 'employeeId' });

// ----------------------------------------------------------------------------
// Associations — this is the literal implementation of the required chain:
//   Employee -> Organization -> Applicable Service Rule -> Policy -> Engine -> Transaction
// ----------------------------------------------------------------------------

// Organization is the tenant root
Organization.hasMany(OrganizationFeature, { foreignKey: 'organizationId', as: 'features' });
OrganizationFeature.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasMany(BootstrapAdminHandover, { foreignKey: 'organizationId', onDelete: 'RESTRICT' });
BootstrapAdminHandover.belongsTo(Organization, { foreignKey: 'organizationId', onDelete: 'RESTRICT' });
BootstrapAdminHandover.belongsTo(User, { as: 'BootstrapUser', foreignKey: 'bootstrapUserId', onDelete: 'RESTRICT' });
BootstrapAdminHandover.belongsTo(User, { as: 'SuccessorUser', foreignKey: 'successorUserId', onDelete: 'RESTRICT' });

Organization.hasMany(GovernmentOrder, { foreignKey: 'organizationId' });
Organization.hasMany(RuleReference, { foreignKey: 'organizationId' });
Organization.hasMany(PostCadre, { foreignKey: 'organizationId' });
Organization.hasMany(PayRevision, { foreignKey: 'organizationId' });
Organization.hasMany(PayScale, { foreignKey: 'organizationId' });
Organization.hasMany(IncrementPolicy, { foreignKey: 'organizationId' });
Organization.hasMany(PayFixationPolicy, { foreignKey: 'organizationId' });
Organization.hasMany(Employee, { foreignKey: 'organizationId' });

GovernmentOrder.belongsTo(Organization, { foreignKey: 'organizationId' });
RuleReference.belongsTo(Organization, { foreignKey: 'organizationId' });
PostCadre.belongsTo(Organization, { foreignKey: 'organizationId' });
PayRevision.belongsTo(Organization, { foreignKey: 'organizationId' });
PayScale.belongsTo(Organization, { foreignKey: 'organizationId' });
IncrementPolicy.belongsTo(Organization, { foreignKey: 'organizationId' });
PayFixationPolicy.belongsTo(Organization, { foreignKey: 'organizationId' });
Employee.belongsTo(Organization, { foreignKey: 'organizationId' });

// GO register: a GO can be cited by several rules, and accumulate amendments
GovernmentOrder.hasMany(RuleReference, { foreignKey: 'governmentOrderId' });
RuleReference.belongsTo(GovernmentOrder, { foreignKey: 'governmentOrderId' });
RuleReference.hasMany(RuleAmendment, { foreignKey: 'ruleReferenceId' });
RuleAmendment.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });
GovernmentOrder.hasMany(RuleAmendment, { foreignKey: 'governmentOrderId' });
RuleAmendment.belongsTo(GovernmentOrder, { foreignKey: 'governmentOrderId' });

// Policies point to the rule/GO that authorizes them (never a bare value)
RuleReference.hasMany(IncrementPolicy, { foreignKey: 'ruleReferenceId' });
RuleReference.hasMany(PayFixationPolicy, { foreignKey: 'ruleReferenceId' });
RuleReference.hasMany(PayRevision, { foreignKey: 'ruleReferenceId' });
IncrementPolicy.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });
PayFixationPolicy.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });
PayRevision.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });

// Post / cadre ladder
PostCadre.belongsTo(PostCadre, { as: 'ParentPost', foreignKey: 'parentPostId' });
PostCadre.belongsTo(PayScale, { as: 'DefaultPayScale', foreignKey: 'defaultPayScaleId' });
RuleReference.belongsTo(PostCadre, { as: 'ApplicablePostCadre', foreignKey: 'applicablePostCadreId' });

// Pay revision -> pay scale -> pay stage
PayRevision.hasMany(PayScale, { foreignKey: 'payRevisionId' });
PayScale.belongsTo(PayRevision, { foreignKey: 'payRevisionId' });
PayScale.hasMany(PayStage, { foreignKey: 'payScaleId' });
PayStage.belongsTo(PayScale, { foreignKey: 'payScaleId' });

// Employee points to the APPLICABLE policies (never a hard-coded value)
Employee.belongsTo(PostCadre, { foreignKey: 'postCadreId' });
Employee.belongsTo(PayScale, { as: 'CurrentPayScale', foreignKey: 'currentPayScaleId' });
Employee.belongsTo(PayStage, { as: 'CurrentPayStage', foreignKey: 'currentStageId' });
Employee.belongsTo(IncrementPolicy, { foreignKey: 'incrementPolicyId' });
Employee.belongsTo(PayFixationPolicy, { foreignKey: 'payFixationPolicyId' });
Employee.hasMany(EmployeePayrollAdjustment, { foreignKey: 'employeeId' });
EmployeePayrollAdjustment.belongsTo(Employee, { foreignKey: 'employeeId' });
EmployeePayrollAdjustment.belongsTo(Organization, { foreignKey: 'organizationId' });
Employee.hasOne(EmployeeOfficeInformation, { foreignKey: 'employeeId', as: 'OfficeInformation', onDelete: 'CASCADE' });
EmployeeOfficeInformation.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'CASCADE' });
Employee.hasOne(EmployeeServiceInformation, { foreignKey: 'employeeId', as: 'ServiceInformation', onDelete: 'CASCADE' });
EmployeeServiceInformation.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'CASCADE' });
Employee.hasMany(EmployeeContactAddress, { foreignKey: 'employeeId', as: 'ContactAddresses', onDelete: 'CASCADE' });
EmployeeContactAddress.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'CASCADE' });

IncrementPolicy.hasMany(Employee, { foreignKey: 'incrementPolicyId' });
PayFixationPolicy.hasMany(Employee, { foreignKey: 'payFixationPolicyId' });

// Service events feed the increment-date engine
Employee.hasMany(EmployeeServiceEvent, { foreignKey: 'employeeId' });
EmployeeServiceEvent.belongsTo(Employee, { foreignKey: 'employeeId' });

// Increment status — one row per calculation, latest = current
Employee.hasMany(EmployeeIncrementStatus, { foreignKey: 'employeeId' });
EmployeeIncrementStatus.belongsTo(Employee, { foreignKey: 'employeeId' });
EmployeeIncrementStatus.belongsTo(IncrementPolicy, { foreignKey: 'incrementPolicyId' });
EmployeeIncrementStatus.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });

// Pay history — the transaction ledger (Service Book)
Employee.hasMany(EmployeePayHistory, { foreignKey: 'employeeId' });
EmployeePayHistory.belongsTo(Employee, { foreignKey: 'employeeId' });
EmployeePayHistory.belongsTo(PayScale, { as: 'PreviousPayScale', foreignKey: 'previousPayScaleId' });
EmployeePayHistory.belongsTo(PayStage, { as: 'PreviousPayStage', foreignKey: 'previousStageId' });
EmployeePayHistory.belongsTo(PayScale, { as: 'NewPayScale', foreignKey: 'newPayScaleId' });
EmployeePayHistory.belongsTo(PayStage, { as: 'NewPayStage', foreignKey: 'newStageId' });
EmployeePayHistory.belongsTo(PostCadre, { foreignKey: 'postCadreId' });
EmployeePayHistory.belongsTo(PayRevision, { foreignKey: 'payRevisionId' });
EmployeePayHistory.belongsTo(IncrementPolicy, { foreignKey: 'incrementPolicyId' });
EmployeePayHistory.belongsTo(PayFixationPolicy, { foreignKey: 'payFixationPolicyId' });
EmployeePayHistory.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });

// Service history — the Service Book timeline
Employee.hasMany(EmployeeServiceHistory, { foreignKey: 'employeeId' });
EmployeeServiceHistory.belongsTo(Employee, { foreignKey: 'employeeId' });
EmployeeServiceHistory.belongsTo(EmployeePayHistory, { as: 'PayHistoryEntry', foreignKey: 'payHistoryId' });
EmployeeServiceHistory.belongsTo(RuleReference, { foreignKey: 'ruleReferenceId' });
EmployeeServiceHistory.belongsTo(GovernmentOrder, { foreignKey: 'governmentOrderId' });

// Users — multi-tenant identities. SUPER_ADMIN has no organization (belongsTo
// is intentionally not required); every other role belongs to exactly one.
Organization.hasMany(User, { foreignKey: 'organizationId' });
User.belongsTo(Organization, { foreignKey: 'organizationId' });
User.belongsTo(Employee, { foreignKey: 'employeeId' });
User.hasMany(EmployeeMobileDevice, { foreignKey: 'userId' });
EmployeeMobileDevice.belongsTo(User, { foreignKey: 'userId' });
User.hasMany(EmployeeDeviceLink, { foreignKey: 'userId' });
EmployeeDeviceLink.belongsTo(User, { foreignKey: 'userId' });

// Branding, mail and security records. organizationId NULL on BrandAsset /
// SmtpConfig / AuditLog means platform-level. constraints:false because
// those NULL rows aren't a real parent relationship, and audit rows must
// outlive anything they mention.
Organization.hasMany(BrandAsset, { foreignKey: 'organizationId', constraints: false });
Organization.hasMany(SmtpConfig, { foreignKey: 'organizationId', constraints: false });
User.hasMany(PasswordResetToken, { foreignKey: 'userId' });
PasswordResetToken.belongsTo(User, { foreignKey: 'userId' });

// Payroll settings — one row per organisation (see services/payrollSettings.js).
Organization.hasOne(OrgPayrollSetting, { foreignKey: 'organizationId' });
OrgPayrollSetting.belongsTo(Organization, { foreignKey: 'organizationId' });

// Loan-style payroll records — Festival Advance, Overdraft, Recurring
// Deposit (see services/loans.js). Their monthly effect on a payslip is
// computed live from availedDate/startDate, not posted month by month.
Employee.hasMany(EmployeeFestivalAdvance, { foreignKey: 'employeeId' });
EmployeeFestivalAdvance.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(EmployeeOverdraft, { foreignKey: 'employeeId' });
EmployeeOverdraft.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(EmployeeRecurringDeposit, { foreignKey: 'employeeId' });
EmployeeRecurringDeposit.belongsTo(Employee, { foreignKey: 'employeeId' });
EmployeeOverdraft.hasMany(EmployeeRecurringDeposit, { foreignKey: 'overdraftId' });
EmployeeRecurringDeposit.belongsTo(EmployeeOverdraft, { foreignKey: 'overdraftId' });

// LIC, Housing Loan, Vehicle Loan — an employee may hold several of each at
// once; each row is its own policy/loan, deducted and displayed separately.
Employee.hasMany(EmployeeLic, { foreignKey: 'employeeId' });
EmployeeLic.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(EmployeeHousingLoan, { foreignKey: 'employeeId' });
EmployeeHousingLoan.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(EmployeeVehicleLoan, { foreignKey: 'employeeId' });
EmployeeVehicleLoan.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(EmployeeDocument, { foreignKey: 'employeeId' });
EmployeeDocument.belongsTo(Employee, { foreignKey: 'employeeId' });

// Uploaded scans — at most one per GO / Service Book event (see
// services/attachments.js).
GovernmentOrder.hasOne(GovernmentOrderDocument, { foreignKey: 'governmentOrderId' });
GovernmentOrderDocument.belongsTo(GovernmentOrder, { foreignKey: 'governmentOrderId' });
EmployeeServiceHistory.hasOne(ServiceHistoryDocument, { foreignKey: 'serviceHistoryId' });
ServiceHistoryDocument.belongsTo(EmployeeServiceHistory, { foreignKey: 'serviceHistoryId' });

// Monthly attendance / LOP-day records feeding the payslip's pro-ration (see services/payslip.js).
Employee.hasMany(EmployeeAttendance, { foreignKey: 'employeeId' });
EmployeeAttendance.belongsTo(Employee, { foreignKey: 'employeeId' });

// Payroll engine: a processing run per organisation/month, and one frozen
// payslip line per employee within it (see services/payrollEngine.js).
Organization.hasMany(PayrollRun, { foreignKey: 'organizationId' });
PayrollRun.belongsTo(Organization, { foreignKey: 'organizationId' });
PayrollRun.hasMany(PayrollRunLine, { foreignKey: 'payrollRunId' });
PayrollRunLine.belongsTo(PayrollRun, { foreignKey: 'payrollRunId' });
PayrollRunLine.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(PayrollRunLine, { foreignKey: 'employeeId' });

// Organisation Profile: branches and board members (Org Admin screen).
Organization.hasMany(OrganizationBranch, { foreignKey: 'organizationId' });
OrganizationBranch.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasMany(OrganizationBoardMember, { foreignKey: 'organizationId' });
OrganizationBoardMember.belongsTo(Organization, { foreignKey: 'organizationId' });
// Organisation structure and access records retain history when a referenced row is removed.
for (const model of [
  OrganizationDepartment, OrganizationPosition, EmployeeOrganizationAssignment, EmployeeTransfer,
  OrganizationResponsibilityAssignment, OrganizationRole, OrganizationRolePermission,
  UserRoleAssignment, UserRoleBranch, UserRoleDepartment,
]) {
  Organization.hasMany(model, { foreignKey: 'organizationId', onDelete: 'RESTRICT' });
  model.belongsTo(Organization, { foreignKey: 'organizationId', onDelete: 'RESTRICT' });
}

OrganizationDepartment.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
OrganizationPosition.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
OrganizationPosition.belongsTo(OrganizationDepartment, { foreignKey: 'departmentId', onDelete: 'RESTRICT' });
OrganizationPosition.belongsTo(PostCadre, { foreignKey: 'postCadreId', onDelete: 'RESTRICT' });
OrganizationPosition.belongsTo(OrganizationPosition, { as: 'ReportsToPosition', foreignKey: 'reportsToPositionId', onDelete: 'RESTRICT' });
OrganizationBranch.hasMany(OrganizationDepartment, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
OrganizationDepartment.hasMany(OrganizationPosition, { foreignKey: 'departmentId', onDelete: 'RESTRICT' });
OrganizationPosition.hasMany(EmployeeOrganizationAssignment, { foreignKey: 'positionId', onDelete: 'RESTRICT' });
OrganizationPosition.hasMany(OrganizationPosition, { as: 'ReportingPositions', foreignKey: 'reportsToPositionId', onDelete: 'RESTRICT' });
Employee.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
Employee.belongsTo(OrganizationDepartment, { foreignKey: 'departmentId', onDelete: 'RESTRICT' });
Employee.belongsTo(OrganizationPosition, { foreignKey: 'positionId', onDelete: 'RESTRICT' });
EmployeeOrganizationAssignment.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
EmployeeOrganizationAssignment.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
EmployeeOrganizationAssignment.belongsTo(OrganizationDepartment, { foreignKey: 'departmentId', onDelete: 'RESTRICT' });
EmployeeOrganizationAssignment.belongsTo(OrganizationPosition, { foreignKey: 'positionId', onDelete: 'RESTRICT' });
OrganizationResponsibilityAssignment.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
OrganizationResponsibilityAssignment.belongsTo(User, { foreignKey: 'userId', onDelete: 'RESTRICT' });
OrganizationResponsibilityAssignment.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
OrganizationRolePermission.belongsTo(OrganizationRole, { foreignKey: 'roleId', onDelete: 'RESTRICT' });
UserRoleAssignment.belongsTo(User, { foreignKey: 'userId', onDelete: 'RESTRICT' });
UserRoleAssignment.belongsTo(OrganizationRole, { foreignKey: 'roleId', onDelete: 'RESTRICT' });
UserRoleBranch.belongsTo(UserRoleAssignment, { foreignKey: 'userRoleAssignmentId', onDelete: 'RESTRICT' });
UserRoleBranch.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
UserRoleDepartment.belongsTo(UserRoleAssignment, { foreignKey: 'userRoleAssignmentId', onDelete: 'RESTRICT' });
UserRoleDepartment.belongsTo(OrganizationDepartment, { foreignKey: 'departmentId', onDelete: 'RESTRICT' });

for (const model of [EmployeeOrganizationAssignment, OrganizationResponsibilityAssignment, UserRoleAssignment]) {
  model.belongsTo(User, { as: 'AssignedByUser', foreignKey: 'assignedBy', onDelete: 'RESTRICT' });
}
Employee.hasMany(EmployeeOrganizationAssignment, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
OrganizationRole.hasMany(OrganizationRolePermission, { foreignKey: 'roleId', onDelete: 'RESTRICT' });
OrganizationRole.hasMany(UserRoleAssignment, { foreignKey: 'roleId', onDelete: 'RESTRICT' });
User.hasMany(UserRoleAssignment, { foreignKey: 'userId', onDelete: 'RESTRICT' });
UserRoleAssignment.hasMany(UserRoleBranch, { foreignKey: 'userRoleAssignmentId', onDelete: 'RESTRICT' });
UserRoleAssignment.hasMany(UserRoleDepartment, { foreignKey: 'userRoleAssignmentId', onDelete: 'RESTRICT' });

// Statutory document uploads (RBI licence, incorporation certificate, PAN,
// GSTN, TAN, other) — task 79.
Organization.hasMany(OrganizationDocument, { foreignKey: 'organizationId' });
OrganizationDocument.belongsTo(Organization, { foreignKey: 'organizationId' });

// DA Arrears Management (see services/arrears.js for the full design):
// DaRevision is the Government Order record; ArrearsCase is one employee's
// calculated arrears under it, backed by a month-by-month ArrearsMonthDetail
// ledger, paid out via ArrearsInstallment rows the payroll engine consumes.
Organization.hasMany(DaRevision, { foreignKey: 'organizationId' });
DaRevision.belongsTo(Organization, { foreignKey: 'organizationId' });
DaRevision.belongsTo(PayRevision, { as: 'ApplicablePayRevision', foreignKey: 'applicablePayRevisionId' });
DaRevision.hasOne(DaRevisionDocument, { foreignKey: 'daRevisionId' });
DaRevisionDocument.belongsTo(DaRevision, { foreignKey: 'daRevisionId' });

Organization.hasMany(ArrearsCase, { foreignKey: 'organizationId' });
ArrearsCase.belongsTo(Organization, { foreignKey: 'organizationId' });
DaRevision.hasMany(ArrearsCase, { foreignKey: 'daRevisionId' });
ArrearsCase.belongsTo(DaRevision, { foreignKey: 'daRevisionId' });
Employee.hasMany(ArrearsCase, { foreignKey: 'employeeId' });
ArrearsCase.belongsTo(Employee, { foreignKey: 'employeeId' });

ArrearsCase.hasMany(ArrearsMonthDetail, { foreignKey: 'arrearsCaseId' });
ArrearsMonthDetail.belongsTo(ArrearsCase, { foreignKey: 'arrearsCaseId' });

ArrearsCase.hasMany(ArrearsInstallment, { foreignKey: 'arrearsCaseId' });
ArrearsInstallment.belongsTo(ArrearsCase, { foreignKey: 'arrearsCaseId' });
ArrearsInstallment.belongsTo(PayrollRun, { as: 'PaidInPayrollRun', foreignKey: 'paidInPayrollRunId' }); // legacy — see arrearsInstallment.js
ArrearsInstallment.belongsTo(User, { as: 'PaidByUser', foreignKey: 'paidBy' });
ArrearsInstallment.belongsTo(EmployeeServiceHistory, { foreignKey: 'serviceHistoryId' });

// Allowance master (feature: admin-configurable allowances)
AllowanceType.hasMany(AllowanceTypePost, { foreignKey: 'allowanceTypeId' });
AllowanceTypePost.belongsTo(AllowanceType, { foreignKey: 'allowanceTypeId' });
AllowanceTypePost.belongsTo(PostCadre, { foreignKey: 'postCadreId' });

// Deduction master (feature: admin-configurable deductions by category)
Organization.hasMany(DeductionType, { foreignKey: 'organizationId' });
DeductionType.belongsTo(Organization, { foreignKey: 'organizationId' });
DeductionType.hasMany(DeductionTypePost, { foreignKey: 'deductionTypeId' });
DeductionTypePost.belongsTo(DeductionType, { foreignKey: 'deductionTypeId' });
DeductionTypePost.belongsTo(PostCadre, { foreignKey: 'postCadreId' });

// Overdraft slabs (feature: bank-defined overdraft eligibility slabs)
Organization.hasMany(OverdraftSlab, { foreignKey: 'organizationId' });
OverdraftSlab.belongsTo(Organization, { foreignKey: 'organizationId' });

// Year-End Process (feature: financial-year vs calendar-year closing)
Organization.hasMany(YearEndClosure, { foreignKey: 'organizationId' });
YearEndClosure.belongsTo(Organization, { foreignKey: 'organizationId' });
YearEndClosure.belongsTo(User, { as: 'ClosedByUser', foreignKey: 'closedBy' });

Organization.hasMany(LeaveYearEndSnapshot, { foreignKey: 'organizationId' });
LeaveYearEndSnapshot.belongsTo(Organization, { foreignKey: 'organizationId' });
LeaveYearEndSnapshot.belongsTo(User, { as: 'ExecutedByUser', foreignKey: 'executedBy' });

// Leave Policy / Leave Management (feature: leave types, balances, applications)
Organization.hasMany(LeaveType, { foreignKey: 'organizationId' });
LeaveType.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasOne(OrgLeaveSetting, { foreignKey: 'organizationId' });
OrgLeaveSetting.belongsTo(Organization, { foreignKey: 'organizationId' });

Employee.hasMany(EmployeeLeaveBalance, { foreignKey: 'employeeId' });
EmployeeLeaveBalance.belongsTo(Employee, { foreignKey: 'employeeId' });
LeaveType.hasMany(EmployeeLeaveBalance, { foreignKey: 'leaveTypeId' });
EmployeeLeaveBalance.belongsTo(LeaveType, { foreignKey: 'leaveTypeId' });

Employee.hasMany(LeaveApplication, { foreignKey: 'employeeId' });
LeaveApplication.belongsTo(Employee, { foreignKey: 'employeeId' });
LeaveType.hasMany(LeaveApplication, { foreignKey: 'leaveTypeId' });
LeaveApplication.belongsTo(LeaveType, { foreignKey: 'leaveTypeId' });
LeaveApplication.belongsTo(User, { as: 'AppliedByUser', foreignKey: 'appliedBy' });
LeaveApplication.belongsTo(User, { as: 'SelectedApproverUser', foreignKey: 'selectedApproverUserId', onDelete: 'RESTRICT', onUpdate: 'RESTRICT' });
LeaveApplication.belongsTo(User, { as: 'DecidedByUser', foreignKey: 'decidedBy' });

// Multiple bank accounts per employee (feature: OD/RD account numbers, routing)
Employee.hasMany(EmployeeBankAccount, { foreignKey: 'employeeId' });
EmployeeBankAccount.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.belongsTo(EmployeeBankAccount, { as: 'SalaryCreditAccount', foreignKey: 'salaryCreditAccountId' });
EmployeeOverdraft.belongsTo(EmployeeBankAccount, { as: 'Account', foreignKey: 'accountId' });
EmployeeRecurringDeposit.belongsTo(EmployeeBankAccount, { as: 'Account', foreignKey: 'accountId' });

Organization.hasMany(EmployeePolicy, { foreignKey: 'organizationId' });
EmployeePolicy.belongsTo(Organization, { foreignKey: 'organizationId' });
EmployeePolicy.hasMany(EmployeePolicyAcknowledgement, { foreignKey: 'policyId' });
EmployeePolicyAcknowledgement.belongsTo(EmployeePolicy, { foreignKey: 'policyId' });
Organization.hasMany(OrganizationHoliday, { foreignKey: 'organizationId' });
OrganizationHoliday.belongsTo(Organization, { foreignKey: 'organizationId' });
Employee.hasMany(EmployeeTimeEntry, { foreignKey: 'employeeId' });
EmployeeTimeEntry.belongsTo(Employee, { foreignKey: 'employeeId' });
Employee.hasMany(ExpenseClaim, { foreignKey: 'employeeId' });
Organization.hasOne(CyberSecuritySetting, { foreignKey: 'organizationId' });
CyberSecuritySetting.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasMany(CyberSecurityTrainingRecord, { foreignKey: 'organizationId' });
CyberSecurityTrainingRecord.belongsTo(Organization, { foreignKey: 'organizationId' });
Employee.hasOne(CyberSecurityTrainingRecord, { foreignKey: 'employeeId' });
CyberSecurityTrainingRecord.belongsTo(Employee, { foreignKey: 'employeeId' });
ExpenseClaim.belongsTo(Employee, { foreignKey: 'employeeId' });
ExpenseClaim.hasOne(ExpenseReceipt, { foreignKey: 'claimId' });
ExpenseReceipt.belongsTo(ExpenseClaim, { foreignKey: 'claimId' });
Organization.hasMany(OrganizationCatalogueAdoption, { foreignKey: 'organizationId' });
OrganizationCatalogueAdoption.belongsTo(Organization, { foreignKey: 'organizationId' });
OrganizationCatalogueAdoption.belongsTo(BankRuleCatalogue, { foreignKey: 'catalogueId' });
Organization.hasMany(FinancialChangeProposal, { foreignKey: 'organizationId' });
FinancialChangeProposal.belongsTo(Organization, { foreignKey: 'organizationId' });
Employee.hasMany(EmployeeCompensationAssignment, { foreignKey: 'employeeId' });
EmployeeCompensationAssignment.belongsTo(Employee, { foreignKey: 'employeeId' });
EmployeeCompensationAssignment.belongsTo(BankRuleCatalogue, { foreignKey: 'catalogueId' });
Employee.hasMany(EmployeeTransfer, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
EmployeeTransfer.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
EmployeeTransfer.belongsTo(OrganizationBranch, { foreignKey: 'branchId', onDelete: 'RESTRICT' });
EmployeeTransfer.belongsTo(OrganizationDepartment, { foreignKey: 'departmentId', onDelete: 'RESTRICT' });
EmployeeTransfer.belongsTo(OrganizationPosition, { foreignKey: 'positionId', onDelete: 'RESTRICT' });
EmployeeTransfer.belongsTo(EmployeeCompensationAssignment, { foreignKey: 'compensationProposalId', onDelete: 'RESTRICT' });
EmployeeOrganizationAssignment.belongsTo(EmployeeTransfer, { foreignKey: 'transferId', onDelete: 'RESTRICT' });
for (const [as, foreignKey] of [['Preparer', 'preparedBy'], ['Approver', 'decidedBy']]) {
  EmployeeTransfer.belongsTo(User, { as, foreignKey, onDelete: 'RESTRICT' });
}

// Employee Promotion Associations
OrganizationPosition.belongsTo(PostCadre, { as: 'EligibleFromPostCadre', foreignKey: 'eligibleFromPostCadreId', onDelete: 'RESTRICT' });
OrganizationPosition.belongsTo(PayScale, { as: 'TargetPayScale', foreignKey: 'targetPayScaleId', onDelete: 'RESTRICT' });
Employee.hasMany(EmployeePromotion, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(Employee, { foreignKey: 'employeeId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(OrganizationPosition, { as: 'TargetPosition', foreignKey: 'targetPositionId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(OrganizationPosition, { as: 'PreviousPosition', foreignKey: 'previousPositionId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(OrganizationBranch, { as: 'TargetBranch', foreignKey: 'targetBranchId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(OrganizationDepartment, { as: 'TargetDepartment', foreignKey: 'targetDepartmentId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(PostCadre, { as: 'TargetPostCadre', foreignKey: 'targetPostCadreId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(PostCadre, { as: 'PreviousPostCadre', foreignKey: 'previousPostCadreId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(PayScale, { as: 'PreviousPayScale', foreignKey: 'previousPayScaleId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(PayScale, { as: 'NewPayScale', foreignKey: 'newPayScaleId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(PayStage, { as: 'PreviousStage', foreignKey: 'previousStageId', onDelete: 'RESTRICT' });
EmployeePromotion.belongsTo(PayStage, { as: 'NewStage', foreignKey: 'newStageId', onDelete: 'RESTRICT' });
for (const [as, foreignKey] of [['Preparer', 'preparedBy'], ['Approver', 'decidedBy']]) {
  EmployeePromotion.belongsTo(User, { as, foreignKey, onDelete: 'RESTRICT' });
}

// Exam Management Associations
ExamCourse.belongsTo(Organization, { foreignKey: 'organizationId' });
ExamCourse.hasMany(ExamCourseModule, { as: 'Modules', foreignKey: 'courseId', onDelete: 'CASCADE' });
ExamCourseModule.belongsTo(ExamCourse, { foreignKey: 'courseId' });
ExamQuestion.belongsTo(Organization, { foreignKey: 'organizationId' });
ExamQuestion.belongsTo(ExamCourse, { foreignKey: 'courseId' });
ExamTemplate.belongsTo(ExamCourse, { foreignKey: 'courseId' });
ExamOrgPolicy.belongsTo(Organization, { foreignKey: 'organizationId' });
ExamOrgPolicy.belongsTo(ExamTemplate, { foreignKey: 'templateId' });
ExamTemplate.hasMany(ExamOrgPolicy, { foreignKey: 'templateId' });
ExamAssignment.belongsTo(Organization, { foreignKey: 'organizationId' });
ExamAssignment.belongsTo(ExamOrgPolicy, { foreignKey: 'policyId' });
ExamAssignment.belongsTo(ExamTemplate, { foreignKey: 'templateId' });
ExamAssignment.belongsTo(Employee, { foreignKey: 'employeeId' });
ExamAssignment.hasMany(ExamAttempt, { foreignKey: 'assignmentId' });
ExamAttempt.belongsTo(ExamAssignment, { foreignKey: 'assignmentId' });
ExamAttempt.belongsTo(Employee, { foreignKey: 'employeeId' });
ExamAttempt.belongsTo(ExamTemplate, { foreignKey: 'templateId' });

// DPDP Compliance Associations
DpdpDocument.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasMany(DpdpDocument, { foreignKey: 'organizationId' });
DpdpDocument.hasMany(DpdpAcknowledgement, { foreignKey: 'documentId' });
DpdpAcknowledgement.belongsTo(DpdpDocument, { foreignKey: 'documentId' });
DpdpAcknowledgement.belongsTo(Organization, { foreignKey: 'organizationId' });
DpdpAcknowledgement.belongsTo(User, { foreignKey: 'userId' });
DpdpAcknowledgement.belongsTo(Employee, { foreignKey: 'employeeId' });
DpdpAcknowledgement.belongsTo(EmployeeDeviceLink, { foreignKey: 'deviceLinkId' });

DpdpDataRequest.belongsTo(Organization, { foreignKey: 'organizationId' });
DpdpDataRequest.belongsTo(Employee, { foreignKey: 'employeeId' });
DpdpDataRequest.belongsTo(User, { foreignKey: 'userId' });
DpdpDataRequest.belongsTo(User, { as: 'DecidedByUser', foreignKey: 'decidedBy' });

DpdpIncident.belongsTo(Organization, { foreignKey: 'organizationId' });
DpdpIncident.belongsTo(User, { as: 'ReportedByUser', foreignKey: 'reportedBy' });
DpdpIncident.belongsTo(User, { as: 'ClosedByUser', foreignKey: 'closedBy' });

DpdpOrganizationProfile.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasOne(DpdpOrganizationProfile, { foreignKey: 'organizationId' });

DpdpRetentionRule.belongsTo(Organization, { foreignKey: 'organizationId' });
Organization.hasMany(DpdpRetentionRule, { foreignKey: 'organizationId' });

for (const model of [DpdpProcessingActivity, DpdpProcessor, DpdpSharingEvent, DpdpControlAssessment]) {
  model.belongsTo(Organization, { foreignKey: 'organizationId' });
  Organization.hasMany(model, { foreignKey: 'organizationId' });
}
DpdpSharingEvent.belongsTo(Employee, { foreignKey: 'employeeId' });
DpdpSharingEvent.belongsTo(DpdpProcessingActivity, { foreignKey: 'processingActivityId' });
DpdpSharingEvent.belongsTo(DpdpProcessor, { foreignKey: 'processorId' });
DpdpConsentPurpose.belongsTo(Organization, { foreignKey: 'organizationId' });
DpdpConsentPurpose.belongsTo(DpdpDocument, { foreignKey: 'noticeDocumentId' });
DpdpConsentPurpose.hasMany(DpdpConsentRecord, { foreignKey: 'purposeId' });
DpdpConsentRecord.belongsTo(DpdpConsentPurpose, { foreignKey: 'purposeId' });
DpdpConsentRecord.belongsTo(DpdpDocument, { foreignKey: 'noticeDocumentId' });
DpdpConsentRecord.belongsTo(Employee, { foreignKey: 'employeeId' });
DpdpConsentRecord.belongsTo(User, { foreignKey: 'userId' });
DpdpDataRequest.hasMany(DpdpRequestEvent, { foreignKey: 'requestId' });
DpdpRequestEvent.belongsTo(DpdpDataRequest, { foreignKey: 'requestId' });
DpdpNomination.belongsTo(Organization, { foreignKey: 'organizationId' });
DpdpNomination.belongsTo(Employee, { foreignKey: 'employeeId' });
DpdpNomination.belongsTo(User, { foreignKey: 'userId' });
DpdpRetentionProposal.belongsTo(Organization, { foreignKey: 'organizationId' });
DpdpRetentionProposal.hasMany(DpdpDeletionResult, { foreignKey: 'proposalId' });
DpdpDeletionResult.belongsTo(DpdpRetentionProposal, { foreignKey: 'proposalId' });

Organization.hasMany(NotificationBroadcast, { foreignKey: 'organizationId' });
NotificationBroadcast.belongsTo(Organization, { foreignKey: 'organizationId' });
NotificationBroadcast.belongsTo(User, { as: 'Sender', foreignKey: 'senderUserId' });
NotificationBroadcast.hasMany(UserNotification, { foreignKey: 'broadcastId' });
UserNotification.belongsTo(NotificationBroadcast, { foreignKey: 'broadcastId' });
UserNotification.belongsTo(User, { foreignKey: 'userId' });
PushSubscription.belongsTo(User, { foreignKey: 'userId' });
User.hasMany(PushSubscription, { foreignKey: 'userId' });

module.exports = {
  NotificationBroadcast,
  UserNotification,
  PushSubscription,
  BootstrapAdminHandover,
  DpdpDocument,
  DpdpAcknowledgement,
  DpdpDataRequest,
  DpdpIncident,
  DpdpOrganizationProfile,
  DpdpRetentionRule,
  DpdpProcessingActivity,
  DpdpProcessor,
  DpdpSharingEvent,
  DpdpControlAssessment,
  DpdpConsentPurpose,
  DpdpConsentRecord,
  DpdpRequestEvent,
  DpdpNomination,
  DpdpRetentionProposal,
  DpdpDeletionResult,
  EmployeeTransfer,
  EmployeePromotion,
  ExamCourse,
  ExamCourseModule,
  ExamQuestion,
  ExamTemplate,
  ExamOrgPolicy,
  ExamAssignment,
  ExamAttempt,
  OrganizationDepartment,
  OrganizationPosition,
  EmployeeOrganizationAssignment,
  OrganizationResponsibilityAssignment,
  OrganizationRole,
  OrganizationRolePermission,
  UserRoleAssignment,
  UserRoleBranch,
  UserRoleDepartment,
  EmployeeMobileDevice,
  EmployeeDeviceLink,
  FinancialChangeProposal,
  BankRuleCatalogue,
  OrganizationCatalogueAdoption,
  EmployeeCompensationAssignment,
  OrganizationFeature,
  sequelize,
  Organization,
  GovernmentOrder,
  RuleReference,
  RuleAmendment,
  PostCadre,
  PayRevision,
  PayScale,
  PayStage,
  IncrementPolicy,
  PayFixationPolicy,
  Employee,
  EmployeeServiceEvent,
  EmployeeIncrementStatus,
  EmployeePayHistory,
  EmployeeServiceHistory,
  User,
  PlatformSetting,
  BrandAsset,
  SmtpConfig,
  PasswordResetToken,
  AuditLog,
  OrgPayrollSetting,
  EmployeeFestivalAdvance,
  EmployeeOverdraft,
  EmployeeRecurringDeposit,
  EmployeeLic,
  EmployeeHousingLoan,
  EmployeeVehicleLoan,
  EmployeeDocument,
  GovernmentOrderDocument,
  ServiceHistoryDocument,
  EmployeeAttendance,
  PayrollRun,
  OrganizationBranch,
  OrganizationBoardMember,
  PayrollRunLine,
  OrganizationDocument,
  DaRevision,
  DaRevisionDocument,
  ArrearsCase,
  ArrearsMonthDetail,
  ArrearsInstallment,
  AllowanceType,
  AllowanceTypePost,
  DeductionType,
  DeductionTypePost,
  OverdraftSlab,
  YearEndClosure,
  LeaveYearEndSnapshot,
  LeaveType,
  OrgLeaveSetting,
  EmployeeLeaveBalance,
  LeaveApplication,
  EmployeeBankAccount,
  EmployeeOfficeInformation,
  EmployeeServiceInformation,
  EmployeeContactAddress,
  EmployeePayrollAdjustment,
  EmployeePolicy,
  EmployeePolicyAcknowledgement,
  OrganizationHoliday,
  EmployeeTimeEntry,
  ExpenseClaim,
  ExpenseReceipt,
  CyberSecuritySetting,
  CyberSecurityTrainingRecord,
  CyberSecurityModule,
  CyberSecurityQuestion,
  BiometricDevice,
  BiometricPunchLog,
  ImportJob,
  ImportMappingProfile,
  ImportStagingRecord,
  ImportValidationError,
  ImportExecutionLedger,
  ImportAuditLog,
  OrgApprovalWorkflow,
};

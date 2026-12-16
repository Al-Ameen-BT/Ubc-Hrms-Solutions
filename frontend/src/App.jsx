import React, { Suspense } from 'react';
import { createHashRouter, RouterProvider, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ThemeProvider } from './auth/ThemeContext';
import { ToastProvider } from './components/ui/Toast';
import { AppShell } from './components/AppShell';
import { LoginPage } from './features/auth/LoginPage';
import { hasServiceAccess } from './api/organizationAccess';

const lazyNamed = (loader, name) => React.lazy(() => loader().then(m => ({ default: m[name] })));

const MfaVerifyPage = lazyNamed(() => import('./features/auth/MfaVerifyPage'), 'MfaVerifyPage');
const MfaSetupPage = lazyNamed(() => import('./features/auth/MfaSetupPage'), 'MfaSetupPage');
const MfaDisablePage = lazyNamed(() => import('./features/auth/MfaDisablePage'), 'MfaDisablePage');
const ForgotPasswordPage = lazyNamed(() => import('./features/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const ResetPasswordPage = lazyNamed(() => import('./features/auth/ResetPasswordPage'), 'ResetPasswordPage');
const ChangePasswordPage = lazyNamed(() => import('./features/auth/ChangePasswordPage'), 'ChangePasswordPage');
const MyAccountPage = lazyNamed(() => import('./features/auth/MyAccountPage'), 'MyAccountPage');
const PlatformDashboard = lazyNamed(() => import('./features/platform/PlatformDashboard'), 'PlatformDashboard');
const PlatformUsersPage = lazyNamed(() => import('./features/platform/PlatformUsersPage'), 'PlatformUsersPage');
const PlatformSettingsPage = lazyNamed(() => import('./features/platform/PlatformSettingsPage'), 'PlatformSettingsPage');
const BankRulesPage = lazyNamed(() => import('./features/platform/BankRulesPage'), 'BankRulesPage');
const OrgDashboard = lazyNamed(() => import('./features/org/OrgDashboard'), 'OrgDashboard');
const BulkImportPage = lazyNamed(() => import('./features/employees/BulkImportPage'), 'BulkImportPage');
const NewEmployeePage = lazyNamed(() => import('./features/employees/NewEmployeePage'), 'NewEmployeePage');
const EmployeeDetailPage = lazyNamed(() => import('./features/employees/EmployeeDetailPage'), 'EmployeeDetailPage');
const PayrollPage = lazyNamed(() => import('./features/payroll/PayrollPage'), 'PayrollPage');
const NewPayrollRunPage = lazyNamed(() => import('./features/payroll/NewPayrollRunPage'), 'NewPayrollRunPage');
const PayrollRunPage = lazyNamed(() => import('./features/payroll/PayrollRunPage'), 'PayrollRunPage');
const PeoplePage = lazyNamed(() => import('./features/people/PeoplePage'), 'PeoplePage');
const OrganisationsPage = lazyNamed(() => import('./features/org/OrganisationsPage'), 'OrganisationsPage');
const NewOrganisationPage = lazyNamed(() => import('./features/org/NewOrganisationPage'), 'NewOrganisationPage');
const OrganisationDetailPage = lazyNamed(() => import('./features/org/OrganisationDetailPage'), 'OrganisationDetailPage');
const PostsCadresPage = lazyNamed(() => import('./features/org/PostsCadresPage'), 'PostsCadresPage');
const PayScalesPage = lazyNamed(() => import('./features/org/PayScalesPage'), 'PayScalesPage');
const LeavePage = lazyNamed(() => import('./features/org/LeavePage'), 'LeavePage');
const GovernmentOrdersPage = lazyNamed(() => import('./features/org/GovernmentOrdersPage'), 'GovernmentOrdersPage');
const KsrRulesPage = lazyNamed(() => import('./features/org/KsrRulesPage'), 'KsrRulesPage');
const OrgProfilePage = lazyNamed(() => import('./features/org/OrgProfilePage'), 'OrgProfilePage');
const AllowancesPage = lazyNamed(() => import('./features/org/AllowancesPage'), 'AllowancesPage');
const DeductionsPage = lazyNamed(() => import('./features/org/DeductionsPage'), 'DeductionsPage');
const YearEndPage = lazyNamed(() => import('./features/org/YearEndPage'), 'YearEndPage');
const ReportsPage = lazyNamed(() => import('./features/reports/ReportsPage'), 'ReportsPage');
const ArrearsPage = lazyNamed(() => import('./features/org/ArrearsPage'), 'ArrearsPage');
const ArrearsCasePage = lazyNamed(() => import('./features/org/ArrearsCasePage'), 'ArrearsCasePage');
const DaRevisionPage = lazyNamed(() => import('./features/org/DaRevisionPage'), 'DaRevisionPage');
const PayRevisionsPage = lazyNamed(() => import('./features/org/PayRevisionsPage'), 'PayRevisionsPage');
const AuditPage = lazyNamed(() => import('./features/org/AuditPage'), 'AuditPage');
const PayrollSettingsPage = lazyNamed(() => import('./features/org/PayrollSettingsPage'), 'PayrollSettingsPage');
const MandatoryFieldsPage = lazyNamed(() => import('./features/org/MandatoryFieldsPage'), 'MandatoryFieldsPage');
const SettingsPage = lazyNamed(() => import('./features/org/SettingsPage'), 'SettingsPage');
const EmployeePortalPage = lazyNamed(() => import('./features/employee/EmployeePortalPage'), 'EmployeePortalPage');
const EmployeeServicesPage = lazyNamed(() => import('./features/employee/EmployeeServicesPage'), 'EmployeeServicesPage');
const EmployeeServicesAdminPage = lazyNamed(() => import('./features/org/EmployeeServicesAdminPage'), 'EmployeeServicesAdminPage');
const CatalogueAdoptionPage = lazyNamed(() => import('./features/org/CatalogueAdoptionPage'), 'CatalogueAdoptionPage');
const CompensationPage = lazyNamed(() => import('./features/employees/CompensationPage'), 'CompensationPage');
const FinancialApprovalsPage = lazyNamed(() => import('./features/org/FinancialApprovalsPage'), 'FinancialApprovalsPage');
const OrganisationStructurePage = lazyNamed(() => import('./features/org/OrganisationStructurePage'), 'OrganisationStructurePage');
const DaRulesPage = lazyNamed(() => import('./features/org/DaRulesPage'), 'DaRulesPage');
const PromotionsPage = lazyNamed(() => import('./features/org/PromotionsPage'), 'PromotionsPage');
const ApprovalWorkflowsPage = lazyNamed(() => import('./features/org/ApprovalWorkflowsPage'), 'ApprovalWorkflowsPage');
const BranchDashboardPage = lazyNamed(() => import('./features/org/BranchDashboardPage'), 'BranchDashboardPage');
const OrganisationExplorerPage = lazyNamed(() => import('./features/org/OrganisationExplorerPage'), 'OrganisationExplorerPage');
const DpdpAcknowledgementPage = lazyNamed(() => import('./features/privacy/DpdpAcknowledgementPage'), 'DpdpAcknowledgementPage');
const PublicPrivacyPage = lazyNamed(() => import('./features/privacy/PublicPrivacyPage'), 'PublicPrivacyPage');
const DpdpDocumentsPage = lazyNamed(() => import('./features/platform/DpdpDocumentsPage'), 'DpdpDocumentsPage');
const PlatformRoleControlPage = lazyNamed(() => import('./features/platform/PlatformRoleControlPage'), 'PlatformRoleControlPage');
const DpdpCompliancePage = lazyNamed(() => import('./features/org/DpdpCompliancePage'), 'DpdpCompliancePage');
const CyberSecurityCompliancePage = lazyNamed(() => import('./features/org/CyberSecurityCompliancePage'), 'CyberSecurityCompliancePage');
const PlatformExamManagementPage = lazyNamed(() => import('./features/platform/PlatformExamManagementPage'), 'PlatformExamManagementPage');
const OrgExamCompliancePage = lazyNamed(() => import('./features/org/OrgExamCompliancePage'), 'OrgExamCompliancePage');
const EmployeeExamsPage = lazyNamed(() => import('./features/employee/EmployeeExamsPage'), 'EmployeeExamsPage');
const NotificationsPage = lazyNamed(() => import('./features/notifications/NotificationsPage'), 'NotificationsPage');

const RouteFallback = () => (
  <div className="flex items-center justify-center h-screen">
    <div className="text-lg animate-fade-in">Loading…</div>
  </div>
);

function AppRoutes() {
  const { user, isAuthenticated, loading, isSuperAdmin, canPermission } = useAuth();

  if (loading) {
    return <RouteFallback />;
  }

  const mustChangePassword = user?.mustChangePassword;
  const dpdpPending = user?.dpdpPending;

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
      <Route path="/login" element={
        isAuthenticated ? (
          mustChangePassword ? <Navigate to="/change-password" replace /> :
          dpdpPending ? <Navigate to="/dpdp-acknowledgement" replace /> :
          <Navigate to="/" replace />
        ) : <LoginPage />
      } />
      <Route path="/mfa-verify" element={<MfaVerifyPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/privacy" element={<PublicPrivacyPage />} />

      <Route path="/change-password" element={
        isAuthenticated ? <ChangePasswordPage /> : <Navigate to="/login" replace />
      } />

      <Route path="/dpdp-acknowledgement" element={
        isAuthenticated ? (
          dpdpPending ? <DpdpAcknowledgementPage /> : <Navigate to="/" replace />
        ) : <Navigate to="/login" replace />
      } />

      {/* Routes outside the shell (full-page) */}
      <Route path="/account/mfa/setup" element={isAuthenticated ? <MfaSetupPage /> : <Navigate to="/login" replace />} />
      <Route path="/account/mfa/disable" element={isAuthenticated ? <MfaDisablePage /> : <Navigate to="/login" replace />} />

      <Route path="/" element={
        isAuthenticated ? (
          mustChangePassword ? <Navigate to="/change-password" replace /> :
          dpdpPending ? <Navigate to="/dpdp-acknowledgement" replace /> :
          <AppShell />
        ) : <Navigate to="/login" replace />
      }>
        <Route index element={<HomeRoute />} />
        <Route path="organisations" element={<OrganisationsPage />} />
        <Route path="organisations/new" element={<NewOrganisationPage />} />
        <Route path="organisations/:id" element={<OrganisationDetailPage />} />
        <Route path="platform-users" element={<PlatformUsersPage />} />
        <Route path="platform-settings" element={<PlatformSettingsPage />} />
        <Route path="platform-role-control" element={isSuperAdmin ? <PlatformRoleControlPage /> : <Navigate to="/" replace />} />
        <Route path="bank-rules" element={isSuperAdmin ? <BankRulesPage /> : <Navigate to="/" replace />} />
        <Route path="bank-rules/:id" element={isSuperAdmin ? <BankRulesPage /> : <Navigate to="/" replace />} />

        <Route path="roles-permissions" element={<Navigate to="/" replace />} />
        <Route path="people" element={<PeoplePage />} />
        <Route path="employees" element={<Navigate to="/people" replace />} />
        <Route path="employees/new" element={<NewEmployeePage />} />
        <Route path="employees/import" element={<BulkImportPage />} />
        <Route path="employees/:id" element={<EmployeeDetailPage />} />
        <Route path="employees/:id/compensation" element={<CompensationPage />} />
        <Route path="users" element={<Navigate to="/people?view=access" replace />} />
        <Route path="payroll" element={<PayrollPage />} />
        <Route path="payroll/new" element={<NewPayrollRunPage />} />
        <Route path="payroll/:id" element={<PayrollRunPage />} />

        <Route path="posts" element={<PostsCadresPage />} />
        <Route path="pay-scales" element={<PayScalesPage />} />
        <Route path="leave" element={<LeavePage />} />
        <Route path="allowances" element={<AllowancesPage />} />
        <Route path="deductions" element={<DeductionsPage />} />
        <Route path="arrears" element={<ArrearsPage />} />
        <Route path="arrears-cases/:id" element={<ArrearsCasePage />} />
        <Route path="da-revisions/:id" element={<DaRevisionPage />} />
        <Route path="pay-revisions" element={<PayRevisionsPage />} />
        <Route path="year-end" element={<YearEndPage />} />
        <Route path="reports" element={<ReportsPage />} />

        <Route path="government-orders" element={<GovernmentOrdersPage />} />
        <Route path="ksr-rules" element={<KsrRulesPage />} />

        <Route path="org-profile" element={<Navigate to="/settings?tab=board" replace />} />
        <Route path="organisation-structure" element={<OrganisationStructurePage />} />
        <Route path="promotions" element={<PromotionsPage />} />
        <Route path="organisation-explorer" element={<OrganisationExplorerPage />} />
        <Route path="branches/:branchId" element={<BranchDashboardPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="da-rules" element={<DaRulesPage />} />
        <Route path="payroll-settings" element={<PayrollSettingsPage />} />
        <Route path="catalogue-adoption" element={<CatalogueAdoptionPage />} />
        <Route path="financial-changes" element={<FinancialApprovalsPage />} />
        <Route path="approval-workflows" element={<ApprovalWorkflowsPage />} />
        <Route path="mandatory-fields" element={<MandatoryFieldsPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="dpdp-documents" element={isSuperAdmin ? <DpdpDocumentsPage /> : <Navigate to="/" replace />} />
        <Route path="platform-exams" element={isSuperAdmin ? <PlatformExamManagementPage /> : <Navigate to="/" replace />} />
        <Route path="dpdp-compliance" element={<DpdpCompliancePage />} />
        <Route path="cyber-security" element={<CyberSecurityCompliancePage />} />
        <Route path="exams" element={<OrgExamCompliancePage />} />
        <Route path="account" element={<MyAccountPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="my/exams" element={<EmployeeExamsPage />} />
        <Route path="my/:section" element={<EmployeeServicesPage />} />
        <Route path="employee-services/:section" element={<EmployeeServicesAdminPage />} />
        <Route path="employee-services" element={<Navigate to={hasServiceAccess('expenses', canPermission) ? '/employee-services/expenses' : hasServiceAccess('time', canPermission) ? '/employee-services/time' : hasServiceAccess('holidays', canPermission) ? '/employee-services/holidays' : '/employee-services/policy'} replace />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
      </Routes>
    </Suspense>
  );
}

function HomeRoute() {
  const { isSuperAdmin, canPermission } = useAuth();
  if (isSuperAdmin) return <PlatformDashboard />;
  if (canPermission('hr.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']) || canPermission('structure.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'])) return <OrgDashboard />;
  if (canPermission('self.profile')) return <EmployeePortalPage />;
  return <div className="page"><h1>Your workspace</h1><p>Use the navigation to open the functions granted by your current assignments.</p></div>;
}

const router = createHashRouter([{ path: '*', element: <AppRoutes /> }]);

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}

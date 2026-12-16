import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { masterDataApi, usersApi, fmt } from '../../api/client';
import { leaveApi } from '../../api/extended';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/ui/Toast';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { TempPasswordModal } from '../../components/TempPasswordModal';
import { EmployeeBankAccountsTab } from './EmployeeBankAccountsTab';
import { EmployeeLoansTab } from './EmployeeLoansTab';
import { EmployeeAttendanceTab } from './EmployeeAttendanceTab';
import { EmployeeDocumentsTab } from './EmployeeDocumentsTab';
import { EmployeePayslipTab } from './EmployeePayslipTab';
import { EmployeeMasterInformationTab } from './EmployeeMasterInformationTab';
import { ServiceBookPayslips } from './ServiceBookPayslips';
import { organizationAccessApi } from '../../api/organizationAccess';
import { compensationApi } from '../../api/compensation';

const TABS = ['Service Book', 'Master Information', 'Pay History', 'Leave', 'Attendance', 'Bank Accounts', 'Loans', 'Documents', 'Payslip'];
const NON_PAY_EVENTS = ['APPOINTMENT', 'PROBATION', 'CONFIRMATION', 'TRANSFER', 'SUSPENSION', 'LWA', 'BREAK_IN_SERVICE', 'DISCIPLINARY', 'RETIREMENT', 'OTHER'];

export function EmployeeDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user: currentUser, canPermission } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const permissionMode = currentUser?.accessControlMode === 'PERMISSIONS';
  const isOrgAdmin = canPermission('users.manage', ['ORG_ADMIN']) && Boolean(currentUser?.organizationId);
  const canViewStructure = canPermission('assignments.view', ['ORG_ADMIN']);
  const useStructureSource = currentUser?.accessControlMode === 'PERMISSIONS' || canViewStructure;
  const orgId = currentUser?.organizationId;
  const { data: roleData } = useQuery({ queryKey: ['organization-roles'], queryFn: organizationAccessApi.roles, enabled: isOrgAdmin });
  const baselineRole = roleData?.rows?.find(role => role.isProtected && role.templateCode === 'EMPLOYEE');
  const [tab, setTab] = useState('Service Book');
  const [eventOpen, setEventOpen] = useState(false);
  const [eventForm, setEventForm] = useState({ eventType: 'CONFIRMATION', eventDate: '', remarks: '' });
  const [error, setError] = useState('');
  const [portalModalOpen, setPortalModalOpen] = useState(false);
  const [portalForm, setPortalForm] = useState({ name: '', email: '', sendEmail: false });
  const [portalError, setPortalError] = useState('');
  const [credentials, setCredentials] = useState(null);

  const { data: book, isLoading } = useQuery({
    queryKey: ['service-book', id],
    queryFn: () => masterDataApi.serviceBook(id),
  });
  const structureAssignmentsQuery = useQuery({ queryKey: ['employee-structure-assignment', id], queryFn: organizationAccessApi.organizationAssignments, enabled: canViewStructure });
  const structureBranchesQuery = useQuery({ queryKey: ['employee-structure-branches'], queryFn: organizationAccessApi.branches, enabled: canViewStructure && canPermission('branches.view', ['ORG_ADMIN']) });
  const structureDepartmentsQuery = useQuery({ queryKey: ['employee-structure-departments'], queryFn: organizationAccessApi.departments, enabled: canViewStructure && canPermission('departments.view', ['ORG_ADMIN', 'HR_ADMIN']) });
  const structurePositionsQuery = useQuery({ queryKey: ['employee-structure-positions'], queryFn: organizationAccessApi.positions, enabled: canViewStructure && canPermission('positions.view', ['ORG_ADMIN']) });
  const { data: adoption } = useQuery({ queryKey: ['catalogue-adoptions'], queryFn: compensationApi.adoptions, enabled: canPermission('compensation.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY']) });
  const { data: salaryHistory } = useQuery({ queryKey: ['compensation', id], queryFn: () => compensationApi.assignments(id), enabled: canPermission('compensation.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY']) });
  const approvalMode = !!adoption?.requiresCatalogueAdoption || !!salaryHistory?.rows?.some(row => row.status === 'APPROVED');

  const { data: orgUsers } = useQuery({
    queryKey: ['users', orgId],
    queryFn: () => usersApi.list(orgId),
    enabled: isOrgAdmin,
  });
  const linkedOrgUser = (orgUsers?.rows || []).find((u) => String(u.employeeId) === String(id) && u.status === 'ACTIVE') || null;
  const userRoleAssignmentsQuery = useQuery({
    queryKey: ['user-role-assignments', linkedOrgUser?.id],
    queryFn: () => organizationAccessApi.assignments(linkedOrgUser.id),
    enabled: Boolean(linkedOrgUser?.id) && canPermission('roles.manage', ['ORG_ADMIN']),
  });
  const { data: smtpStatus } = useQuery({
    queryKey: ['users-smtp-status', orgId],
    queryFn: () => usersApi.smtpStatus(orgId),
    enabled: isOrgAdmin,
  });
  const smtpConfigured = Boolean(smtpStatus?.smtpConfigured);

  const { data: balances } = useQuery({
    queryKey: ['employee-leave-balances', id],
    queryFn: () => leaveApi.employeeBalances(id),
    enabled: tab === 'Leave',
  });

  const addEvent = useMutation({
    mutationFn: (payload) => masterDataApi.addServiceBookEvent(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-book', id] });
      toast.add('Service book entry added.', 'success');
      setEventOpen(false);
      setEventForm({ eventType: 'CONFIRMATION', eventDate: '', remarks: '' });
    },
    onError: (err) => setError(err.message || 'Could not add entry.'),
  });

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [salaryModalOpen, setSalaryModalOpen] = useState(false);
  const [scaleModalOpen, setScaleModalOpen] = useState(false);
  const [positionModalOpen, setPositionModalOpen] = useState(false);
  const [salaryForm, setSalaryForm] = useState({ amount: '', reason: '', effectiveDate: '' });
  const [scaleForm, setScaleForm] = useState({ currentPayScaleId: '', currentStageId: '' });
  const [positionForm, setPositionForm] = useState({ branchId: '', departmentId: '', positionId: '', effectiveFrom: '' });
  const [payForm, setPayForm] = useState({
    hraType: 'PERCENT', fixedHraAmount: '', riskAllowance: '', otherAllowance: '',
    daType: 'PERCENT', fixedDaAmount: '', pfApplicable: true, epsApplicable: true, vpfPercent: '',
    welfareFundOptIn: false, welfareFundAmount: '', gsliOptIn: false, gsliAmount: '',
    taxRegime: 'NEW', ptAmount: '', taxOtherDeductions: '',
  });
  const [payApproval, setPayApproval] = useState({ effectiveDate: '', reason: '' });

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: '',
    officeEmail: '',
    personalEmail: '',
    employmentType: 'REGULAR',
    designation: '',
    department: '',
    branchName: '',
    branchCode: '',
  });

  const payScalesQuery = useQuery({
    queryKey: ['pay-scales-lite'],
    queryFn: () => masterDataApi.payScales(),
    enabled: canPermission('compensation.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER']),
  });
  const payScaleStagesQuery = useQuery({
    queryKey: ['pay-scale-stages', scaleForm.currentPayScaleId],
    queryFn: () => masterDataApi.payScaleStages(scaleForm.currentPayScaleId),
    enabled: scaleModalOpen && Boolean(scaleForm.currentPayScaleId),
  });

  const updateProfile = useMutation({
    mutationFn: (payload) => masterDataApi.updateEmployee(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-book', id] });
      toast.add('Employee details updated.', 'success');
      setProfileModalOpen(false);
    },
    onError: (err) => setError(err.message || 'Could not update details.'),
  });

  const updatePosition = useMutation({
    mutationFn: ({ assignmentId, payload }) => organizationAccessApi.updateEmployeeAssignment(assignmentId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employee-structure-assignment', id] });
      queryClient.invalidateQueries({ queryKey: ['service-book', id] });
      toast.add('Employee position updated.', 'success');
      setPositionModalOpen(false);
    },
    onError: (err) => setError(err.message || 'Could not update employee position.'),
  });

  const updatePayScale = useMutation({
    mutationFn: (payload) => masterDataApi.updateEmployee(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-book', id] });
      queryClient.invalidateQueries({ queryKey: ['emp-payslip', id] });
      toast.add('Pay scale and stage updated.', 'success');
      setScaleModalOpen(false);
    },
    onError: (err) => setError(err.message || 'Could not update pay scale.'),
  });

  const updatePay = useMutation({
    mutationFn: (payload) => approvalMode ? compensationApi.proposeFinancialChange({ targetType: 'EMPLOYEE', targetId: Number(id), patch: payload, ...payApproval }) : masterDataApi.updateEmployee(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-book', id] });
      queryClient.invalidateQueries({ queryKey: ['emp-payslip', id] });
      toast.add(approvalMode ? 'Salary & allowance changes sent for approval.' : 'Salary & allowance options updated.', 'success');
      setPayModalOpen(false);
    },
    onError: (err) => setError(err.message || 'Could not update salary options.'),
  });

  const updateSalary = useMutation({
    mutationFn: (payload) => approvalMode ? compensationApi.proposeAssignment({ employeeId: Number(id), amount: Number(payload.amount), effectiveDate: payload.effectiveDate, reason: payload.reason }) : masterDataApi.updateDirectPaySalary(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-book', id] });
      queryClient.invalidateQueries({ queryKey: ['emp-payslip', id] });
      toast.add(approvalMode ? 'Bank-set salary sent for approval.' : 'Bank-set salary updated and recorded in the Service Book.', 'success');
      setSalaryModalOpen(false);
    },
    onError: (err) => setError(err.message || 'Could not update salary.'),
  });

  const createPortalUser = useMutation({
    mutationFn: (payload) => usersApi.create(orgId, {
      name: payload.name,
      email: payload.email,
      role: 'EMPLOYEE',
      employeeId: Number(id),
      assignments: [{ roleId: baselineRole?.id, scopeType: 'OWN', effectiveFrom: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()) }],
      sendEmail: smtpConfigured ? Boolean(payload.sendEmail) : false,
    }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['users', orgId] });
      setPortalModalOpen(false);
      setCredentials({
        mode: 'create',
        user: res.data,
        tempPassword: res.tempPassword,
        emailStatus: res.email,
        loginUrl: res.loginUrl || smtpStatus?.loginUrl,
      });
      toast.add('Portal login created.', 'success');
    },
    onError: (err) => setPortalError(err.message || 'Could not create portal login.'),
  });

  const resetPortalPassword = useMutation({
    mutationFn: ({ target, sendEmail }) => usersApi.resetPassword(orgId, target.id, {
      sendEmail: smtpConfigured ? Boolean(sendEmail) : false,
    }),
    onSuccess: (res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['users', orgId] });
      setPortalModalOpen(false);
      setCredentials({
        mode: 'reset',
        user: res.data || vars.target,
        tempPassword: res.tempPassword,
        emailStatus: res.email,
        loginUrl: res.loginUrl || smtpStatus?.loginUrl,
      });
      toast.add('Temporary password issued.', 'success');
    },
    onError: (err) => setPortalError(err.message || 'Could not reset password.'),
  });

  const linkExistingUser = useMutation({
    mutationFn: (userId) => usersApi.update(orgId, userId, { employeeId: Number(id) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users', orgId] });
      setPortalModalOpen(false);
      toast.add('Existing user linked to employee.', 'success');
    },
    onError: (err) => setPortalError(err.message || 'Could not link existing user.'),
  });

  if (isLoading) return <div className="page"><p>Loading…</p></div>;
  const employee = book?.employee;
  if (!employee) return <div className="page"><EmptyState title="Employee not found" /></div>;

  const structureToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const visibleCurrentAssignments = (structureAssignmentsQuery.data?.rows || []).filter(row => String(row.employeeId) === String(employee.id) && row.status === 'ACTIVE' && row.effectiveFrom <= structureToday && (!row.effectiveTo || row.effectiveTo >= structureToday));
  const currentStructure = visibleCurrentAssignments.length === 1 ? visibleCurrentAssignments[0] : null;
  const structureBranch = (structureBranchesQuery.data?.rows || []).find(row => String(row.id) === String(currentStructure?.branchId));
  const structureDepartment = (structureDepartmentsQuery.data?.rows || []).find(row => String(row.id) === String(currentStructure?.departmentId));
  const structurePosition = (structurePositionsQuery.data?.rows || []).find(row => String(row.id) === String(currentStructure?.positionId));
  const currentDepartmentName = useStructureSource ? (currentStructure ? structureDepartment?.name || (currentStructure.departmentId ? `Department #${currentStructure.departmentId}` : 'No department') : 'Unresolved') : employee.department || 'Not Assigned';
  const currentPositionName = useStructureSource ? (currentStructure ? structurePosition?.name || (currentStructure.positionId ? `Position #${currentStructure.positionId}` : 'No position') : 'Unresolved') : employee.designation || employee.PostCadre?.name || 'Employee';
  const currentBranchName = useStructureSource ? (currentStructure ? structureBranch?.name || `Branch #${currentStructure.branchId}` : 'Unresolved') : employee.branchName || employee.branchCode || 'Main Office';

  const linkedAccount = isOrgAdmin
    ? (orgUsers?.rows || []).find((u) => String(u.employeeId) === String(employee.id) && u.status === 'ACTIVE')
    : null;
  const unlinkedUsers = isOrgAdmin
    ? (orgUsers?.rows || []).filter((u) => u.status === 'ACTIVE' && !u.employeeId)
    : [];
  const openPortalModal = () => {
    setPortalError('');
    setPortalForm({
      mode: 'create',
      existingUserId: '',
      name: employee.name || '',
      email: employee.officeEmail || employee.personalEmail || '',
      sendEmail: smtpConfigured,
    });
    setPortalModalOpen(true);
  };

  const timeline = book?.timeline || [];
  const payEntries = timeline.filter((t) => t.PayHistoryEntry);

  const openProfileModal = () => {
    setError('');
    setProfileForm({
      name: employee.name || '',
      officeEmail: employee.officeEmail || '',
      personalEmail: employee.personalEmail || '',
      employmentType: employee.employmentType || 'REGULAR',
      designation: employee.designation || '',
      department: employee.department || '',
      branchName: employee.branchName || '',
      branchCode: employee.branchCode || '',
    });
    setProfileModalOpen(true);
  };

  const openPositionModal = () => {
    setError('');
    setPositionForm({
      branchId: currentStructure?.branchId ? String(currentStructure.branchId) : '',
      departmentId: currentStructure?.departmentId ? String(currentStructure.departmentId) : '',
      positionId: currentStructure?.positionId ? String(currentStructure.positionId) : '',
      effectiveFrom: structureToday,
    });
    setPositionModalOpen(true);
  };

  const openScaleModal = () => {
    setError('');
    setScaleForm({
      currentPayScaleId: employee.currentPayScaleId ? String(employee.currentPayScaleId) : '',
      currentStageId: employee.currentStageId ? String(employee.currentStageId) : '',
    });
    setScaleModalOpen(true);
  };

  const openPayModal = () => {
    setError('');
    setPayForm({
      hraType: employee.hraType || 'PERCENT',
      fixedHraAmount: employee.fixedHraAmount ?? '',
      riskAllowance: employee.riskAllowance ?? '',
      otherAllowance: employee.otherAllowance ?? '',
      daType: employee.daType || 'PERCENT',
      fixedDaAmount: employee.fixedDaAmount ?? '',
      pfApplicable: employee.pfApplicable !== false,
      epsApplicable: employee.epsApplicable !== false,
      vpfPercent: employee.vpfPercent ?? '',
      welfareFundOptIn: Boolean(employee.welfareFundOptIn),
      welfareFundAmount: employee.welfareFundAmount ?? '',
      gsliOptIn: Boolean(employee.gsliOptIn),
      gsliAmount: employee.gsliAmount ?? '',
      taxRegime: employee.taxRegime || 'NEW',
      ptAmount: employee.ptAmount ?? '',
      taxOtherDeductions: employee.taxOtherDeductions ?? '',
    });
    setPayModalOpen(true);
  };

  const calculateYears = (fromDate, toDate) => {
    if (!fromDate) return null;
    const from = new Date(fromDate);
    const to = toDate ? new Date(toDate) : new Date();
    const diff = (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
    return diff > 0 ? `${Math.floor(diff)} yrs` : null;
  };

  const serviceYears = calculateYears(employee.doj);
  const remainingYears = book?.effectiveRetirementDate ? calculateYears(new Date(), book.effectiveRetirementDate) : null;
  const totalAllowances = employee.directPay ? 0 : Number(employee.riskAllowance || 0) + Number(employee.otherAllowance || 0);

  const getTabBadge = (t) => {
    if (t === 'Service Book') return book?.timelineCount ?? 0;
    if (t === 'Pay History') return payEntries.length;
    if (t === 'Leave' && balances?.rows) return balances.rows.length;
    return null;
  };

  return (
    <div className="page">
      <div className="employee-header-section">
        <div className="employee-breadcrumbs">
          <button type="button" className="employee-breadcrumb-btn" onClick={() => navigate('/people')}>
            ← People
          </button>
          <span className="employee-breadcrumb-sep">/</span>
          <span>{employee.name}</span>
        </div>

        <div className="employee-profile-card">
          <div className="employee-profile-main">
            <div className="employee-avatar">
              {employee.name ? employee.name.charAt(0).toUpperCase() : 'E'}
            </div>
            <div className="employee-identity">
              <div className="employee-title-row">
                <h1 className="employee-name">{employee.name}</h1>
                <Badge variant={employee.status === 'ACTIVE' ? 'success' : 'default'}>
                  {employee.status}
                </Badge>
                <span className="employee-code-badge mono">ID: {employee.empCode}</span>
              </div>
              <p className="employee-designation">
                <span>{currentPositionName}</span>
                {!useStructureSource && employee.PostCadre?.name && employee.designation && employee.PostCadre.name !== employee.designation && (
                  <span className="employee-cadre-tag"> ({employee.PostCadre.name})</span>
                )}
                {currentDepartmentName && currentDepartmentName !== 'Not Assigned' && currentDepartmentName !== 'No department' ? (
                  <span className="employee-dept-tag"> · Dept: <strong>{currentDepartmentName}</strong></span>
                ) : (
                  <span className="employee-dept-tag" style={{ opacity: 0.65 }}> · Dept: {currentDepartmentName}</span>
                )}
                <span className="employee-branch-tag"> · {currentBranchName}</span>
              </p>
            </div>
          </div>
          <div className="employee-profile-actions">
            {canPermission('people.edit', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']) && <Button variant="secondary" onClick={openProfileModal}>Edit Details</Button>}
            {isOrgAdmin && (
              <Button variant="secondary" onClick={openPortalModal}>
                {linkedAccount ? 'Reset Portal Password' : 'Grant Portal Login'}
              </Button>
            )}
            {canPermission('transfers.manage', ['ORG_ADMIN']) && <Button variant="secondary" onClick={() => navigate(`/organisation-structure?employee=${encodeURIComponent(id)}`)}>Schedule transfer</Button>}
            {canPermission('compensation.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY']) && <Button variant="secondary" onClick={() => navigate(`/employees/${id}/compensation`)}>Salary Assignment</Button>}
            {!approvalMode && !employee.directPay && canPermission('compensation.prepare', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']) && <Button variant="secondary" onClick={openScaleModal}>Change Pay Scale</Button>}
            {employee.directPay && canPermission('compensation.prepare', approvalMode ? ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER'] : ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']) && <Button variant="secondary" onClick={() => { setSalaryForm({ amount: String(book?.effectiveCompensation?.basicPay || employee.currentBasicPay || ''), reason: '', effectiveDate: '' }); setError(''); setSalaryModalOpen(true); }}>Prepare salary change</Button>}
            {(approvalMode ? canPermission('financialChanges.prepare', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER']) : canPermission('people.edit', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'])) && <Button variant="secondary" onClick={openPayModal}>Salary &amp; Allowance Options</Button>}
            <Button variant="secondary" onClick={() => navigate('/people')}>Back</Button>
          </div>
        </div>
      </div>

      {useStructureSource && <Card title="Current organisation structure">
        {!canViewStructure && <div className="auth-notice" role="status">Authoritative assignment details are not visible under your current permissions.</div>}
        {canViewStructure && structureAssignmentsQuery.isLoading && <p>Loading current organisation assignment…</p>}
        {canViewStructure && structureAssignmentsQuery.error && <div className="auth-error" role="alert">{structureAssignmentsQuery.error.message || 'Could not load the current organisation assignment.'} Check structure access and retry.</div>}
        {canViewStructure && structureAssignmentsQuery.isSuccess && visibleCurrentAssignments.length === 0 && <div className="auth-notice" role="status"><strong>Legacy assignment warning:</strong> no current authoritative assignment was returned. Older branch or department values may be missing, expired, or ambiguous. Resolve the record through Staffing before scheduling a transfer.</div>}
        {canViewStructure && structureAssignmentsQuery.isSuccess && visibleCurrentAssignments.length > 1 && <div className="auth-error" role="alert"><strong>Ambiguous current assignment:</strong> multiple active structure assignments were returned. Resolve this in Staffing before scheduling a transfer.</div>}
        {currentStructure && (
          <>
            <div className="form-grid"><div><strong>Branch / office</strong><p>{currentBranchName}</p></div><div><strong>Department</strong><p>{currentDepartmentName}</p></div><div><strong>Position</strong><p>{currentPositionName}</p></div><div><strong>Effective from</strong><p className="mono">{currentStructure.effectiveFrom}</p></div></div>
            {canPermission('assignments.manage', ['ORG_ADMIN']) && (
              <div className="card-actions" style={{ marginTop: '0.75rem' }}>
                <Button size="sm" variant="secondary" onClick={openPositionModal}>Change Position</Button>
              </div>
            )}
          </>
        )}
      </Card>}

      {isOrgAdmin && (
        <Card title="Roles & Portal Access">
          {!linkedAccount ? (
            <p className="form-note">No active portal login is linked to this employee yet. Use <strong>Grant Portal Login</strong> above to create or link an account.</p>
          ) : (
            <div className="stack-sm">
              <div className="form-grid">
                <div><strong>Portal Account</strong><p className="mono">{linkedAccount.email}</p></div>
                <div>
                  <strong>Active Role Assignments</strong>
                  {userRoleAssignmentsQuery.isLoading ? <p>Loading roles…</p> : (
                    <div className="row-actions" style={{ flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.25rem' }}>
                      {(userRoleAssignmentsQuery.data?.rows || []).filter((a) => a.status === 'ACTIVE').map((a) => {
                        const roleObj = (roleData?.rows || []).find((r) => String(r.id) === String(a.roleId));
                        return (
                          <Badge key={a.id} variant="primary">
                            {roleObj?.name || `Role #${a.roleId}`} ({a.scopeType})
                          </Badge>
                        );
                      })}
                      {!(userRoleAssignmentsQuery.data?.rows || []).some((a) => a.status === 'ACTIVE') && (
                        <Badge variant="default">{linkedAccount.role?.replace(/_/g, ' ')}</Badge>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Employment Details Ribbon (Clean horizontal metadata) */}
      <div className="employee-meta-strip">
        <div className="meta-strip-item">
          <span className="meta-strip-label">Department</span>
          <span className="meta-strip-val" title={currentDepartmentName}>
            {currentDepartmentName || <span style={{ opacity: 0.5, fontWeight: 400 }}>Not Assigned</span>}
          </span>
        </div>
        <div className="meta-strip-item">
          <span className="meta-strip-label">Branch / Office</span>
          <span className="meta-strip-val" title={currentBranchName}>
            {currentBranchName}
          </span>
        </div>
        <div className="meta-strip-item">
          <span className="meta-strip-label">{employee.directPay ? 'Payroll Type' : 'Pay Scale & Grade'}</span>
          <span className="meta-strip-val" title={employee.CurrentPayScale?.name || '—'}>
            {employee.directPay ? 'Bank-set salary' : book?.effectiveCompensation?.postName || employee.CurrentPayScale?.name || '—'}
          </span>
        </div>
        <div className="meta-strip-item">
          <span className="meta-strip-label">{employee.directPay ? 'Payroll Type' : 'Scale Stage'}</span>
          <span className="meta-strip-val mono">
            {employee.directPay ? 'Direct pay' : `Stage ${book?.effectiveCompensation?.stageNo ?? employee.CurrentPayStage?.stageNo ?? '—'}`}
          </span>
        </div>
        <div className="meta-strip-item">
          <span className="meta-strip-label">Date of Joining</span>
          <span className="meta-strip-val mono">
            {fmt.date(employee.doj)}
            {serviceYears && <span className="meta-strip-sub">({serviceYears})</span>}
          </span>
        </div>
        <div className="meta-strip-item">
          <span className="meta-strip-label">Retirement Date</span>
          <span className="meta-strip-val mono">
            {fmt.date(book?.effectiveRetirementDate)}
            {remainingYears && <span className="meta-strip-sub">({remainingYears} left)</span>}
          </span>
        </div>
      </div>

      {/* High-Impact Numeric KPI Stat Grid */}
      <div className="stat-grid">
        <div className="stat-ledger">
          <div className="stat-ledger-label">{employee.directPay ? 'Bank-set Gross' : 'Basic Pay'}</div>
          <div className="stat-ledger-value mono">{fmt.money(book?.effectiveCompensation?.basicPay ?? employee.currentBasicPay)}</div>
          <div className="stat-ledger-sub">{employee.directPay ? 'Fixed monthly salary' : `Stage ${book?.effectiveCompensation?.stageNo ?? employee.CurrentPayStage?.stageNo ?? '—'} basic`}</div>
        </div>
        <div className="stat-ledger">
          <div className="stat-ledger-label">Monthly Allowances</div>
          <div className="stat-ledger-value mono">{fmt.money(totalAllowances)}</div>
          <div className="stat-ledger-sub">
            {employee.directPay ? 'Fixed bank-set gross' : Number(employee.riskAllowance) > 0 ? `Risk: ${fmt.money(employee.riskAllowance)}` : 'Standard allowances'}
          </div>
        </div>
        <div className="stat-ledger">
          <div className="stat-ledger-label">HRA Scheme</div>
          <div className="stat-ledger-value mono">
            {employee.hraType === 'FIXED' ? fmt.money(employee.fixedHraAmount) : 'Formula (%)'}
          </div>
          <div className="stat-ledger-sub">
            {employee.hraType === 'FIXED' ? 'Fixed allowance' : 'Percentage based'}
          </div>
        </div>
        <div className="stat-ledger">
          <div className="stat-ledger-label">Service Events</div>
          <div className="stat-ledger-value mono">{book?.timelineCount || 0}</div>
          <div className="stat-ledger-sub">Logged entries</div>
        </div>
        <div className="stat-ledger">
          <div className="stat-ledger-label">Engagement</div>
          <div className="stat-ledger-value mono" style={{ fontSize: 'var(--text-base)' }}>
            {employee.employmentType || 'REGULAR'}
          </div>
          <div className="stat-ledger-sub">{employee.taxRegime || 'NEW'} Tax Regime</div>
        </div>
      </div>

      <div className="tabs">
        {TABS.map((t) => {
          const badgeCount = getTabBadge(t);
          return (
            <button key={t} className={`tab ${tab === t ? 'tab-active' : ''}`} onClick={() => setTab(t)}>
              {t}
              {badgeCount !== null && badgeCount > 0 ? <span className="tab-badge">{badgeCount}</span> : null}
            </button>
          );
        })}
      </div>

      {tab === 'Service Book' && (
        <>
        <Card noPadding>
          <div className="table-toolbar">
            <span className="mono">{book?.timelineCount || 0} entries</span>
            {canPermission('hr.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']) && <Button onClick={() => { setError(''); setEventOpen(true); }}>Add Entry</Button>}
          </div>
          <div className="service-book-timeline">
            {timeline.length ? timeline.map((entry) => (
              <div key={entry.id} className="timeline-entry">
                <div className="timeline-date mono">{fmt.date(entry.eventDate)}</div>
                <div className="timeline-content">
                  <div className="timeline-event">{entry.eventType?.replace(/_/g, ' ')}</div>
                  {entry.PayHistoryEntry && (
                    <div className="timeline-pay mono">
                      Pay {fmt.money(entry.PayHistoryEntry.newBasicPay)}
                      {entry.PayHistoryEntry.previousBasicPay != null && ` (from ${fmt.money(entry.PayHistoryEntry.previousBasicPay)})`}
                    </div>
                  )}
                  {entry.GovernmentOrder && <div className="timeline-particulars">GO: {entry.GovernmentOrder.goNumber}</div>}
                  {entry.RuleReference && <div className="timeline-particulars">Rule: {entry.RuleReference.ruleNumber || entry.RuleReference.title}</div>}
                  {entry.orderRef && <div className="timeline-particulars">Ref: {entry.orderRef}</div>}
                  {entry.remarks && <div className="timeline-particulars">{entry.remarks}</div>}
                  {entry.document && <div className="timeline-stamp"><Badge stamp variant="info">Document</Badge></div>}
                </div>
              </div>
            )) : <EmptyState title="No service book entries" description="Entries appear here as events are recorded." />}
          </div>
        </Card>
        <ServiceBookPayslips payslips={book?.payslips} />
        </>
      )}

      {tab === 'Pay History' && (
        <Card noPadding>
          <table className="table">
            <thead>
              <tr>
                <th className="table-th">Date</th>
                <th className="table-th">Event</th>
                <th className="table-th table-th-right">Previous</th>
                <th className="table-th table-th-right">New Basic</th>
              </tr>
            </thead>
            <tbody>
              {payEntries.length ? payEntries.map((row) => (
                <tr key={row.id} className="table-row">
                  <td className="table-td mono">{fmt.date(row.eventDate)}</td>
                  <td className="table-td">{row.eventType?.replace(/_/g, ' ')}</td>
                  <td className="table-td table-td-right mono">{fmt.money(row.PayHistoryEntry.previousBasicPay)}</td>
                  <td className="table-td table-td-right mono">{fmt.money(row.PayHistoryEntry.newBasicPay)}</td>
                </tr>
              )) : (
                <tr><td colSpan={4}><EmptyState title="No pay history" description="Increments and promotions posted by the pay engines appear here." /></td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'Leave' && (
        <Card title="Leave Balances" noPadding>
          <table className="table">
            <thead>
              <tr>
                <th className="table-th">Leave Type</th>
                <th className="table-th table-th-right">Opening</th>
                <th className="table-th table-th-right">Accrued</th>
                <th className="table-th table-th-right">Availed</th>
                <th className="table-th table-th-right">Closing</th>
              </tr>
            </thead>
            <tbody>
              {(balances?.rows || []).length ? balances.rows.map((b) => (
                <tr key={b.id} className="table-row">
                  <td className="table-td">{b.LeaveType?.name || '—'}</td>
                  <td className="table-td table-td-right mono">{Number(b.openingBalance)}</td>
                  <td className="table-td table-td-right mono">{Number(b.accrued)}</td>
                  <td className="table-td table-td-right mono">{Number(b.availed)}</td>
                  <td className="table-td table-td-right mono">{Number(b.closingBalance)}</td>
                </tr>
              )) : (
                <tr><td colSpan={5}><EmptyState title="No leave balances" description="Balances appear once accrual is run for a leave type." /></td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'Attendance' && <EmployeeAttendanceTab employeeId={id} />}
      {tab === 'Master Information' && <EmployeeMasterInformationTab employeeId={id} canEdit={canPermission('people.edit', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'])} />}
      {tab === 'Bank Accounts' && <EmployeeBankAccountsTab employeeId={id} />}
      {tab === 'Loans' && <EmployeeLoansTab employeeId={id} />}
      {tab === 'Documents' && <EmployeeDocumentsTab employeeId={id} />}
      {tab === 'Payslip' && <EmployeePayslipTab employeeId={id} employeeName={employee.name} directPay={employee.directPay} />}

      <Modal open={salaryModalOpen} onClose={() => setSalaryModalOpen(false)} title="Change Bank-set Salary"
        footer={<><Button variant="secondary" onClick={() => setSalaryModalOpen(false)}>Cancel</Button><Button loading={updateSalary.isPending} disabled={!Number(salaryForm.amount) || !salaryForm.reason.trim() || (approvalMode && !salaryForm.effectiveDate)} onClick={() => { setError(''); updateSalary.mutate(salaryForm); }}>{approvalMode ? 'Send for approval' : 'Save Salary'}</Button></>}>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <div className="form-grid">
          <Input id="direct-salary" label="Monthly Gross Salary (₹)" type="number" value={salaryForm.amount} onChange={(e) => setSalaryForm((s) => ({ ...s, amount: e.target.value }))} mono required />
          <Input id="direct-salary-reason" label="Reason for Change" value={salaryForm.reason} onChange={(e) => setSalaryForm((s) => ({ ...s, reason: e.target.value }))} required />
          {approvalMode && <Input id="direct-salary-date" label="Effective date" type="date" value={salaryForm.effectiveDate} onChange={(e) => setSalaryForm((s) => ({ ...s, effectiveDate: e.target.value }))} required />}
        </div>
      </Modal>

      <Modal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Salary & Allowance Options"
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayModalOpen(false)}>Cancel</Button>
            <Button
              loading={updatePay.isPending}
              disabled={approvalMode && (!payApproval.effectiveDate || !payApproval.reason.trim())}
              onClick={() => {
                setError('');
                const patch = {
                  ...(employee.directPay ? {} : {
                    hraType: payForm.hraType,
                    fixedHraAmount: payForm.hraType === 'FIXED' ? (payForm.fixedHraAmount === '' ? null : Number(payForm.fixedHraAmount)) : null,
                    daType: payForm.daType,
                    fixedDaAmount: payForm.daType === 'FIXED' ? (payForm.fixedDaAmount === '' ? null : Number(payForm.fixedDaAmount)) : null,
                    riskAllowance: payForm.riskAllowance === '' ? null : Number(payForm.riskAllowance),
                    otherAllowance: payForm.otherAllowance === '' ? null : Number(payForm.otherAllowance),
                  }),
                  pfApplicable: payForm.pfApplicable,
                  epsApplicable: payForm.epsApplicable,
                  vpfPercent: payForm.vpfPercent === '' ? 0 : Number(payForm.vpfPercent),
                  welfareFundOptIn: Boolean(payForm.welfareFundOptIn),
                  welfareFundAmount: payForm.welfareFundOptIn && payForm.welfareFundAmount !== '' ? Number(payForm.welfareFundAmount) : null,
                  gsliOptIn: Boolean(payForm.gsliOptIn),
                  gsliAmount: payForm.gsliOptIn && payForm.gsliAmount !== '' ? Number(payForm.gsliAmount) : null,
                  taxRegime: payForm.taxRegime || 'NEW',
                  ptAmount: payForm.ptAmount === '' ? null : Number(payForm.ptAmount),
                  taxOtherDeductions: payForm.taxOtherDeductions === '' ? null : Number(payForm.taxOtherDeductions),
                };
                updatePay.mutate(patch);
              }}
            >
              {approvalMode ? 'Send for approval' : 'Save Options'}
            </Button>
          </>
        }
      >
        <form noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          {approvalMode && <div className="form-grid"><Input id="allowance-effective-date" label="Effective date" type="date" value={payApproval.effectiveDate} onChange={e => setPayApproval({ ...payApproval, effectiveDate: e.target.value })} /><Input id="allowance-reason" label="Reason" value={payApproval.reason} onChange={e => setPayApproval({ ...payApproval, reason: e.target.value })} /></div>}
          {!employee.directPay && (
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="modal-emp-hratype">HRA Basis</label>
                <select id="modal-emp-hratype" className="input" value={payForm.hraType || 'PERCENT'} onChange={(e) => setPayForm({ ...payForm, hraType: e.target.value })}>
                  <option value="PERCENT">Calculated from Basic Pay (%)</option>
                  <option value="FIXED">Fixed Amount</option>
                </select>
              </div>
              {payForm.hraType === 'FIXED' && (
                <Input id="modal-emp-fixed-hra" label="Fixed HRA Amount (₹)" type="number" step="1" value={payForm.fixedHraAmount} onChange={(e) => setPayForm({ ...payForm, fixedHraAmount: e.target.value })} mono required hint="Fixed HRA is still subject to the bank's maximum HRA ceiling." />
              )}
              <div className="field">
                <label className="field-label" htmlFor="modal-emp-datype">DA Basis</label>
                <select id="modal-emp-datype" className="input" value={payForm.daType || 'PERCENT'} onChange={(e) => setPayForm({ ...payForm, daType: e.target.value })}>
                  <option value="PERCENT">Bank DA %</option>
                  <option value="FIXED">Fixed Amount</option>
                </select>
              </div>
              {payForm.daType === 'FIXED' && (
                <Input id="modal-emp-fixed-da" label="Fixed DA Amount (₹)" type="number" step="1" value={payForm.fixedDaAmount} onChange={(e) => setPayForm({ ...payForm, fixedDaAmount: e.target.value })} mono required />
              )}
              <Input id="emp-risk-allowance" label="Risk Allowance (₹)" type="number" step="1" value={payForm.riskAllowance} onChange={(e) => setPayForm({ ...payForm, riskAllowance: e.target.value })} mono hint="Set 0 or leave empty to remove." />
              <Input id="emp-other-allowance" label="Other Allowance (₹)" type="number" step="1" value={payForm.otherAllowance} onChange={(e) => setPayForm({ ...payForm, otherAllowance: e.target.value })} mono />
            </div>
          )}
          <div className="form-grid" style={{ marginTop: '0.75rem' }}>
            <label className="checkbox-row">
              <input type="checkbox" checked={payForm.pfApplicable} onChange={(e) => setPayForm({ ...payForm, pfApplicable: e.target.checked })} />
              <span>Provident Fund applies</span>
            </label>
            {payForm.pfApplicable && (
              <label className="checkbox-row">
                <input type="checkbox" checked={payForm.epsApplicable} onChange={(e) => setPayForm({ ...payForm, epsApplicable: e.target.checked })} />
                <span>Pension (EPS) member — untick to send the whole employer share to EPF</span>
              </label>
            )}
            <Input id="emp-vpf-percent" label="VPF (%)" type="number" step="0.5" min="0" max="100" value={payForm.vpfPercent} onChange={(e) => setPayForm({ ...payForm, vpfPercent: e.target.value })} mono />
            <div className="field">
              <label className="field-label" htmlFor="emp-tax-regime">Tax Regime</label>
              <select id="emp-tax-regime" className="input" value={payForm.taxRegime || 'NEW'} onChange={(e) => setPayForm({ ...payForm, taxRegime: e.target.value })}>
                <option value="NEW">New Regime</option>
                <option value="OLD">Old Regime</option>
              </select>
            </div>
            <Input id="emp-pt-amount" label="Professional Tax Override (₹)" type="number" step="1" value={payForm.ptAmount} onChange={(e) => setPayForm({ ...payForm, ptAmount: e.target.value })} mono />
            <Input id="emp-tax-other" label="Other Tax Deductions (₹)" type="number" step="1" value={payForm.taxOtherDeductions} onChange={(e) => setPayForm({ ...payForm, taxOtherDeductions: e.target.value })} mono />
            <label className="checkbox-row">
              <input type="checkbox" checked={Boolean(payForm.welfareFundOptIn)} onChange={(e) => setPayForm({ ...payForm, welfareFundOptIn: e.target.checked })} />
              <span>Welfare Fund Opt-in</span>
            </label>
            {payForm.welfareFundOptIn && (
              <Input id="emp-welfare-amount" label="Welfare Fund Override (₹)" type="number" step="1" value={payForm.welfareFundAmount} onChange={(e) => setPayForm({ ...payForm, welfareFundAmount: e.target.value })} mono />
            )}
            <label className="checkbox-row">
              <input type="checkbox" checked={Boolean(payForm.gsliOptIn)} onChange={(e) => setPayForm({ ...payForm, gsliOptIn: e.target.checked })} />
              <span>GSLI Opt-in</span>
            </label>
            {payForm.gsliOptIn && (
              <Input id="emp-gsli-amount" label="GSLI Override (₹)" type="number" step="1" value={payForm.gsliAmount} onChange={(e) => setPayForm({ ...payForm, gsliAmount: e.target.value })} mono />
            )}
          </div>
        </form>
      </Modal>

      <Modal
        open={scaleModalOpen}
        onClose={() => setScaleModalOpen(false)}
        title="Change Bank Pay Scale & Stage"
        footer={
          <>
            <Button variant="secondary" onClick={() => setScaleModalOpen(false)}>Cancel</Button>
            <Button
              loading={updatePayScale.isPending}
              disabled={!scaleForm.currentPayScaleId || !scaleForm.currentStageId}
              onClick={() => {
                setError('');
                const chosenStage = (payScaleStagesQuery.data?.rows || []).find((st) => String(st.id) === String(scaleForm.currentStageId));
                const stagePay = chosenStage?.amount ?? chosenStage?.basicPay;
                updatePayScale.mutate({
                  currentPayScaleId: Number(scaleForm.currentPayScaleId),
                  currentStageId: Number(scaleForm.currentStageId),
                  ...(stagePay != null ? { currentBasicPay: Number(stagePay) } : {}),
                });
              }}
            >
              Save Pay Scale
            </Button>
          </>
        }
      >
        <form noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="field">
            <label className="field-label" htmlFor="emp-pay-scale">Pay Scale</label>
            <select
              id="emp-pay-scale"
              className="input"
              value={scaleForm.currentPayScaleId}
              onChange={(e) => setScaleForm({ currentPayScaleId: e.target.value, currentStageId: '' })}
            >
              <option value="">Select pay scale</option>
              {(payScalesQuery.data?.rows || []).filter((s) => s.status === 'ACTIVE').map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.code ? ` (${s.code})` : ''}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="emp-pay-stage">Stage</label>
            <select
              id="emp-pay-stage"
              className="input"
              value={scaleForm.currentStageId}
              disabled={!scaleForm.currentPayScaleId || payScaleStagesQuery.isLoading}
              onChange={(e) => setScaleForm((f) => ({ ...f, currentStageId: e.target.value }))}
            >
              <option value="">{payScaleStagesQuery.isLoading ? 'Loading stages…' : 'Select stage'}</option>
              {(payScaleStagesQuery.data?.rows || []).map((st) => (
                <option key={st.id} value={st.id}>Stage {st.stageNo} · {fmt.money(st.amount ?? st.basicPay)}</option>
              ))}
            </select>
          </div>
        </form>
      </Modal>

      <Modal
        open={positionModalOpen}
        onClose={() => setPositionModalOpen(false)}
        title="Change Employee Position"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPositionModalOpen(false)}>Cancel</Button>
            <Button
              loading={updatePosition.isPending}
              disabled={!positionForm.branchId || !positionForm.effectiveFrom}
              onClick={() => {
                setError('');
                updatePosition.mutate({
                  assignmentId: currentStructure.id,
                  payload: {
                    branchId: Number(positionForm.branchId),
                    departmentId: positionForm.departmentId ? Number(positionForm.departmentId) : null,
                    positionId: positionForm.positionId ? Number(positionForm.positionId) : null,
                    effectiveFrom: positionForm.effectiveFrom,
                  },
                });
              }}
            >
              Save Position
            </Button>
          </>
        }
      >
        <form noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="field">
            <label className="field-label" htmlFor="emp-pos-branch">Branch / Head Office</label>
            <select
              id="emp-pos-branch"
              className="input"
              value={positionForm.branchId}
              onChange={(e) => setPositionForm({ ...positionForm, branchId: e.target.value, departmentId: '', positionId: '' })}
            >
              <option value="">Select unit</option>
              {(structureBranchesQuery.data?.rows || []).filter((b) => b.status === 'ACTIVE' && b.code !== '__STANDALONE__').map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="emp-pos-dept">Department</label>
            <select
              id="emp-pos-dept"
              className="input"
              value={positionForm.departmentId}
              onChange={(e) => setPositionForm({ ...positionForm, departmentId: e.target.value, positionId: '' })}
            >
              <option value="">No department</option>
              {(structureDepartmentsQuery.data?.rows || []).filter((d) => d.status === 'ACTIVE' && String(d.branchId) === String(positionForm.branchId)).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="emp-pos-position">Position</label>
            <select
              id="emp-pos-position"
              className="input"
              value={positionForm.positionId}
              onChange={(e) => {
                const pos = (structurePositionsQuery.data?.rows || []).find((p) => String(p.id) === e.target.value);
                setPositionForm((f) => ({ ...f, positionId: e.target.value, ...(pos?.departmentId ? { departmentId: String(pos.departmentId) } : {}) }));
              }}
            >
              <option value="">No position</option>
              {(structurePositionsQuery.data?.rows || []).filter((p) => p.status === 'ACTIVE' && String(p.branchId) === String(positionForm.branchId) && (!positionForm.departmentId || String(p.departmentId) === String(positionForm.departmentId))).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <Input id="emp-pos-date" label="Effective From" type="date" value={positionForm.effectiveFrom} onChange={(e) => setPositionForm({ ...positionForm, effectiveFrom: e.target.value })} required />
        </form>
      </Modal>

      <Modal
        open={eventOpen}
        onClose={() => setEventOpen(false)}
        title="Add Service Book Entry"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEventOpen(false)}>Cancel</Button>
            <Button loading={addEvent.isPending} onClick={() => { setError(''); addEvent.mutate(eventForm); }}>Add Entry</Button>
          </>
        }
      >
        <form noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="field">
            <label className="field-label" htmlFor="ev-type">Event Type</label>
            <select id="ev-type" className="input" value={eventForm.eventType} onChange={(e) => setEventForm({ ...eventForm, eventType: e.target.value })}>
              {NON_PAY_EVENTS.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
          </div>
          <Input id="ev-date" label="Event Date" type="date" value={eventForm.eventDate} onChange={(e) => setEventForm({ ...eventForm, eventDate: e.target.value })} required />
          <Input id="ev-remarks" label="Remarks" value={eventForm.remarks} onChange={(e) => setEventForm({ ...eventForm, remarks: e.target.value })} />
          <p className="form-note">Increments, promotions, higher grade and pay revisions are posted by the pay engines, not entered here.</p>
        </form>
      </Modal>

      <Modal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        title="Edit Employee Details"
        footer={
          <>
            <Button variant="secondary" onClick={() => setProfileModalOpen(false)}>Cancel</Button>
            <Button loading={updateProfile.isPending} onClick={() => {
              setError('');
              const payload = permissionMode
                ? {
                    name: profileForm.name,
                    officeEmail: profileForm.officeEmail,
                    personalEmail: profileForm.personalEmail,
                    employmentType: profileForm.employmentType,
                  }
                : profileForm;
              updateProfile.mutate(payload);
            }}>Save Details</Button>
          </>
        }
      >
        <form noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <Input id="profile-name" label="Full Name" value={profileForm.name} onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })} required />
          <Input id="profile-office-email" label="Office Email" type="email" value={profileForm.officeEmail} onChange={(e) => setProfileForm({ ...profileForm, officeEmail: e.target.value })} />
          <Input id="profile-personal-email" label="Personal Email" type="email" value={profileForm.personalEmail} onChange={(e) => setProfileForm({ ...profileForm, personalEmail: e.target.value })} />
          <div className="field">
            <label className="field-label" htmlFor="profile-emp-type">Engagement Type</label>
            <select id="profile-emp-type" className="input" value={profileForm.employmentType} onChange={(e) => setProfileForm({ ...profileForm, employmentType: e.target.value })}>
              <option value="REGULAR">Regular</option>
              <option value="PROBATION">Probation</option>
              <option value="CONTRACT">Contract</option>
              <option value="TEMPORARY">Temporary</option>
            </select>
          </div>
          {!permissionMode && (
            <>
              <Input id="profile-department" label="Department" value={profileForm.department} placeholder="e.g. Accounts & Audit, Operations, IT" onChange={(e) => setProfileForm({ ...profileForm, department: e.target.value })} />
              <Input id="profile-designation" label="Designation" value={profileForm.designation} placeholder="e.g. Branch Manager, Senior Accountant" onChange={(e) => setProfileForm({ ...profileForm, designation: e.target.value })} />
              <Input id="profile-branch" label="Branch / Office Name" value={profileForm.branchName} placeholder="e.g. Manjeri Main Branch" onChange={(e) => setProfileForm({ ...profileForm, branchName: e.target.value })} />
              <Input id="profile-branch-code" label="Branch Code" value={profileForm.branchCode} placeholder="e.g. BR-001" onChange={(e) => setProfileForm({ ...profileForm, branchCode: e.target.value })} />
            </>
          )}
        </form>
      </Modal>

      <Modal
        open={portalModalOpen}
        onClose={() => setPortalModalOpen(false)}
        title={linkedAccount ? `Reset Portal Password · ${employee.name}` : `Grant Portal & Mobile Login · ${employee.name}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPortalModalOpen(false)}>Cancel</Button>
            <Button
              loading={createPortalUser.isPending || linkExistingUser.isPending || resetPortalPassword.isPending}
              disabled={!linkedAccount && (portalForm.mode === 'link' ? !portalForm.existingUserId : !baselineRole)}
              onClick={() => {
                setPortalError('');
                if (linkedAccount) {
                  resetPortalPassword.mutate({ target: linkedAccount, sendEmail: portalForm.sendEmail });
                } else if (portalForm.mode === 'link') {
                  linkExistingUser.mutate(portalForm.existingUserId);
                } else {
                  createPortalUser.mutate(portalForm);
                }
              }}
            >
              {linkedAccount
                ? 'Issue Temporary Password'
                : portalForm.mode === 'link'
                  ? 'Link Existing User'
                  : 'Create Portal Login'}
            </Button>
          </>
        }
      >
        {portalError && <div className="auth-error" role="alert">{portalError}</div>}
        {linkedAccount ? (
          <p>
            Issue a new temporary password for <strong>{linkedAccount.name}</strong> (<span className="mono">{linkedAccount.email}</span>).
            They will be asked to choose a new password on their next Employee Self-Service portal login, and any linked mobile devices will be signed out until re-linked.
          </p>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              setPortalError('');
              if (portalForm.mode === 'link') {
                if (portalForm.existingUserId) linkExistingUser.mutate(portalForm.existingUserId);
              } else {
                createPortalUser.mutate(portalForm);
              }
            }}
          >
            {unlinkedUsers.length > 0 && (
              <div className="form-field">
                <label className="form-label" htmlFor="emp-portal-mode">Action</label>
                <select
                  id="emp-portal-mode"
                  className="input"
                  value={portalForm.mode}
                  onChange={(e) => {
                    setPortalError('');
                    setPortalForm({ ...portalForm, mode: e.target.value });
                  }}
                >
                  <option value="create">Create new portal login</option>
                  <option value="link">Link an already created user ({unlinkedUsers.length} available)</option>
                </select>
              </div>
            )}
            {portalForm.mode === 'link' && unlinkedUsers.length > 0 ? (
              <div className="form-field">
                <label className="form-label" htmlFor="emp-portal-existing-user">Existing User Account</label>
                <select
                  id="emp-portal-existing-user"
                  className="input"
                  value={portalForm.existingUserId}
                  onChange={(e) => setPortalForm({ ...portalForm, existingUserId: e.target.value })}
                  required
                >
                  <option value="">Select an unlinked active user...</option>
                  {unlinkedUsers.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.name} · {u.email} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <Input
                  id="emp-portal-name"
                  label="Account Name"
                  value={portalForm.name}
                  onChange={(e) => setPortalForm({ ...portalForm, name: e.target.value })}
                  required
                />
                <Input
                  id="emp-portal-email"
                  label="Login Email"
                  type="email"
                  value={portalForm.email}
                  onChange={(e) => setPortalForm({ ...portalForm, email: e.target.value })}
                  required
                />
              </>
            )}
          </form>
        )}
        {(linkedAccount || portalForm.mode !== 'link') && (
          smtpConfigured ? (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(portalForm.sendEmail)}
                onChange={(e) => setPortalForm({ ...portalForm, sendEmail: e.target.checked })}
              />
              <span>Send temporary password by email (uncheck to bypass email and share manually)</span>
            </label>
          ) : (
            <p className="form-note">
              No SMTP service is configured — email delivery will be bypassed and the temporary password will appear in a popup so you can share it directly with the employee.
            </p>
          )
        )}
      </Modal>

      <TempPasswordModal credentials={credentials} onClose={() => setCredentials(null)} />
    </div>
  );
}

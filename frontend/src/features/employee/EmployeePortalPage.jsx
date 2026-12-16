import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { masterDataApi, fmt } from '../../api/client';
import { employeeApi } from '../../api/employee';
import { useAuth } from '../../auth/AuthContext';
import { Card } from '../../components/ui/Card';
import { StatLedger } from '../../components/ui/StatLedger';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { ServiceBook } from '../employees/ServiceBook';
import { ServiceBookPayslips } from '../employees/ServiceBookPayslips';
import {
  ArrowRightIcon,
  CalendarIcon,
  ClipboardListIcon,
  ClockIcon,
  CreditCardIcon,
  DollarSignIcon,
  FileTextIcon,
  ShieldIcon,
} from '../../components/ui/Icons';
import './EmployeePortalPage.css';

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const QUICK_SERVICES = [
  { to: '/my/payslips', title: 'My Payslips', desc: 'View & download salary PDFs', Icon: DollarSignIcon },
  { to: '/my/leave', title: 'My Leave', desc: 'Apply & track leave balances', Icon: CalendarIcon },
  { to: '/my/time', title: 'Attendance', desc: 'Check-in, check-out & logs', Icon: ClockIcon },
  { to: '/my/exams', title: 'My Exams', desc: 'Bilingual exams & certificates', Icon: ClipboardListIcon },
  { to: '/my/cyber-security', title: 'Security Training', desc: 'Modules & compliance exam', Icon: ShieldIcon },
  { to: '/my/expenses', title: 'Reimbursements', desc: 'Submit & track expense claims', Icon: CreditCardIcon },
  { to: '/my/calendar', title: 'My Calendar', desc: 'Bank holidays & schedule', Icon: CalendarIcon },
  { to: '/notifications', title: 'Notifications', desc: 'Organisation alerts & updates', Icon: FileTextIcon },
];

export function EmployeePortalPage() {
  const { user } = useAuth();
  const employeeId = user?.employeeId;

  const { data: balances, error: balancesError } = useQuery({
    queryKey: ['my-leave-balances', employeeId],
    queryFn: () => employeeApi.leaveBalances(),
    enabled: !!employeeId,
  });

  const { data: applications, error: applicationsError } = useQuery({
    queryKey: ['my-leave-applications', employeeId],
    queryFn: () => employeeApi.leaveApplications(),
    enabled: !!employeeId,
  });

  const { data: book, error: bookError } = useQuery({
    queryKey: ['my-service-book', employeeId],
    queryFn: () => masterDataApi.serviceBook(employeeId),
    enabled: !!employeeId,
  });
  const employee = book?.employee;

  if (!employeeId) {
    return (
      <div className="page emp-portal">
        <header className="page-header">
          <h1>My Dashboard</h1>
          <p>Your profile, service book, and leave balances</p>
        </header>
        <Card>
          <EmptyState
            title="No employee record linked"
            description="Your account is not linked to an employee record yet. Ask your HR administrator to link it."
          />
        </Card>
      </div>
    );
  }

  const totalLeave = (balances?.rows || []).reduce((sum, b) => sum + Number(b.closingBalance || 0), 0);

  return (
    <div className="page emp-portal">
      <section className="emp-hero" aria-label="Employee profile summary">
        <div className="emp-hero-identity">
          <span className="emp-hero-eyebrow">{getGreeting()}</span>
          <h1 className="emp-hero-title">{employee?.name || user?.name || 'My Dashboard'}</h1>
          <div className="emp-hero-meta">
            {employee?.empCode && <Badge variant="info">ID: {employee.empCode}</Badge>}
            {employee?.designation && <span>{employee.designation}</span>}
            {employee?.branchName && <span>· {employee.branchName}</span>}
          </div>
        </div>
        <div className="emp-hero-actions">
          <Link className="btn btn-primary btn-sm" to="/my/time">Check-in / Attendance</Link>
          <Link className="btn btn-secondary btn-sm" to="/my/leave">Request Leave</Link>
          <Link className="btn btn-secondary btn-sm" to="/my/exams">My Exams</Link>
        </div>
      </section>

      <div className="stat-grid">
        <StatLedger label="Basic Pay" value={fmt.money(employee?.currentBasicPay)} />
        <StatLedger label="Leave Balance" value={`${totalLeave} day${totalLeave === 1 ? '' : 's'}`} />
        <StatLedger label="Date of Joining" value={fmt.date(employee?.doj)} />
        <StatLedger label="Retirement" value={fmt.date(book?.effectiveRetirementDate)} />
      </div>

      {(balancesError || applicationsError || bookError) && (
        <p className="auth-error" role="alert">{balancesError?.message || applicationsError?.message || bookError?.message}</p>
      )}

      <section className="emp-quick-section" aria-label="Employee self-service shortcuts">
        <h2 className="emp-section-title">Quick Services</h2>
        <div className="emp-quick-grid">
          {QUICK_SERVICES.map(({ to, title, desc, Icon }) => (
            <Link key={to} to={to} className="emp-quick-card">
              <span className="emp-quick-icon"><Icon size={20} /></span>
              <span className="emp-quick-copy">
                <strong>{title}</strong>
                <span>{desc}</span>
              </span>
              <ArrowRightIcon size={16} style={{ opacity: 0.45, flexShrink: 0 }} />
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="My service book">
        <h2 className="emp-section-title">My Service Book</h2>
        <ServiceBook book={book} applications={applications?.rows} balances={balances?.rows} />
      </section>

      <ServiceBookPayslips payslips={book?.payslips} />
    </div>
  );
}
export default EmployeePortalPage;

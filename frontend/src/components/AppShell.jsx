import React, { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { canVisitRoute } from '../api/organizationAccess';
import { employeeApi } from '../api/employee';
import { useAuth } from '../auth/AuthContext';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { SectionLabel } from './SectionLabel';
import { CommandPalette } from './CommandPalette';

export function AppShell() {
  const { user, canPermission, isSuperAdmin, isFeatureEnabled } = useAuth();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const cyberQuery = useQuery({
    queryKey: ['me', 'cyber-security'],
    queryFn: employeeApi.cyberSecurity,
    enabled: Boolean(user?.organizationId && user?.employeeId),
    staleTime: 60000,
  });

  const needsCyberTraining = Boolean(
    user?.employeeId &&
    cyberQuery.data?.settings?.mandatory &&
    !cyberQuery.data?.progress?.isCurrent &&
    location.pathname !== '/my/cyber-security'
  );

  const authorized = canVisitRoute(location.pathname, canPermission, isSuperAdmin, isFeatureEnabled);

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <TopBar
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
      />
      <div className="app-body">
        <Sidebar collapsed={sidebarCollapsed} />
        <main className="app-main" id="main-content">
          <SectionLabel />
          {needsCyberTraining && (
            <div className="smtp-bypass-banner" role="status" style={{ margin: '0 0 1rem' }}>
              <span>
                <strong>Mandatory Cyber Security Class &amp; Exam Pending</strong> — All employees must attend the cyber security training modules and pass the exam ({cyberQuery.data?.settings?.passPercent ?? 80}% required).
              </span>
              <Link to="/my/cyber-security" className="btn btn-primary btn-sm">Take Class &amp; Exam</Link>
            </div>
          )}
          {authorized ? <Outlet /> : <section className="page"><h1>Access unavailable</h1><p>Your current assignments do not allow this page. Ask your Organisation Admin to review your access.</p><Link to="/account" className="btn btn-secondary">Go to My Account</Link></section>}
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}

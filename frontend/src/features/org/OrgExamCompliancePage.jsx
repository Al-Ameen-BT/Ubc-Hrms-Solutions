import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { orgExamsApi } from '../../api/exams';
import { Badge, Card, EmptyState, StatLedger } from '../../components/ui';

const STATUS_BADGE = {
  PASSED: 'success',
  IN_PROGRESS: 'info',
  ASSIGNED: 'warning',
  FAILED: 'danger',
  EXPIRED: 'default',
};

export function OrgExamCompliancePage() {
  const policiesQ = useQuery({ queryKey: ['org', 'exams', 'policies'], queryFn: () => orgExamsApi.policies() });
  const complianceQ = useQuery({ queryKey: ['org', 'exams', 'compliance'], queryFn: () => orgExamsApi.compliance() });

  const policies = policiesQ.data?.rows || policiesQ.data || [];
  const summary = complianceQ.data?.summary || { total: 0, passed: 0, assigned: 0, inProgress: 0, failed: 0, compliancePercent: 0 };
  const assignments = complianceQ.data?.assignments || [];

  return (
    <div className="page-container" style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
      <header className="page-header">
        <h1 className="page-title">Organisation Exam Compliance</h1>
        <p className="page-subtitle">
          Platform-configured exam policies and branch/organisation completion status.
        </p>
      </header>

      <StatLedger
        items={[
          { label: 'Total Assigned', value: summary.total },
          { label: 'Passed', value: summary.passed, tone: 'success' },
          { label: 'Pending / In Progress', value: (summary.assigned || 0) + (summary.inProgress || 0), tone: 'warning' },
          { label: 'Compliance Rate', value: `${summary.compliancePercent || 0}%`, tone: summary.compliancePercent >= 80 ? 'success' : 'default' },
        ]}
      />

      <Card title="Configured Exam Policies (Managed by Platform Super Admin)" noPadding>
        {policies.length === 0 ? (
          <EmptyState title="No exam policies enabled" description="Platform Super Admin has not enabled any exam policies for your organisation yet." />
        ) : (
          <div className="org-table-scroll">
            <table className="table">
              <thead><tr><th>Exam Template</th><th>Enforcement</th><th>Pass %</th><th>Max Attempts</th><th>Validity</th><th>Status</th></tr></thead>
              <tbody>
                {policies.map(p => (
                  <tr key={p.id}>
                    <td><strong>{p.ExamTemplate?.name}</strong> <span className="mono" style={{ opacity: 0.7 }}>({p.ExamTemplate?.code})</span></td>
                    <td><Badge variant={p.enforcementMode === 'ENFORCED' ? 'danger' : p.enforcementMode === 'WARNING' ? 'warning' : 'default'}>{p.enforcementMode}</Badge></td>
                    <td className="mono">{p.passPercentOverride ?? p.ExamTemplate?.passPercent}%</td>
                    <td className="mono">{p.maxAttempts}</td>
                    <td className="mono">{p.validityDays} days</td>
                    <td><Badge variant={p.enabled ? 'success' : 'default'}>{p.enabled ? 'ENABLED' : 'DISABLED'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Employee Exam Status" noPadding>
        {complianceQ.isLoading ? (
          <p style={{ padding: '16px' }}>Loading compliance records…</p>
        ) : assignments.length === 0 ? (
          <EmptyState title="No employee exam assignments" description="Assigned employees will appear here." />
        ) : (
          <div className="org-table-scroll">
            <table className="table">
              <thead><tr><th>Employee</th><th>Branch</th><th>Exam</th><th>Attempts</th><th>Best Score</th><th>Certificate</th><th>Status</th></tr></thead>
              <tbody>
                {assignments.map(a => (
                  <tr key={a.id}>
                    <td><div><strong>{a.Employee?.name}</strong></div><div className="mono" style={{ fontSize: '0.8rem', opacity: 0.75 }}>{a.Employee?.empCode}</div></td>
                    <td>{a.Employee?.branchName || '—'}</td>
                    <td>{a.ExamTemplate?.name || '—'}</td>
                    <td className="mono">{a.attemptsUsed} / {a.ExamOrgPolicy?.maxAttempts ?? '—'}</td>
                    <td className="mono">{a.bestScorePercent != null ? `${a.bestScorePercent}%` : '—'}</td>
                    <td className="mono">{a.certificateNumber || '—'}</td>
                    <td><Badge variant={STATUS_BADGE[a.status] || 'default'}>{a.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { orgExamsApi } from '../../api/exams';
import { Badge, Button, Card, EmptyState, useToast } from '../../components/ui';
import '../exams/ExamsRedesign.css';

const STATUS_BADGE = {
  PASSED: 'success',
  IN_PROGRESS: 'info',
  ASSIGNED: 'warning',
  FAILED: 'danger',
  EXPIRED: 'default',
};

const ENFORCEMENT_META = {
  ENFORCED: { variant: 'danger', label: 'Mandatory (Enforced)' },
  WARNING: { variant: 'warning', label: 'Advisory (Warning)' },
  PILOT: { variant: 'default', label: 'Pilot Mode' },
};

export function OrgExamCompliancePage() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [templateFilter, setTemplateFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [downloadingId, setDownloadingId] = useState(null);

  const policiesQ = useQuery({ queryKey: ['org', 'exams', 'policies'], queryFn: () => orgExamsApi.policies() });
  const complianceQ = useQuery({ queryKey: ['org', 'exams', 'compliance'], queryFn: () => orgExamsApi.compliance() });

  const policies = policiesQ.data?.rows || policiesQ.data || [];
  const summary = complianceQ.data?.summary || { total: 0, passed: 0, assigned: 0, inProgress: 0, failed: 0, expired: 0, compliancePercent: 0 };
  const assignments = complianceQ.data?.assignments || [];

  const branches = useMemo(() => {
    const set = new Set(assignments.map(a => a.Employee?.branchName).filter(Boolean));
    return Array.from(set).sort();
  }, [assignments]);

  const templates = useMemo(() => {
    const map = new Map();
    for (const a of assignments) {
      if (a.ExamTemplate?.id && a.ExamTemplate?.name) {
        map.set(String(a.ExamTemplate.id), a.ExamTemplate.name);
      }
    }
    return Array.from(map.entries());
  }, [assignments]);

  const filteredAssignments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assignments.filter(a => {
      if (branchFilter !== 'ALL' && (a.Employee?.branchName || '') !== branchFilter) return false;
      if (templateFilter !== 'ALL' && String(a.ExamTemplate?.id || '') !== templateFilter) return false;
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (q) {
        const hay = `${a.Employee?.name || ''} ${a.Employee?.empCode || ''} ${a.ExamTemplate?.name || ''} ${a.certificateNumber || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assignments, branchFilter, templateFilter, statusFilter, search]);

  const handleDownloadCert = async row => {
    setDownloadingId(row.id);
    try {
      await orgExamsApi.downloadCertificatePdf(row.id, row.certificateNumber || row.id);
    } catch (e) {
      toast.error(e.message || 'Could not download certificate PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const pendingCount = (summary.assigned || 0) + (summary.inProgress || 0);

  return (
    <div className="page-container exam-page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Organisation Exam Compliance</h1>
          <p className="page-subtitle">
            Monitor branch &amp; employee assessment completion, active bilingual policies, and certificates.
          </p>
        </div>
      </header>

      <div className="exam-banner">
        <p>
          <strong>Central Governance:</strong> Exam courses, bilingual (English / Malayalam) questions, and pass policies are configured by the Platform Super Admin.
          Employees take their assigned exams under <strong>My Exams</strong> and can download certificates immediately after attending.
        </p>
      </div>

      <div className="exam-kpi-grid">
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Total Assigned</span>
          <span className="exam-kpi-value">{summary.total}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Passed</span>
          <span className="exam-kpi-value" style={{ color: '#15803d' }}>{summary.passed}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Pending / In Progress</span>
          <span className="exam-kpi-value" style={{ color: '#b45309' }}>{pendingCount}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Failed / Expired</span>
          <span className="exam-kpi-value" style={{ color: '#b91c1c' }}>{(summary.failed || 0) + (summary.expired || 0)}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Compliance Rate</span>
          <span className="exam-kpi-value">{summary.compliancePercent || 0}%</span>
          <div className="exam-progress-track" aria-hidden="true">
            <div className="exam-progress-fill" style={{ width: `${Math.min(100, summary.compliancePercent || 0)}%` }} />
          </div>
        </div>
      </div>

      <section style={{ display: 'grid', gap: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Active Organisation Exam Policies</h2>
        {policies.length === 0 ? (
          <Card>
            <EmptyState title="No exam policies enabled" description="Platform Super Admin has not enabled any exam policies for your organisation yet." />
          </Card>
        ) : (
          <div className="exam-policy-grid">
            {policies.map(p => {
              const mode = ENFORCEMENT_META[p.enforcementMode] || { variant: 'default', label: p.enforcementMode };
              const langs = Array.isArray(p.allowedLanguages) ? p.allowedLanguages.map(l => l.toUpperCase()).join(' / ') : 'EN / ML';
              return (
                <div key={p.id} className="exam-policy-card">
                  <div className="exam-policy-head">
                    <div style={{ minWidth: 0 }}>
                      <h3 className="exam-policy-title ml-text">{p.ExamTemplate?.name || `Template #${p.templateId}`}</h3>
                      <div className="mono" style={{ fontSize: '0.78rem', opacity: 0.7 }}>{p.ExamTemplate?.code}</div>
                    </div>
                    <Badge variant={p.enabled ? 'success' : 'default'}>{p.enabled ? 'ENABLED' : 'DISABLED'}</Badge>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    <Badge variant={mode.variant}>{mode.label}</Badge>
                    <Badge variant="info">{langs}{p.showBothLanguages ? ' + Bilingual' : ''}</Badge>
                  </div>
                  <div className="exam-policy-meta">
                    <div><span style={{ opacity: 0.7 }}>Pass Mark:</span> <strong className="mono">{p.passPercentOverride ?? p.ExamTemplate?.passPercent}%</strong></div>
                    <div><span style={{ opacity: 0.7 }}>Max Attempts:</span> <strong className="mono">{p.maxAttempts}</strong></div>
                    <div><span style={{ opacity: 0.7 }}>Validity:</span> <strong className="mono">{p.validityDays} days</strong></div>
                    <div><span style={{ opacity: 0.7 }}>Questions:</span> <strong className="mono">{p.ExamTemplate?.questionCount ?? '—'}</strong></div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Card title={`Employee Exam Compliance (${filteredAssignments.length} of ${assignments.length})`} noPadding>
        <div className="exam-filter-bar">
          <input
            type="search"
            className="input"
            aria-label="Search employee or exam"
            placeholder="Search employee name, code, or certificate…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select className="input" aria-label="Filter by branch" value={branchFilter} onChange={e => setBranchFilter(e.target.value)}>
            <option value="ALL">All Branches</option>
            {branches.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <select className="input" aria-label="Filter by exam" value={templateFilter} onChange={e => setTemplateFilter(e.target.value)}>
            <option value="ALL">All Exams</option>
            {templates.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select className="input" aria-label="Filter by status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="PASSED">Passed</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="ASSIGNED">Assigned (Pending)</option>
            <option value="FAILED">Failed</option>
            <option value="EXPIRED">Expired</option>
          </select>
        </div>

        {complianceQ.isLoading ? (
          <p style={{ padding: '18px' }}>Loading compliance records…</p>
        ) : filteredAssignments.length === 0 ? (
          <EmptyState
            title="No matching exam records"
            description={assignments.length === 0 ? 'Assigned employees will appear here.' : 'Try clearing or adjusting your search filters.'}
          />
        ) : (
          <div className="org-table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Branch</th>
                  <th>Exam</th>
                  <th>Attempts</th>
                  <th>Best Score</th>
                  <th>Status</th>
                  <th>Certificate</th>
                </tr>
              </thead>
              <tbody>
                {filteredAssignments.map(a => {
                  const canDownload = a.status === 'PASSED' || Number(a.attemptsUsed) > 0;
                  return (
                    <tr key={a.id}>
                      <td>
                        <div className="ml-text"><strong>{a.Employee?.name}</strong></div>
                        <div className="mono" style={{ fontSize: '0.78rem', opacity: 0.72 }}>{a.Employee?.empCode}</div>
                      </td>
                      <td className="ml-text">{a.Employee?.branchName || '—'}</td>
                      <td className="ml-text">{a.ExamTemplate?.name || '—'}</td>
                      <td className="mono">{a.attemptsUsed} / {a.ExamOrgPolicy?.maxAttempts ?? '—'}</td>
                      <td className="mono">
                        {a.bestScorePercent != null ? <strong>{a.bestScorePercent}%</strong> : '—'}
                      </td>
                      <td><Badge variant={STATUS_BADGE[a.status] || 'default'}>{a.status}</Badge></td>
                      <td>
                        {canDownload ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                            <span className="mono" style={{ fontSize: '0.78rem' }}>{a.certificateNumber || `CERT-ATT-${a.id}`}</span>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={downloadingId === a.id}
                              onClick={() => handleDownloadCert(a)}
                            >
                              PDF
                            </Button>
                          </div>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
export default OrgExamCompliancePage;

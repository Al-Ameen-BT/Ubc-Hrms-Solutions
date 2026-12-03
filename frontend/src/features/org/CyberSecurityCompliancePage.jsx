import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { employeeAdminApi } from '../../api/employee';
import { fmt } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/ui/Toast';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { Table } from '../../components/ui/Table';
import { StatLedger } from '../../components/ui/StatLedger';

export function CyberSecurityCompliancePage() {
  const { canPermission } = useAuth();
  const client = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [settingsForm, setSettingsForm] = useState({ passPercent: 80, validityDays: 365, mandatory: true });
  const [error, setError] = useState('');

  const canManage = canPermission('hr.manage', ['ORG_ADMIN', 'HR_ADMIN']);

  const { data, isLoading, error: queryError } = useQuery({
    queryKey: ['org', 'cyber-security-compliance'],
    queryFn: employeeAdminApi.cyberSecurityCompliance,
  });

  useEffect(() => {
    if (data?.settings) {
      setSettingsForm({
        passPercent: data.settings.passPercent ?? 80,
        validityDays: data.settings.validityDays ?? 365,
        mandatory: Boolean(data.settings.mandatory),
      });
    }
  }, [data?.settings]);

  const saveSettings = useMutation({
    mutationFn: () => employeeAdminApi.updateCyberSecuritySettings({
      passPercent: Number(settingsForm.passPercent),
      validityDays: Number(settingsForm.validityDays),
      mandatory: Boolean(settingsForm.mandatory),
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['org', 'cyber-security-compliance'] });
      client.invalidateQueries({ queryKey: ['me', 'cyber-security'] });
      setError('');
      toast.add('Cyber security policy settings saved.', 'success');
    },
    onError: (err) => setError(err.message || 'Could not update settings.'),
  });

  const rows = useMemo(() => {
    const all = data?.rows || [];
    const q = search.trim().toLowerCase();
    return all.filter((r) => {
      if (filter === 'PENDING' && r.isCurrent) return false;
      if (filter === 'PASSED' && !r.isCurrent) return false;
      if (!q) return true;
      return `${r.empCode} ${r.name} ${r.department} ${r.branchName}`.toLowerCase().includes(q);
    });
  }, [data?.rows, search, filter]);

  const columns = [
    { field: 'empCode', label: 'Emp Code', mono: true },
    { field: 'name', label: 'Employee' },
    { field: 'department', label: 'Department' },
    { field: 'branchName', label: 'Branch' },
    {
      field: 'completedModulesCount',
      label: 'Class',
      mono: true,
      render: (r) => `${r.completedModulesCount}/${r.totalModulesCount}`,
    },
    {
      field: 'lastScorePercent',
      label: 'Last Score',
      mono: true,
      render: (r) => (r.lastScorePercent != null ? `${r.lastScorePercent}%` : '—'),
    },
    { field: 'attemptsCount', label: 'Attempts', mono: true },
    {
      field: 'status',
      label: 'Status',
      render: (r) => (
        <Badge variant={r.status === 'PASSED' ? 'success' : r.status === 'EXPIRED' ? 'danger' : 'warning'}>
          {r.status}
        </Badge>
      ),
    },
    { field: 'certificateNumber', label: 'Certificate', mono: true, render: (r) => r.certificateNumber || '—' },
    { field: 'expiresAt', label: 'Valid Until', mono: true, render: (r) => (r.expiresAt ? fmt.date(r.expiresAt) : '—') },
  ];

  const summary = data?.summary || {};

  return (
    <div className="page">
      <header className="page-header">
        <h1>Cyber Security Training &amp; Exam</h1>
        <p>Mandatory annual cyber security class and examination compliance across all organisation employees</p>
      </header>

      {(error || queryError) && <div className="auth-error" role="alert">{error || queryError?.message}</div>}

      <div className="stat-grid">
        <StatLedger label="Active Employees" value={summary.totalEmployees ?? 0} />
        <StatLedger label="Certified (Current)" value={summary.passedCurrent ?? 0} />
        <StatLedger label="Pending / Expired" value={summary.pendingOrExpired ?? 0} />
        <StatLedger label="Compliance Rate" value={`${summary.compliancePercent ?? 0}%`} />
      </div>

      {canManage && (
        <Card title="Exam & Mandatory Policy Settings">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              saveSettings.mutate();
            }}
          >
            <Input
              id="cyb-pass-percent"
              label="Minimum Pass Score (%)"
              type="number"
              min="50"
              max="100"
              value={settingsForm.passPercent}
              onChange={(e) => setSettingsForm((s) => ({ ...s, passPercent: e.target.value }))}
              mono
              required
            />
            <Input
              id="cyb-validity-days"
              label="Certification Validity (Days)"
              type="number"
              min="30"
              max="1095"
              value={settingsForm.validityDays}
              onChange={(e) => setSettingsForm((s) => ({ ...s, validityDays: e.target.value }))}
              mono
              required
            />
            <div className="field" style={{ display: 'flex', alignItems: 'center' }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.mandatory)}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, mandatory: e.target.checked }))}
                />
                <span>Mandatory for all employees</span>
              </label>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <Button type="submit" loading={saveSettings.isPending}>Save Policy</Button>
            </div>
          </form>
        </Card>
      )}

      <Card title="Employee Compliance Register" noPadding>
        <div className="table-toolbar">
          <input
            type="search"
            placeholder="Search employees…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input table-search"
          />
          <div className="row-actions">
            <Button size="sm" variant={filter === 'ALL' ? 'primary' : 'secondary'} onClick={() => setFilter('ALL')}>All</Button>
            <Button size="sm" variant={filter === 'PENDING' ? 'primary' : 'secondary'} onClick={() => setFilter('PENDING')}>Pending / Expired</Button>
            <Button size="sm" variant={filter === 'PASSED' ? 'primary' : 'secondary'} onClick={() => setFilter('PASSED')}>Certified</Button>
          </div>
        </div>
        <Table
          columns={columns}
          data={rows}
          keyField="employeeId"
          loading={isLoading}
          emptyMessage="No employee compliance records found."
        />
      </Card>
    </div>
  );
}

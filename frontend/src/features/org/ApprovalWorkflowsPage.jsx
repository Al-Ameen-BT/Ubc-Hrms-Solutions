import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { organizationAccessApi } from '../../api/organizationAccess';
import { useAuth } from '../../auth/AuthContext';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useToast } from '../../components/ui/Toast';

const LEAVE_MODE_META = {
  STRICT_SINGLE_HOLDER: {
    label: 'Strict Single Holder (Recommended)',
    desc: 'Requires exactly one active, in-scope responsibility holder at the target level. Fails closed (409) if vacant or ambiguous.',
  },
  FIRST_ELIGIBLE_HOLDER: {
    label: 'First Eligible Holder',
    desc: 'Allows multiple holders in scope and deterministically routes to the earliest active holder with leave.approve permission.',
  },
  ESCALATE_ON_VACANCY: {
    label: 'Escalate on Vacancy',
    desc: 'Automatically escalates along Branch Manager -> Senior Manager -> General Manager when the primary level has no active holder.',
  },
};

const LEVEL_LABELS = { BRANCH_MANAGER: 'Branch Manager', SENIOR_MANAGER: 'Senior Manager', GENERAL_MANAGER: 'General Manager' };
const LEVELS = Object.keys(LEVEL_LABELS);
const CHAIN_ROWS = [
  ['DEFAULT', null, 'All other branches (default)'],
  ['HEAD_OFFICE', 'HEAD_OFFICE', 'Head Office units'],
  ['BRANCH', 'BRANCH', 'Branch units'],
];

function chainDraft(chains) {
  return Object.fromEntries(CHAIN_ROWS.map(([key, unitType]) => {
    const chain = (chains || []).find(c => (c.unitType ?? null) === unitType);
    return [key, { step1: chain?.levels[0] || '', step2: chain?.levels[1] || '' }];
  }));
}

function LeaveChainsCard({ chains, canEdit, saving, onSave }) {
  const [draft, setDraft] = useState(() => chainDraft(chains));
  const saved = JSON.stringify(chains || []);
  useEffect(() => setDraft(chainDraft(JSON.parse(saved))), [saved]);
  const set = (key, patch) => setDraft(prev => {
    const row = { ...prev[key], ...patch };
    if (!row.step1 || LEVELS.indexOf(row.step2) <= LEVELS.indexOf(row.step1)) row.step2 = '';
    return { ...prev, [key]: row };
  });
  const save = () => onSave(CHAIN_ROWS
    .filter(([key]) => draft[key].step1)
    .map(([key, unitType]) => ({ unitType, levels: [draft[key].step1, draft[key].step2].filter(Boolean) })));

  return (
    <Card title="Leave Approval Chains">
      <p style={{ marginBottom: '0.75rem' }}>
        Choose who approves leave, by the type of unit the employee works in. Step 2 is optional and must be a higher level.
        A step is moved above the applicant's own level, so a Branch Manager's leave never goes to themselves.
        Requests keep the chain they were submitted with, even if you change it later.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th className="table-th">Applies to</th>
              <th className="table-th">Step 1 approver</th>
              <th className="table-th">Step 2 approver (optional)</th>
            </tr>
          </thead>
          <tbody>
            {CHAIN_ROWS.map(([key, , label]) => (
              <tr key={key} className="table-row">
                <td className="table-td">{label}</td>
                <td className="table-td">
                  <select className="input" aria-label={`${label} step 1`} disabled={!canEdit} value={draft[key].step1} onChange={e => set(key, { step1: e.target.value })}>
                    <option value="">{key === 'DEFAULT' ? 'Branch Manager (system default)' : 'Use the default chain'}</option>
                    {LEVELS.map(level => <option key={level} value={level}>{LEVEL_LABELS[level]}</option>)}
                  </select>
                </td>
                <td className="table-td">
                  <select className="input" aria-label={`${label} step 2`} disabled={!canEdit || !draft[key].step1} value={draft[key].step2} onChange={e => set(key, { step2: e.target.value })}>
                    <option value="">No second step</option>
                    {LEVELS.filter(level => LEVELS.indexOf(level) > LEVELS.indexOf(draft[key].step1)).map(level => <option key={level} value={level}>{LEVEL_LABELS[level]}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="row-actions" style={{ marginTop: '0.75rem' }}>
          <Button loading={saving} onClick={save}>Save Approval Chains</Button>
        </div>
      )}
    </Card>
  );
}

function LeaveChainPreview() {
  const [employeeCode, setEmployeeCode] = useState('');
  const preview = useMutation({ mutationFn: body => organizationAccessApi.previewLeaveChain(body) });
  const result = preview.data;
  return (
    <Card title="Check an Employee's Approval Chain">
      <form
        onSubmit={e => { e.preventDefault(); if (employeeCode.trim()) preview.mutate({ employeeCode: employeeCode.trim() }); }}
        style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '0.75rem' }}
      >
        <Input id="leave-preview-code" label="Employee code" value={employeeCode} onChange={e => setEmployeeCode(e.target.value)} />
        <Button type="submit" variant="secondary" loading={preview.isPending}>Show approvers</Button>
      </form>
      {preview.error && <div className="auth-error" role="alert">{preview.error.message}</div>}
      {result && !result.resolvable && (
        <div className="auth-error" role="alert">This employee's leave cannot be routed today: {result.message}</div>
      )}
      {result?.resolvable && (
        <ol style={{ margin: 0, paddingLeft: '1.25rem' }}>
          {result.steps.map(step => (
            <li key={step.stepOrder}>{LEVEL_LABELS[step.level] || step.level}: <strong>{step.approverName || `User #${step.approverUserId}`}</strong></li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const TABS = [
  ['leave-routing', 'Strict Single-Holder Leave Routing'],
  ['transfer-coupling', 'Transfer Permission Coupling'],
];

export function ApprovalWorkflowsPage() {
  const { canPermission } = useAuth();
  const canEdit = canPermission('roles.manage', ['ORG_ADMIN']);
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('leave-routing');
  const [error, setError] = useState('');

  const workflowsQuery = useQuery({
    queryKey: ['approval-workflows'],
    queryFn: organizationAccessApi.approvalWorkflows,
  });

  const auditQuery = useQuery({
    queryKey: ['approval-workflows', 'leave-routing-audit'],
    queryFn: organizationAccessApi.leaveRoutingAudit,
  });

  const workflows = workflowsQuery.data?.workflows || [];
  const transferMatrix = workflowsQuery.data?.transferMatrix || [];

  const saveMutation = useMutation({
    mutationFn: ({ processType, body }) => organizationAccessApi.saveApprovalWorkflow(processType, body),
    onSuccess: () => {
      setError('');
      queryClient.invalidateQueries({ queryKey: ['approval-workflows'] });
      toast.add('Approval workflow configuration saved.', 'success');
    },
    onError: err => setError(err.message),
  });

  const leaveWorkflow = workflows.find(w => w.processType === 'LEAVE');
  const transferWorkflow = workflows.find(w => w.processType === 'TRANSFER');
  const leaveAudit = auditQuery.data;

  const statusTone = status => {
    if (status === 'READY' || status === 'ESCALATED' || status === 'MULTI_HOLDER_FIRST') return 'success';
    if (status === 'VACANT' || status === 'NO_APPROVE_PERMISSION') return 'warning';
    return 'danger';
  };

  return (
    <div className="page">
      <header className="page-header">
        <h1>Approval Workflows & Governance</h1>
        <p>Audit strict single-holder leave routing and enforce transfer permission separation.</p>
      </header>

      {(error || workflowsQuery.error?.message) && (
        <div className="auth-error" role="alert">{error || workflowsQuery.error?.message}</div>
      )}

      <div className="tabs" role="tablist" style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {TABS.map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={tab === key ? 'primary' : 'secondary'}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === 'leave-routing' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Card title="Leave Routing Policy">
            <p style={{ marginBottom: '0.75rem' }}>
              Leave requests follow the 3-tier responsibility ladder (<strong>Branch Manager → Senior Manager → General Manager</strong>). Choose how the engine handles vacant or multi-holder branches:
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
              {Object.entries(LEAVE_MODE_META).map(([modeKey, meta]) => {
                const current = (leaveWorkflow?.leaveRoutingMode || 'STRICT_SINGLE_HOLDER') === modeKey;
                return (
                  <div
                    key={modeKey}
                    style={{
                      border: current ? '2px solid var(--primary, #2563eb)' : '1px solid var(--border-color, #e2e8f0)',
                      borderRadius: '8px',
                      padding: '0.85rem',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                        <strong>{meta.label}</strong>
                        {current && <Badge variant="success">Active</Badge>}
                      </div>
                      <p style={{ fontSize: '0.85rem', margin: 0 }}>{meta.desc}</p>
                    </div>
                    {canEdit && !current && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={saveMutation.isPending}
                        onClick={() => saveMutation.mutate({
                          processType: 'LEAVE',
                          body: {
                            name: leaveWorkflow?.name || 'Leave Approval Routing',
                            isActive: true,
                            leaveRoutingMode: modeKey,
                          },
                        })}
                      >
                        Activate Mode
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <LeaveChainsCard
            chains={leaveWorkflow?.chains}
            canEdit={canEdit}
            saving={saveMutation.isPending}
            onSave={chains => saveMutation.mutate({ processType: 'LEAVE', body: { chains } })}
          />

          <LeaveChainPreview />

          <Card
            title="Branch-by-Branch Leave Routing Audit"
            actions={
              <Button size="sm" variant="secondary" onClick={() => navigate('/organisation-structure')}>
                Manage Responsibilities
              </Button>
            }
          >
            {leaveAudit && (
              <>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                  <Badge variant="default">Total Branches: {leaveAudit.summary.totalBranches}</Badge>
                  <Badge variant="success">Ready: {leaveAudit.summary.ready}</Badge>
                  <Badge variant="warning">Vacant: {leaveAudit.summary.vacant}</Badge>
                  <Badge variant="danger">Ambiguous (&gt;1): {leaveAudit.summary.ambiguous}</Badge>
                  <Badge variant="danger">Misconfigured: {leaveAudit.summary.misconfigured}</Badge>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th className="table-th">Branch</th>
                        <th className="table-th">Type</th>
                        <th className="table-th">Branch Managers</th>
                        <th className="table-th">Senior / GM</th>
                        <th className="table-th">Status</th>
                        <th className="table-th">Diagnostic</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaveAudit.branches.map(b => (
                        <tr key={b.branchId} className="table-row">
                          <td className="table-td">{b.branchName} <span className="mono">({b.branchCode})</span></td>
                          <td className="table-td">{b.unitType}</td>
                          <td className="table-td">
                            {b.branchManagers.length
                              ? b.branchManagers.map(m => `${m.name} (${m.empCode})`).join(', ')
                              : 'None'}
                          </td>
                          <td className="table-td">{b.seniorManagerCount} Senior · {b.generalManagerCount} GM</td>
                          <td className="table-td"><Badge variant={statusTone(b.status)}>{b.status}</Badge></td>
                          <td className="table-td">{b.issue || 'Single active approver verified'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {tab === 'transfer-coupling' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Card title="Transfer Permission Coupling (Propose vs Approve)">
            <p style={{ marginBottom: '0.75rem' }}>
              Split transfer initiation (<code>transfers.propose</code>) from transfer decision (<code>transfers.approve</code>). When <strong>Strict Separation</strong> is enabled, the legacy combined <code>transfers.manage</code> permission can no longer initiate or approve transfers on its own.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', padding: '0.75rem', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '8px' }}>
              <div>
                <strong>Strict Transfer Permission Separation</strong>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #64748b)' }}>
                  Current mode: {transferWorkflow?.transferStrictSeparation ? 'Strict (transfers.propose & transfers.approve required)' : 'Compatible (transfers.manage also accepted)'}
                </div>
              </div>
              {canEdit && (
                <Button
                  size="sm"
                  variant={transferWorkflow?.transferStrictSeparation ? 'secondary' : 'primary'}
                  loading={saveMutation.isPending}
                  onClick={() => saveMutation.mutate({
                    processType: 'TRANSFER',
                    body: {
                      name: transferWorkflow?.name || 'Transfer Duty Separation',
                      isActive: true,
                      transferStrictSeparation: !transferWorkflow?.transferStrictSeparation,
                    },
                  })}
                >
                  {transferWorkflow?.transferStrictSeparation ? 'Disable Strict Separation' : 'Enable Strict Separation'}
                </Button>
              )}
            </div>
          </Card>

          <Card
            title="Role Transfer Permission Matrix"
            actions={
              <Button size="sm" variant="secondary" onClick={() => navigate('/roles-permissions')}>
                Edit Role Permissions
              </Button>
            }
          >
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th className="table-th">Role</th>
                    <th className="table-th">Template</th>
                    <th className="table-th">transfers.view</th>
                    <th className="table-th">transfers.propose</th>
                    <th className="table-th">transfers.approve</th>
                    <th className="table-th">transfers.manage (Legacy)</th>
                  </tr>
                </thead>
                <tbody>
                  {transferMatrix.map(r => (
                    <tr key={r.roleId} className="table-row">
                      <td className="table-td">{r.name} <span className="mono">({r.code})</span></td>
                      <td className="table-td mono">{r.templateCode}</td>
                      <td className="table-td"><Badge variant={r.hasView ? 'success' : 'default'}>{r.hasView ? 'Yes' : 'No'}</Badge></td>
                      <td className="table-td"><Badge variant={r.hasPropose ? 'success' : 'default'}>{r.hasPropose ? 'Yes' : 'No'}</Badge></td>
                      <td className="table-td"><Badge variant={r.hasApprove ? 'success' : 'default'}>{r.hasApprove ? 'Yes' : 'No'}</Badge></td>
                      <td className="table-td"><Badge variant={r.hasLegacyManage ? 'warning' : 'default'}>{r.hasLegacyManage ? 'Yes' : 'No'}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

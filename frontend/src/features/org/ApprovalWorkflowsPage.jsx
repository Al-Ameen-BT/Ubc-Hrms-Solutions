import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { organizationAccessApi } from '../../api/organizationAccess';
import { useAuth } from '../../auth/AuthContext';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useToast } from '../../components/ui/Toast';

const PROCESS_LABELS = {
  LEAVE: 'Leave Applications',
  EXPENSE_CLAIM: 'Expense Claims',
  FINANCIAL_CHANGE: 'Financial Change Proposals',
  TRANSFER: 'Employee Transfers',
  PROMOTION: 'Employee Promotions',
  PAYROLL_RUN: 'Monthly Payroll Runs',
};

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

const TABS = [
  ['chains', 'Multi-Step Approval Chains'],
  ['leave-routing', 'Strict Single-Holder Leave Routing'],
  ['transfer-coupling', 'Transfer Permission Coupling'],
];

export function ApprovalWorkflowsPage() {
  const { canPermission } = useAuth();
  const canEdit = canPermission('roles.manage', ['ORG_ADMIN']);
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('chains');
  const [selectedProcess, setSelectedProcess] = useState('LEAVE');
  const [draft, setDraft] = useState(null);
  const [simBranchId, setSimBranchId] = useState('');
  const [simResult, setSimResult] = useState(null);
  const [error, setError] = useState('');

  const workflowsQuery = useQuery({
    queryKey: ['approval-workflows'],
    queryFn: organizationAccessApi.approvalWorkflows,
  });

  const auditQuery = useQuery({
    queryKey: ['approval-workflows', 'leave-routing-audit'],
    queryFn: organizationAccessApi.leaveRoutingAudit,
  });

  const branchesQuery = useQuery({
    queryKey: ['org-structure', 'branches'],
    queryFn: organizationAccessApi.branches,
  });

  const workflows = workflowsQuery.data?.workflows || [];
  const catalog = workflowsQuery.data?.catalog || { responsibilities: [], roleTemplates: [], approvalPermissions: [] };
  const transferMatrix = workflowsQuery.data?.transferMatrix || [];
  const activeWorkflow = useMemo(
    () => workflows.find(w => w.processType === selectedProcess) || null,
    [workflows, selectedProcess],
  );

  useEffect(() => {
    if (activeWorkflow) {
      setDraft({
        name: activeWorkflow.name || '',
        isActive: activeWorkflow.isActive !== false,
        leaveRoutingMode: activeWorkflow.leaveRoutingMode || 'STRICT_SINGLE_HOLDER',
        transferStrictSeparation: Boolean(activeWorkflow.transferStrictSeparation),
        minAmount: activeWorkflow.minAmount ?? '',
        maxAmount: activeWorkflow.maxAmount ?? '',
        steps: (activeWorkflow.steps || []).map(s => ({ ...s })),
      });
      setSimResult(null);
    }
  }, [activeWorkflow]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['approval-workflows'] });
    queryClient.invalidateQueries({ queryKey: ['approval-workflows', 'leave-routing-audit'] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ processType, body }) => organizationAccessApi.saveApprovalWorkflow(processType, body),
    onSuccess: () => {
      setError('');
      invalidate();
      toast.add('Approval workflow configuration saved.', 'success');
    },
    onError: err => setError(err.message),
  });

  const resetMutation = useMutation({
    mutationFn: processType => organizationAccessApi.resetApprovalWorkflow(processType),
    onSuccess: () => {
      setError('');
      invalidate();
      toast.add('Workflow reset to system default.', 'success');
    },
    onError: err => setError(err.message),
  });

  const simulateMutation = useMutation({
    mutationFn: body => organizationAccessApi.simulateApprovalWorkflow(body),
    onSuccess: data => {
      setError('');
      setSimResult(data);
    },
    onError: err => setError(err.message),
  });

  const updateStep = (index, patch) => {
    setDraft(prev => ({
      ...prev,
      steps: prev.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)),
    }));
  };

  const addStep = () => {
    setDraft(prev => ({
      ...prev,
      steps: [
        ...prev.steps,
        {
          stepOrder: prev.steps.length + 1,
          label: `Approval Step ${prev.steps.length + 1}`,
          approverType: 'PERMISSION',
          approverValue: catalog.approvalPermissions[0] || 'payroll.approve',
          scopeType: 'ORGANISATION',
          required: true,
        },
      ],
    }));
  };

  const removeStep = index => {
    setDraft(prev => ({
      ...prev,
      steps: prev.steps.filter((_, i) => i !== index).map((s, i) => ({ ...s, stepOrder: i + 1 })),
    }));
  };

  const moveStep = (index, dir) => {
    const target = index + dir;
    if (target < 0 || target >= draft.steps.length) return;
    setDraft(prev => {
      const next = [...prev.steps];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, steps: next.map((s, i) => ({ ...s, stepOrder: i + 1 })) };
    });
  };

  const saveCurrentDraft = e => {
    e.preventDefault();
    if (!draft) return;
    saveMutation.mutate({
      processType: selectedProcess,
      body: {
        ...draft,
        minAmount: draft.minAmount === '' ? null : Number(draft.minAmount),
        maxAmount: draft.maxAmount === '' ? null : Number(draft.maxAmount),
      },
    });
  };

  const leaveWorkflow = workflows.find(w => w.processType === 'LEAVE');
  const transferWorkflow = workflows.find(w => w.processType === 'TRANSFER');
  const leaveAudit = auditQuery.data;

  const valueOptionsFor = approverType => {
    if (approverType === 'RESPONSIBILITY') return (catalog.responsibilities || []).map(v => ({ value: v, label: v }));
    if (approverType === 'ROLE_TEMPLATE') return (catalog.roleTemplates || []).map(t => ({ value: t.code, label: `${t.name} (${t.code})` }));
    return (catalog.approvalPermissions || []).map(p => ({ value: p, label: p }));
  };

  const statusTone = status => {
    if (status === 'READY' || status === 'ESCALATED' || status === 'MULTI_HOLDER_FIRST') return 'success';
    if (status === 'VACANT' || status === 'NO_APPROVE_PERMISSION') return 'warning';
    return 'danger';
  };

  return (
    <div className="page">
      <header className="page-header">
        <h1>Approval Workflows & Governance</h1>
        <p>Customize multi-step approval chains, audit strict single-holder leave routing, and enforce transfer permission separation.</p>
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

      {tab === 'chains' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 280px) 1fr', gap: '1rem', alignItems: 'start' }}>
          <Card title="Internal Processes">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {workflows.map(wf => (
                <button
                  key={wf.processType}
                  type="button"
                  onClick={() => setSelectedProcess(wf.processType)}
                  className={`btn btn-sm ${selectedProcess === wf.processType ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ justifyContent: 'space-between', textAlign: 'left', width: '100%' }}
                >
                  <span>{PROCESS_LABELS[wf.processType] || wf.processType}</span>
                  <Badge variant={wf.isCustom ? 'info' : 'default'}>{wf.steps?.length || 1} step{(wf.steps?.length || 1) > 1 ? 's' : ''}</Badge>
                </button>
              ))}
            </div>
          </Card>

          {draft && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <Card
                title={`${PROCESS_LABELS[selectedProcess] || selectedProcess} Configuration`}
                actions={
                  activeWorkflow?.isCustom && canEdit ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={resetMutation.isPending}
                      onClick={() => resetMutation.mutate(selectedProcess)}
                    >
                      Reset to Default
                    </Button>
                  ) : null
                }
              >
                <form onSubmit={saveCurrentDraft} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                    <Input
                      id="wf-name"
                      label="Chain Name"
                      required
                      disabled={!canEdit}
                      value={draft.name}
                      onChange={e => setDraft({ ...draft, name: e.target.value })}
                    />
                    <Input
                      id="wf-min-amount"
                      label="Min Amount Threshold (optional)"
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={!canEdit}
                      value={draft.minAmount}
                      onChange={e => setDraft({ ...draft, minAmount: e.target.value })}
                    />
                    <Input
                      id="wf-max-amount"
                      label="Max Amount Threshold (optional)"
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={!canEdit}
                      value={draft.maxAmount}
                      onChange={e => setDraft({ ...draft, maxAmount: e.target.value })}
                    />
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={draft.isActive}
                      onChange={e => setDraft({ ...draft, isActive: e.target.checked })}
                    />
                    <span>Workflow active for this organisation</span>
                  </label>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <strong>Ordered Approval Steps ({draft.steps.length})</strong>
                      {canEdit && (
                        <Button type="button" size="sm" variant="secondary" onClick={addStep} disabled={draft.steps.length >= 8}>
                          + Add Step
                        </Button>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      {draft.steps.map((step, index) => (
                        <div key={index} style={{ border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '8px', padding: '0.75rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                            <Badge variant="default">Step {index + 1}</Badge>
                            {canEdit && (
                              <div className="row-actions">
                                <Button type="button" size="sm" variant="secondary" disabled={index === 0} onClick={() => moveStep(index, -1)}>↑</Button>
                                <Button type="button" size="sm" variant="secondary" disabled={index === draft.steps.length - 1} onClick={() => moveStep(index, 1)}>↓</Button>
                                <Button type="button" size="sm" variant="secondary" disabled={draft.steps.length <= 1} onClick={() => removeStep(index)}>Remove</Button>
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.6rem' }}>
                            <Input
                              id={`step-label-${index}`}
                              label="Step Label"
                              required
                              disabled={!canEdit}
                              value={step.label}
                              onChange={e => updateStep(index, { label: e.target.value })}
                            />
                            <div className="field">
                              <label className="field-label" htmlFor={`step-type-${index}`}>Approver Type</label>
                              <select
                                id={`step-type-${index}`}
                                className="input"
                                disabled={!canEdit}
                                value={step.approverType}
                                onChange={e => {
                                  const nextType = e.target.value;
                                  const opts = valueOptionsFor(nextType);
                                  updateStep(index, { approverType: nextType, approverValue: opts[0]?.value || '' });
                                }}
                              >
                                <option value="PERMISSION">Permission Code</option>
                                <option value="ROLE_TEMPLATE">Role Template</option>
                                <option value="RESPONSIBILITY">Organisation Responsibility</option>
                              </select>
                            </div>
                            <div className="field">
                              <label className="field-label" htmlFor={`step-value-${index}`}>Target Approver</label>
                              <select
                                id={`step-value-${index}`}
                                className="input"
                                disabled={!canEdit}
                                value={step.approverValue}
                                onChange={e => updateStep(index, { approverValue: e.target.value })}
                              >
                                {valueOptionsFor(step.approverType).map(opt => (
                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                              </select>
                            </div>
                            <div className="field">
                              <label className="field-label" htmlFor={`step-scope-${index}`}>Scope</label>
                              <select
                                id={`step-scope-${index}`}
                                className="input"
                                disabled={!canEdit}
                                value={step.scopeType}
                                onChange={e => updateStep(index, { scopeType: e.target.value })}
                              >
                                <option value="BRANCH">Branch</option>
                                <option value="DEPARTMENT">Department</option>
                                <option value="ORGANISATION">Organisation</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {canEdit && (
                    <div className="row-actions">
                      <Button type="submit" loading={saveMutation.isPending}>Save Approval Chain</Button>
                    </div>
                  )}
                </form>
              </Card>

              <Card title="Live Workflow Simulator">
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                  <div className="field" style={{ minWidth: '220px' }}>
                    <label className="field-label" htmlFor="sim-branch">Branch Scope (optional)</label>
                    <select id="sim-branch" className="input" value={simBranchId} onChange={e => setSimBranchId(e.target.value)}>
                      <option value="">All Branches / Organisation</option>
                      {(branchesQuery.data?.rows || branchesQuery.data || []).map(b => (
                        <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
                      ))}
                    </select>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    loading={simulateMutation.isPending}
                    onClick={() => simulateMutation.mutate({ processType: selectedProcess, branchId: simBranchId || null })}
                  >
                    Simulate Resolution
                  </Button>
                </div>

                {simResult && (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th className="table-th">Step</th>
                          <th className="table-th">Target</th>
                          <th className="table-th">Scope</th>
                          <th className="table-th">Status</th>
                          <th className="table-th">Resolved Holders / Roles</th>
                        </tr>
                      </thead>
                      <tbody>
                        {simResult.steps.map(s => (
                          <tr key={s.stepOrder} className="table-row">
                            <td className="table-td">{s.stepOrder}. {s.label}</td>
                            <td className="table-td mono">{s.approverType}: {s.approverValue}</td>
                            <td className="table-td">{s.scopeType}</td>
                            <td className="table-td">
                              <Badge variant={s.resolvable ? 'success' : 'danger'}>{s.resolvable ? 'Resolvable' : 'Unassigned'}</Badge>
                            </td>
                            <td className="table-td">{s.candidates.length ? s.candidates.join(', ') : 'No active holders or roles found'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      )}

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
                            name: leaveWorkflow?.name || 'Leave Approval Chain',
                            isActive: true,
                            leaveRoutingMode: modeKey,
                            steps: leaveWorkflow?.steps,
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
                      name: transferWorkflow?.name || 'Employee Transfer Chain',
                      isActive: true,
                      transferStrictSeparation: !transferWorkflow?.transferStrictSeparation,
                      steps: transferWorkflow?.steps,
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

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { masterDataApi, usersApi } from '../../api/client';
import { canDecide, organizationAccessApi } from '../../api/organizationAccess';
import { Badge, Button, Card, EmptyState, Input, Modal, StatLedger, useToast } from '../../components/ui';

const todayInBank = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const inr = value => (value == null || value === '' ? '—' : `₹${Number(value).toLocaleString('en-IN')}`);

const STATUS_BADGE = {
  PENDING: 'warning',
  APPROVED: 'info',
  ACTIVATED: 'success',
  REJECTED: 'danger',
};

export function PromotionsPage() {
  const { user, canPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canView = canPermission('promotions.view', ['ORG_ADMIN', 'HR_ADMIN', 'APPROVING_AUTHORITY']);
  const canPropose = canPermission('promotions.propose', ['ORG_ADMIN', 'HR_ADMIN']);
  const canApprove = canPermission('promotions.approve', ['ORG_ADMIN', 'APPROVING_AUTHORITY']);
  const canManageRoles = canPermission('roles.manage', ['ORG_ADMIN']);

  const [tab, setTab] = useState(canPropose ? 'propose' : 'register');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedPositionId, setSelectedPositionId] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(todayInBank());
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [overridePayScaleId, setOverridePayScaleId] = useState('');
  const [reason, setReason] = useState('');
  const [boardResolutionRef, setBoardResolutionRef] = useState('');
  const [newRoleId, setNewRoleId] = useState('');
  const [newRoleScope, setNewRoleScope] = useState('ORGANISATION');

  const [detailRow, setDetailRow] = useState(null);
  const [decisionRow, setDecisionRow] = useState(null);
  const [decisionType, setDecisionType] = useState('approve');
  const [decisionResolutionRef, setDecisionResolutionRef] = useState('');
  const [decisionNotes, setDecisionNotes] = useState('');

  const promotionsQuery = useQuery({
    queryKey: ['org', 'promotions', statusFilter],
    queryFn: () => organizationAccessApi.promotions(statusFilter === 'ALL' ? undefined : statusFilter),
    enabled: canView,
  });

  const positionsQuery = useQuery({
    queryKey: ['org', 'positions-for-promotion'],
    queryFn: () => organizationAccessApi.positions(),
    enabled: canView && canPropose,
  });

  const payScalesQuery = useQuery({
    queryKey: ['org', 'pay-scales-for-promotion'],
    queryFn: () => masterDataApi.payScales(),
    enabled: canView && canPropose,
  });

  const rolesQuery = useQuery({
    queryKey: ['org', 'roles-for-promotion'],
    queryFn: () => organizationAccessApi.roles(),
    enabled: canView && canPropose && canManageRoles,
  });

  const orgUsersQuery = useQuery({
    queryKey: ['org', 'users-for-promotion', user?.organizationId],
    queryFn: () => usersApi.list(user.organizationId),
    enabled: canView && canPropose && canManageRoles && !!user?.organizationId,
  });

  const eligibleQuery = useQuery({
    queryKey: ['org', 'promotions-eligible', selectedPositionId, effectiveDate],
    queryFn: () => organizationAccessApi.eligibleForPromotion(selectedPositionId, effectiveDate),
    enabled: canView && canPropose && !!selectedPositionId,
  });

  const previewQuery = useQuery({
    queryKey: ['org', 'promotions-preview', selectedCandidate?.employeeId, selectedPositionId, overridePayScaleId, effectiveDate],
    queryFn: () => organizationAccessApi.previewPromotion({
      employeeId: selectedCandidate.employeeId,
      targetPositionId: Number(selectedPositionId),
      ...(overridePayScaleId ? { newPayScaleId: Number(overridePayScaleId) } : {}),
      effectiveDate,
    }),
    enabled: canView && canPropose && !!selectedCandidate && !!selectedPositionId,
  });

  const promotions = promotionsQuery.data?.rows || promotionsQuery.data || [];
  const positions = useMemo(
    () => (positionsQuery.data?.rows || []).filter(p => p.status === 'ACTIVE' && p.postCadreId != null),
    [positionsQuery.data],
  );
  const payScales = useMemo(
    () => (payScalesQuery.data?.rows || []).filter(s => s.status === 'ACTIVE'),
    [payScalesQuery.data],
  );
  const roles = useMemo(
    () => (rolesQuery.data?.rows || []).filter(r => r.status === 'ACTIVE'),
    [rolesQuery.data],
  );
  const orgUsers = orgUsersQuery.data?.rows || [];

  const selectedCandidateUser = useMemo(() => {
    if (!selectedCandidate) return null;
    return orgUsers.find(u => String(u.employeeId) === String(selectedCandidate.employeeId) && u.status === 'ACTIVE') || null;
  }, [selectedCandidate, orgUsers]);

  const counts = useMemo(() => ({
    pending: promotions.filter(p => p.status === 'PENDING').length,
    approved: promotions.filter(p => p.status === 'APPROVED').length,
    activated: promotions.filter(p => p.status === 'ACTIVATED').length,
    total: promotions.length,
  }), [promotions]);

  const proposeMutation = useMutation({
    mutationFn: payload => organizationAccessApi.proposePromotion(payload),
    onSuccess: () => {
      toast.success('Promotion proposal submitted for Board decision.');
      queryClient.invalidateQueries({ queryKey: ['org', 'promotions'] });
      queryClient.invalidateQueries({ queryKey: ['org', 'promotions-eligible'] });
      setSelectedCandidate(null);
      setReason('');
      setBoardResolutionRef('');
      setOverridePayScaleId('');
      setNewRoleId('');
      setTab('register');
    },
    onError: err => toast.error(err.message || 'Could not submit promotion proposal.'),
  });

  const decisionMutation = useMutation({
    mutationFn: ({ id, action, body }) => (
      action === 'approve'
        ? organizationAccessApi.approvePromotion(id, body)
        : organizationAccessApi.rejectPromotion(id, body)
    ),
    onSuccess: (_, vars) => {
      toast.success(vars.action === 'approve' ? 'Board approval recorded.' : 'Promotion proposal rejected.');
      queryClient.invalidateQueries({ queryKey: ['org', 'promotions'] });
      queryClient.invalidateQueries({ queryKey: ['org', 'promotions-eligible'] });
      setDecisionRow(null);
      setDecisionResolutionRef('');
      setDecisionNotes('');
    },
    onError: err => toast.error(err.message || 'Could not record board decision.'),
  });

  const handleSubmitProposal = event => {
    event.preventDefault();
    if (!selectedCandidate || !selectedPositionId) return;
    const roleChanges = { closeAssignmentIds: [], retainAssignmentIds: [], start: [] };
    if (canManageRoles && selectedCandidateUser && newRoleId) {
      roleChanges.start.push({ roleId: Number(newRoleId), scopeType: newRoleScope, branchIds: [], departmentIds: [] });
    }
    proposeMutation.mutate({
      employeeId: selectedCandidate.employeeId,
      targetPositionId: Number(selectedPositionId),
      ...(overridePayScaleId ? { newPayScaleId: Number(overridePayScaleId) } : {}),
      effectiveDate,
      reason: reason.trim(),
      ...(boardResolutionRef.trim() ? { boardResolutionRef: boardResolutionRef.trim() } : {}),
      roleChanges,
    });
  };

  const handleSubmitDecision = event => {
    event.preventDefault();
    if (!decisionRow) return;
    decisionMutation.mutate({
      id: decisionRow.id,
      action: decisionType,
      body: {
        reason: decisionNotes.trim() || undefined,
        boardResolutionRef: decisionResolutionRef.trim() || undefined,
      },
    });
  };

  if (!canView) {
    return (
      <div className="page-container">
        <Card title="Employee Promotions">
          <EmptyState title="Access restricted" description="You need promotions.view permission to view promotion workflows." />
        </Card>
      </div>
    );
  }

  const eligibleData = eligibleQuery.data || null;
  const preview = previewQuery.data || null;

  return (
    <div className="page-container" style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">Employee Promotions</h1>
          <p className="page-subtitle">
            Evaluate senior eligible employees for new or vacant positions, compute notional scale-jump pay fixation, and record Board decisions.
          </p>
        </div>
        <div className="row-actions">
          {canPropose && (
            <Button variant={tab === 'propose' ? 'primary' : 'secondary'} onClick={() => setTab('propose')}>
              Propose Promotion
            </Button>
          )}
          <Button variant={tab === 'register' ? 'primary' : 'secondary'} onClick={() => setTab('register')}>
            Board Decisions & Register ({counts.pending} pending)
          </Button>
        </div>
      </header>

      <StatLedger
        items={[
          { label: 'Pending Board Decision', value: counts.pending, tone: counts.pending > 0 ? 'warning' : 'default' },
          { label: 'Approved (Scheduled)', value: counts.approved, tone: 'info' },
          { label: 'Activated Promotions', value: counts.activated, tone: 'success' },
          { label: 'Total Proposals', value: counts.total },
        ]}
      />

      {tab === 'propose' && canPropose && (
        <div style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
          <Card title="1. Select New / Vacant Position">
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="promo-position">Target position</label>
                <select
                  id="promo-position"
                  className="input"
                  value={selectedPositionId}
                  onChange={e => {
                    setSelectedPositionId(e.target.value);
                    setSelectedCandidate(null);
                    setOverridePayScaleId('');
                  }}
                >
                  <option value="">Select a position linked to a Post/Cadre…</option>
                  {positions.map(pos => (
                    <option key={pos.id} value={pos.id}>
                      {pos.name} ({pos.code}) — Capacity {pos.capacity}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                id="promo-effective-date"
                label="Effective date"
                type="date"
                value={effectiveDate}
                onChange={e => setEffectiveDate(e.target.value)}
              />
            </div>

            {eligibleData?.position && (
              <div style={{ marginTop: '12px', padding: '12px', borderRadius: '8px', background: 'var(--bg-subtle, #f8fafc)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', fontSize: '0.875rem' }}>
                <div><strong>Post / Cadre:</strong> {eligibleData.position.postCadreName || '—'}</div>
                <div><strong>Target Scale:</strong> {eligibleData.position.targetPayScaleCode || 'Not configured'}</div>
                <div><strong>Vacancies:</strong> {eligibleData.position.vacancies} of {eligibleData.position.capacity}</div>
                <div><strong>Min. Service:</strong> {eligibleData.position.minServiceYears != null ? `${eligibleData.position.minServiceYears} yrs` : 'Any'}</div>
                <div><strong>Qualification:</strong> {eligibleData.position.requiredQualification || 'Any'}</div>
                <div><strong>Feeder Post:</strong> {eligibleData.position.eligibleFromPostCadreName || 'Any'}</div>
              </div>
            )}
          </Card>

          {selectedPositionId && (
            <Card title="2. Seniority & Eligibility Ranking" noPadding>
              {eligibleQuery.isLoading ? (
                <p style={{ padding: '16px' }}>Evaluating employee seniority and position requirements…</p>
              ) : eligibleQuery.error ? (
                <p style={{ padding: '16px', color: 'var(--danger, #b91c1c)' }}>{eligibleQuery.error.message}</p>
              ) : (eligibleData?.candidates?.length || 0) === 0 ? (
                <EmptyState title="No active employees found" description="There are no other active employees eligible to evaluate for this position." />
              ) : (
                <div className="org-table-scroll">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Seniority</th>
                        <th>Employee</th>
                        <th>Current Post</th>
                        <th>DOJ (Service)</th>
                        <th>Qualification</th>
                        <th>Scale Jump Preview</th>
                        <th>Eligibility</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eligibleData.candidates.map(c => {
                        const isSelected = selectedCandidate && String(selectedCandidate.employeeId) === String(c.employeeId);
                        return (
                          <tr key={c.employeeId} style={isSelected ? { background: 'var(--bg-selected, #eff6ff)' } : undefined}>
                            <td className="mono">#{c.seniorityRank}</td>
                            <td>
                              <div><strong>{c.name}</strong></div>
                              <div className="mono" style={{ fontSize: '0.8rem', opacity: 0.75 }}>{c.empCode}</div>
                            </td>
                            <td>{c.currentPostName || '—'}</td>
                            <td>
                              <div className="mono">{c.doj}</div>
                              <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{c.serviceYears} yrs</div>
                            </td>
                            <td>{c.educationalQualification || '—'}</td>
                            <td>
                              {c.payPreview ? (
                                <div style={{ fontSize: '0.85rem' }}>
                                  <div>{inr(c.payPreview.previousBasicPay)} → <span style={{ opacity: 0.8 }}>Notional {inr(c.payPreview.notionalBasicPay)}</span> → <strong>{inr(c.payPreview.newBasicPay)}</strong></div>
                                  <div className="mono" style={{ fontSize: '0.75rem', opacity: 0.75 }}>
                                    {c.payPreview.newPayScaleCode} (Stage {c.payPreview.newStageNo})
                                  </div>
                                </div>
                              ) : '—'}
                            </td>
                            <td>
                              {c.eligible ? (
                                <Badge variant="success">Eligible</Badge>
                              ) : (
                                <div>
                                  <Badge variant="warning">Unmet</Badge>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #64748b)', marginTop: '4px' }}>
                                    {c.unmetReasons.join('; ')}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td>
                              <Button
                                size="sm"
                                variant={isSelected ? 'primary' : 'secondary'}
                                onClick={() => setSelectedCandidate(c)}
                              >
                                {isSelected ? 'Selected' : 'Select'}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {selectedCandidate && (
            <Card title={`3. Promotion Proposal & Scale Jump — ${selectedCandidate.name} (${selectedCandidate.empCode})`}>
              <form onSubmit={handleSubmitProposal} style={{ display: 'grid', gap: '16px' }}>
                {preview && (
                  <div style={{ padding: '14px', borderRadius: '8px', border: '1px solid var(--border-color, #e2e8f0)', background: 'var(--bg-subtle, #f8fafc)' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '10px' }}>
                      <div>
                        <div style={{ fontSize: '0.75rem', opacity: 0.7 }}>Current Basic Pay</div>
                        <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 600 }}>{inr(preview.previousBasicPay)}</div>
                        <div style={{ fontSize: '0.75rem' }}>{preview.previousPayScale?.code || 'No scale'} {preview.previousStage ? `(Stage ${preview.previousStage.stageNo})` : ''}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.75rem', opacity: 0.7 }}>Old Scale&apos;s Next Basic (Notional)</div>
                        <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 600 }}>{inr(preview.notionalBasicPay)}</div>
                        <div style={{ fontSize: '0.75rem' }}>Reference pay for new scale</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.75rem', opacity: 0.7 }}>New Basic Pay (&ge; Notional)</div>
                        <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--success, #15803d)' }}>{inr(preview.newBasicPay)}</div>
                        <div style={{ fontSize: '0.75rem' }}>{preview.newPayScale?.code} (Stage {preview.newStage?.stageNo})</div>
                      </div>
                    </div>
                    {Array.isArray(preview.calculationTrace) && preview.calculationTrace.length > 0 && (
                      <details>
                        <summary style={{ cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>Calculation trace</summary>
                        <ul style={{ margin: '8px 0 0 18px', fontSize: '0.8rem' }}>
                          {preview.calculationTrace.map((line, i) => <li key={i}>{line}</li>)}
                        </ul>
                      </details>
                    )}
                  </div>
                )}

                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="promo-scale-override">Pay scale (optional override)</label>
                    <select id="promo-scale-override" className="input" value={overridePayScaleId} onChange={e => setOverridePayScaleId(e.target.value)}>
                      <option value="">Use position / post default pay scale</option>
                      {payScales.map(s => (
                        <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                      ))}
                    </select>
                  </div>
                  <Input
                    id="promo-board-ref"
                    label="Board resolution ref (optional)"
                    value={boardResolutionRef}
                    onChange={e => setBoardResolutionRef(e.target.value)}
                    placeholder="e.g. BR/2026/042"
                  />
                  <Input
                    id="promo-reason"
                    label="Justification / remarks"
                    required
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    placeholder="e.g. Senior-most eligible candidate meeting qualification and service requirements"
                  />
                </div>

                {canManageRoles && selectedCandidateUser && (
                  <div className="form-grid" style={{ paddingTop: '8px', borderTop: '1px solid var(--border-color, #e2e8f0)' }}>
                    <div className="field">
                      <label className="field-label" htmlFor="promo-role-grant">Grant RBAC role on promotion (optional)</label>
                      <select id="promo-role-grant" className="input" value={newRoleId} onChange={e => setNewRoleId(e.target.value)}>
                        <option value="">Keep existing RBAC roles unchanged</option>
                        {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    </div>
                    {newRoleId && (
                      <div className="field">
                        <label className="field-label" htmlFor="promo-role-scope">Role scope</label>
                        <select id="promo-role-scope" className="input" value={newRoleScope} onChange={e => setNewRoleScope(e.target.value)}>
                          <option value="ORGANISATION">Entire organisation</option>
                          <option value="OWN">Own record</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div className="row-actions">
                  <Button type="submit" loading={proposeMutation.isPending}>
                    Submit to Board for Decision
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setSelectedCandidate(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </div>
      )}

      {tab === 'register' && (
        <Card title="Board Decisions & Promotion Register" noPadding>
          <div style={{ padding: '12px 16px', display: 'flex', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
            {['ALL', 'PENDING', 'APPROVED', 'ACTIVATED', 'REJECTED'].map(s => (
              <Button key={s} size="sm" variant={statusFilter === s ? 'primary' : 'secondary'} onClick={() => setStatusFilter(s)}>
                {s}
              </Button>
            ))}
          </div>
          {promotionsQuery.isLoading ? (
            <p style={{ padding: '16px' }}>Loading promotion proposals…</p>
          ) : promotions.length === 0 ? (
            <EmptyState title="No promotions recorded" description="Submit a promotion proposal from the Propose Promotion tab." />
          ) : (
            <div className="org-table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>From Post</th>
                    <th>Promoted To</th>
                    <th>Pay Scale Jump</th>
                    <th>Effective Date</th>
                    <th>Board Ref</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {promotions.map(row => (
                    <tr key={row.id}>
                      <td>
                        <div><strong>{row.Employee?.name || `#${row.employeeId}`}</strong></div>
                        <div className="mono" style={{ fontSize: '0.8rem', opacity: 0.75 }}>{row.Employee?.empCode || ''}</div>
                      </td>
                      <td>{row.PreviousPostCadre?.name || '—'}</td>
                      <td>
                        <div><strong>{row.TargetPosition?.name || `#${row.targetPositionId}`}</strong></div>
                        <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{row.TargetPostCadre?.name || ''} · {row.TargetBranch?.name || ''}</div>
                      </td>
                      <td>
                        <div className="mono" style={{ fontSize: '0.85rem' }}>
                          {inr(row.previousBasicPay)} → {inr(row.notionalBasicPay)} → <strong>{inr(row.newBasicPay)}</strong>
                        </div>
                        <div className="mono" style={{ fontSize: '0.75rem', opacity: 0.75 }}>
                          {row.NewPayScale?.code} (Stage {row.NewStage?.stageNo ?? '—'})
                        </div>
                      </td>
                      <td className="mono">{row.effectiveDate}</td>
                      <td className="mono">{row.boardResolutionRef || '—'}</td>
                      <td><Badge variant={STATUS_BADGE[row.status] || 'default'}>{row.status}</Badge></td>
                      <td>
                        <div className="row-actions">
                          <Button size="sm" variant="secondary" onClick={() => setDetailRow(row)}>Details</Button>
                          {row.status === 'PENDING' && canApprove && canDecide(user, row, ['preparedBy']) && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setDecisionRow(row);
                                setDecisionType('approve');
                                setDecisionResolutionRef(row.boardResolutionRef || '');
                                setDecisionNotes('');
                              }}
                            >
                              Board Decision
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {detailRow && (
        <Modal open title={`Promotion #${detailRow.id} — ${detailRow.Employee?.name || ''}`} onClose={() => setDetailRow(null)}>
          <div style={{ display: 'grid', gap: '12px', fontSize: '0.9rem' }}>
            <div><strong>Target Position:</strong> {detailRow.TargetPosition?.name} ({detailRow.TargetPostCadre?.name})</div>
            <div><strong>Effective Date:</strong> <span className="mono">{detailRow.effectiveDate}</span></div>
            <div><strong>Seniority Rank at Proposal:</strong> #{detailRow.seniorityRank || '—'} ({detailRow.serviceYearsAtProposal ?? '—'} yrs service)</div>
            <div><strong>Pay Fixation:</strong> {inr(detailRow.previousBasicPay)} → Notional {inr(detailRow.notionalBasicPay)} → New {inr(detailRow.newBasicPay)} ({detailRow.NewPayScale?.code})</div>
            <div><strong>Proposal Reason:</strong> {detailRow.reason}</div>
            {detailRow.boardResolutionRef && <div><strong>Board Resolution Ref:</strong> <span className="mono">{detailRow.boardResolutionRef}</span></div>}
            {detailRow.decisionReason && <div><strong>Board Decision Notes:</strong> {detailRow.decisionReason}</div>}
            {Array.isArray(detailRow.calculationTrace) && detailRow.calculationTrace.length > 0 && (
              <div>
                <strong>Calculation Trace:</strong>
                <ul style={{ margin: '6px 0 0 18px', fontSize: '0.82rem' }}>
                  {detailRow.calculationTrace.map((line, i) => <li key={i}>{line}</li>)}
                </ul>
              </div>
            )}
          </div>
        </Modal>
      )}

      {decisionRow && (
        <Modal open title={`Board Decision — ${decisionRow.Employee?.name || ''}`} onClose={() => setDecisionRow(null)}>
          <form onSubmit={handleSubmitDecision} style={{ display: 'grid', gap: '14px' }}>
            <div style={{ fontSize: '0.875rem' }}>
              Promoting to <strong>{decisionRow.TargetPosition?.name}</strong> ({decisionRow.TargetPostCadre?.name}) with basic pay jumping from <strong>{inr(decisionRow.previousBasicPay)}</strong> to <strong>{inr(decisionRow.newBasicPay)}</strong> on <span className="mono">{decisionRow.effectiveDate}</span>.
            </div>
            <div className="field">
              <label className="field-label" htmlFor="board-decision-type">Decision</label>
              <select id="board-decision-type" className="input" value={decisionType} onChange={e => setDecisionType(e.target.value)}>
                <option value="approve">Approve Promotion</option>
                <option value="reject">Reject Promotion</option>
              </select>
            </div>
            <Input
              id="board-decision-ref"
              label="Board resolution reference"
              value={decisionResolutionRef}
              onChange={e => setDecisionResolutionRef(e.target.value)}
              placeholder="e.g. BR/2026/042"
            />
            <Input
              id="board-decision-notes"
              label="Board decision notes / minutes"
              value={decisionNotes}
              onChange={e => setDecisionNotes(e.target.value)}
              placeholder="Optional board remarks"
            />
            <div className="row-actions">
              <Button type="submit" variant={decisionType === 'reject' ? 'danger' : 'primary'} loading={decisionMutation.isPending}>
                {decisionType === 'approve' ? 'Confirm Board Approval' : 'Confirm Rejection'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setDecisionRow(null)}>Cancel</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

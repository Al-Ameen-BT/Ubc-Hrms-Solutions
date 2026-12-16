import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmt, orgApi } from '../../api/client';
import { compensationApi } from '../../api/compensation';
import { leaveApi } from '../../api/extended';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useToast } from '../../components/ui/Toast';

const FIELDS = ['daPercent', 'daProtectedBasicLimit', 'leaveDeductsBasic'];

/** Illustration only, on a 30-day month; services/payslip.js does the real calculation. */
function example(basic, days, rules) {
  const paid = Math.round(basic * (30 - days) / 30);
  const limit = Number(rules.daProtectedBasicLimit);
  const constant = limit > 0 && basic <= limit;
  const full = basic * Number(rules.daPercent || 0) / 100;
  return { paid, constant, da: Math.round(constant ? full : full * (30 - days) / 30) };
}

export function DaRulesPage() {
  const { canPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canEdit = canPermission('compensation.prepare', ['ORG_ADMIN']) || canPermission('settings.configure', ['ORG_ADMIN']);
  const canViewLeave = canPermission('leave.view', ['ORG_ADMIN']);
  const canEditLeave = canPermission('leave.manage', ['ORG_ADMIN']);
  const [form, setForm] = useState(null);
  const [paid, setPaid] = useState({});
  const [approval, setApproval] = useState({ effectiveDate: '', reason: '' });
  const [sample, setSample] = useState({ basic: '18740', days: '3' });

  const settings = useQuery({ queryKey: ['org-payroll-settings'], queryFn: orgApi.payrollSettings });
  const adoptions = useQuery({ queryKey: ['catalogue-adoptions'], queryFn: compensationApi.adoptions });
  const leaveTypes = useQuery({ queryKey: ['leave-types'], queryFn: () => leaveApi.types(), enabled: canViewLeave });
  const needsApproval = adoptions.data?.history?.some((row) => row.status === 'APPROVED');

  useEffect(() => {
    if (settings.data) setForm(Object.fromEntries(FIELDS.map((key) => [key, settings.data[key] ?? ''])));
  }, [settings.data]);

  const changes = form ? Object.fromEntries(FIELDS.filter((key) => String(form[key]) !== String(settings.data[key] ?? '')).map((key) => [key, form[key]])) : {};
  const save = useMutation({
    mutationFn: () => (needsApproval
      ? compensationApi.proposeFinancialChange({ targetType: 'ORG_SETTINGS', patch: changes, ...approval })
      : orgApi.updatePayrollSettings(changes)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-payroll-settings'] });
      queryClient.invalidateQueries({ queryKey: ['financial-changes'] });
      toast.add(needsApproval ? 'DA rules sent for approval.' : 'DA rules saved.', 'success');
    },
    onError: (err) => toast.add(err.message || 'Could not save the DA rules.', 'error'),
  });
  const savePaid = useMutation({
    mutationFn: (row) => leaveApi.updateType(row.id, { paidPercent: Number(paid[row.id]) }),
    onSuccess: (_, row) => {
      queryClient.invalidateQueries({ queryKey: ['leave-types'] });
      setPaid(({ [row.id]: _saved, ...rest }) => rest);
      toast.add(`${row.name} saved.`, 'success');
    },
    onError: (err) => toast.add(err.message || 'Could not save the leave type.', 'error'),
  });

  const loadError = settings.error || adoptions.error;
  const types = (leaveTypes.data?.rows || []).filter((row) => row.status === 'ACTIVE');
  const basic = Math.max(0, Number(sample.basic) || 0);
  const days = Math.min(30, Math.max(0, Number(sample.days) || 0));
  const result = form && example(basic, days, form);

  return (
    <div className="page">
      <header className="page-header">
        <h1>DA &amp; Leave Pay Rules</h1>
        <p>Decide whose DA stays constant during leave, and which leave reduces Basic Pay</p>
      </header>

      {loadError && <p className="auth-error" role="alert">Could not load the rules: {loadError.message}</p>}
      {!form && !loadError && <Card><p role="status">Loading the DA rules…</p></Card>}

      {form && (
        <>
          <Card title="Dearness Allowance">
            <div className="form-grid">
              <Input id="da-percent" label="DA (% of Basic Pay)" type="number" min="0" step="0.001" disabled={!canEdit} value={form.daPercent} onChange={(e) => setForm({ ...form, daPercent: e.target.value })} mono />
              <Input id="da-limit" label="DA stays constant up to Basic Pay of (₹)" type="number" min="0" step="1" placeholder="18740" disabled={!canEdit} value={form.daProtectedBasicLimit} onChange={(e) => setForm({ ...form, daProtectedBasicLimit: e.target.value })} mono hint="At or below this amount, DA is paid in full even when leave or loss of pay reduces Basic. Above it, DA is calculated on the Basic actually paid. Blank or 0: DA always follows the Basic paid." />
            </div>
            <label className="checkbox-row">
              <input type="checkbox" disabled={!canEdit} checked={form.leaveDeductsBasic === true} onChange={(e) => setForm({ ...form, leaveDeductsBasic: e.target.checked })} />
              <span>Deduct Basic Pay automatically for approved leave, using the table below</span>
            </label>
            {needsApproval && canEdit && (
              <div className="form-grid" style={{ marginTop: '0.75rem' }}>
                <Input id="da-effective" label="Effective date" type="date" value={approval.effectiveDate} onChange={(e) => setApproval({ ...approval, effectiveDate: e.target.value })} required />
                <Input id="da-reason" label="Reason" maxLength={500} value={approval.reason} onChange={(e) => setApproval({ ...approval, reason: e.target.value })} required />
              </div>
            )}
            {canEdit && (
              <div className="card-actions" style={{ marginTop: '1rem' }}>
                <Button loading={save.isPending} disabled={!Object.keys(changes).length || (needsApproval && (!approval.effectiveDate || !approval.reason.trim()))} onClick={() => save.mutate()}>
                  {needsApproval ? 'Send for approval' : 'Save DA rules'}
                </Button>
              </div>
            )}
          </Card>

          {canViewLeave && (
            <Card title="Basic Pay during leave" noPadding>
              {leaveTypes.error && <p className="auth-error" role="alert">Could not load leave types: {leaveTypes.error.message}</p>}
              <div className="org-table-scroll">
                <table className="table">
                  <thead><tr><th className="table-th">Leave type</th><th className="table-th">Basic Pay paid (%)</th><th className="table-th">Effect of one day’s leave</th><th className="table-th" aria-label="Save" /></tr></thead>
                  <tbody>
                    {types.map((row) => {
                      const value = paid[row.id] ?? Number(row.paidPercent);
                      const unpaid = (100 - Number(value)) / 100;
                      const valid = value !== '' && Number(value) >= 0 && Number(value) <= 100;
                      return (
                        <tr key={row.id} className="table-row">
                          <td className="table-td">{row.name} <span className="mono">({row.code})</span></td>
                          <td className="table-td">{row.isLop ? '—' : <input className="input mono" style={{ maxWidth: 110 }} type="number" min="0" max="100" aria-label={`${row.name}: Basic Pay paid (%)`} disabled={!canEditLeave} value={value} onChange={(e) => setPaid({ ...paid, [row.id]: e.target.value })} />}</td>
                          <td className="table-td">{row.isLop ? 'Recorded by HR in Attendance as Loss of Pay' : !valid ? 'Enter 0 to 100' : unpaid === 0 ? 'No deduction' : `${unpaid === 1 ? 'One' : unpaid} day’s Basic is deducted`}</td>
                          <td className="table-td table-td-right">{paid[row.id] !== undefined && Number(value) !== Number(row.paidPercent) && <Button size="sm" loading={savePaid.isPending} disabled={!valid} onClick={() => savePaid.mutate(row)}>Save</Button>}</td>
                        </tr>
                      );
                    })}
                    {!types.length && leaveTypes.isSuccess && <tr><td colSpan={4} className="table-td">No active leave types. <Link to="/leave">Set them up in Leave</Link>.</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="form-note" style={{ padding: '0 1rem 1rem' }}>
                {form.leaveDeductsBasic === true ? 'Do not also enter these days as Loss of Pay in Attendance, or they will be deducted twice.' : 'These percentages have no effect on pay until the automatic deduction above is switched on and saved.'}
              </p>
            </Card>
          )}

          <Card title="Try the rule">
            <div className="form-grid">
              <Input id="da-try-basic" label="Monthly Basic Pay (₹)" type="number" min="0" value={sample.basic} onChange={(e) => setSample({ ...sample, basic: e.target.value })} mono />
              <Input id="da-try-days" label="Days of Basic deducted" type="number" min="0" max="30" value={sample.days} onChange={(e) => setSample({ ...sample, days: e.target.value })} mono />
            </div>
            <div className="stat-grid" style={{ marginTop: '1rem' }} aria-live="polite">
              <div className="stat-ledger"><div className="stat-ledger-label">Basic paid</div><div className="stat-ledger-value mono">{fmt.money(result.paid)}</div></div>
              <div className="stat-ledger"><div className="stat-ledger-label">DA paid</div><div className="stat-ledger-value mono">{fmt.money(result.da)}</div><div className="stat-ledger-sub">{result.constant ? 'Constant: full DA' : 'Follows the Basic paid'}</div></div>
            </div>
            <p className="form-note">Uses the values on this page, saved or not, and a 30-day month.</p>
          </Card>
        </>
      )}
    </div>
  );
}

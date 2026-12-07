import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { employeeAdminApi } from '../../api/employee';
import { fmt } from '../../api/client';
import { hasServiceAccess, canDecide } from '../../api/organizationAccess';
import { useAuth } from '../../auth/AuthContext';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import '../employee/EmployeeServices.css';

const bankTime = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const bankInput = value => value ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)).replace(' ', 'T') : '';
const bankIso = value => value ? new Date(`${value}:00+05:30`).toISOString() : null;

const sections = { policy: 'Policy', holidays: 'Holidays', time: 'Time corrections', expenses: 'Expense approvals' };
function Notice({ error }) { return error ? <p className="auth-error" role="alert">{error}</p> : null; }
export function EmployeeServicesAdminPage() {
  const { section = 'expenses' } = useParams(); const { canPermission } = useAuth();
  const visible = Object.entries(sections).filter(([key]) => hasServiceAccess(key, canPermission));
  const Component = { policy: PolicyEditor, holidays: Holidays, time: TimeCorrections, expenses: ExpenseReview }[section];
  return <div className="page"><header className="page-header"><h1>Employee Services</h1><p>Manage policies, holidays, time corrections, and reimbursement claims</p></header><nav className="ess-tabs" aria-label="Employee services">{visible.map(([key, label]) => <Link key={key} to={`/employee-services/${key}`} aria-current={section === key ? 'page' : undefined}>{label}</Link>)}</nav>{hasServiceAccess(section, canPermission) && Component ? <Component /> : <EmptyState title="No access to this section" />}</div>;
}

function PolicyEditor() {
  const { canPermission } = useAuth();
  const client = useQueryClient(); const [error, setError] = useState(''); const [form, setForm] = useState(null);
  const { data, error: queryError } = useQuery({ queryKey: ['org', 'employee-policy'], queryFn: employeeAdminApi.policy });
  const save = useMutation({ mutationFn: employeeAdminApi.publishPolicy, onSuccess: () => { client.invalidateQueries({ queryKey: ['org', 'employee-policy'] }); setForm(null); setError(''); }, onError: e => setError(e.message) });
  const value = form || { title: data?.title || '', body: data?.body || '' };
  return <><Notice error={error || queryError?.message} /><Card title="Published policy"><p>Saving changed text publishes a new version and asks employees to acknowledge it again.</p><form onSubmit={e => { e.preventDefault(); save.mutate(value); }} className="ess-policy-form"><Input id="policy-title" label="Title" readOnly={!canPermission('hr.manage', ['ORG_ADMIN'])} required value={value.title} onChange={e => setForm({ ...value, title: e.target.value })} /><div className="field"><label className="field-label" htmlFor="policy-body">Policy text</label><textarea id="policy-body" className="input ess-textarea" readOnly={!canPermission('hr.manage', ['ORG_ADMIN'])} required value={value.body} onChange={e => setForm({ ...value, body: e.target.value })} /></div><div className="row-actions"><span>Current version: {data?.version || 'None'}{!canPermission('hr.manage', ['ORG_ADMIN']) ? ' · View only: publishing requires HR management access.' : ''}</span><Button type="submit" disabled={!canPermission('hr.manage', ['ORG_ADMIN'])} loading={save.isPending}>Publish policy</Button></div></form></Card></>;
}

function Holidays() {
  const { canPermission } = useAuth();
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ date: '', name: '' });
  const { data, error: queryError } = useQuery({ queryKey: ['org', 'holidays'], queryFn: employeeAdminApi.holidays });
  const refresh = () => client.invalidateQueries({ queryKey: ['org', 'holidays'] });
  const save = useMutation({
    mutationFn: () => editing ? employeeAdminApi.updateHoliday(editing.id, form) : employeeAdminApi.createHoliday(form),
    onSuccess: () => { refresh(); setEditing(null); setForm({ date: '', name: '' }); setError(''); },
    onError: e => setError(e.message),
  });
  const changeStatus = useMutation({
    mutationFn: ({ id, status }) => employeeAdminApi.updateHoliday(id, { status }),
    onSuccess: refresh,
    onError: e => setError(e.message),
  });
  return <>
    <Notice error={error || queryError?.message} />
    {canPermission('hr.manage', ['ORG_ADMIN', 'HR_ADMIN']) && <Card title={editing ? 'Edit holiday' : 'Add holiday'}>
      <form onSubmit={e => { e.preventDefault(); save.mutate(); }} className="ess-form">
        <Input id="holiday-date" label="Date" type="date" required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
        <Input id="holiday-name" label="Name" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        <div className="row-actions"><Button type="submit" loading={save.isPending}>{editing ? 'Save holiday' : 'Add holiday'}</Button>{editing && <Button variant="secondary" onClick={() => { setEditing(null); setForm({ date: '', name: '' }); }}>Cancel</Button>}</div>
      </form>
    </Card>}
    <Card title="Bank holidays"><div className="ess-scroll"><table className="table"><thead><tr><th>Date</th><th>Name</th><th>Status</th><th>Actions</th></tr></thead><tbody>{(data?.rows || []).map(row => <tr key={row.id}><td>{fmt.date(row.date)}</td><td>{row.name}</td><td><Badge variant={row.status === 'ACTIVE' ? 'success' : 'default'}>{row.status}</Badge></td><td>{canPermission('hr.manage', ['ORG_ADMIN', 'HR_ADMIN']) && <div className="row-actions"><Button size="sm" variant="secondary" onClick={() => { setEditing(row); setForm({ date: row.date, name: row.name }); }}>Edit</Button><Button size="sm" variant="secondary" loading={changeStatus.isPending} onClick={() => changeStatus.mutate({ id: row.id, status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })}>{row.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</Button></div>}</td></tr>)}</tbody></table></div>{!(data?.rows || []).length && <EmptyState title="No holidays entered" />}</Card>
  </>;
}

function BiometricMachinesPanel() {
  const { canPermission } = useAuth();
  const canManage = canPermission('attendance.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']);
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [issuedKey, setIssuedKey] = useState(null);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({ branchId: '', deviceName: '', serialNumber: '', vendor: '', ipAddress: '', locationLabel: '' });
  const [filters, setFilters] = useState({ branchId: '', date: '', syncStatus: '' });

  const { data: branches = [] } = useQuery({ queryKey: ['org', 'biometric-branches'], queryFn: employeeAdminApi.biometricBranches });
  const { data: devices = [], error: devicesError } = useQuery({
    queryKey: ['org', 'biometric-devices'],
    queryFn: employeeAdminApi.biometricDevices,
    refetchInterval: 30000,
  });
  const { data: punches = [], error: punchesError, refetch: refetchPunches, isFetching: punchesFetching } = useQuery({
    queryKey: ['org', 'biometric-punches', filters],
    queryFn: () => employeeAdminApi.biometricPunches({ ...filters, limit: 100 }),
    refetchInterval: 30000,
  });

  const refreshDevices = () => {
    client.invalidateQueries({ queryKey: ['org', 'biometric-devices'] });
    client.invalidateQueries({ queryKey: ['org', 'biometric-punches'] });
    client.invalidateQueries({ queryKey: ['org', 'time'] });
  };

  const register = useMutation({
    mutationFn: () => employeeAdminApi.registerBiometricDevice({
      ...form,
      branchId: Number(form.branchId),
    }),
    onSuccess: (res) => {
      setError('');
      setShowForm(false);
      setForm({ branchId: '', deviceName: '', serialNumber: '', vendor: '', ipAddress: '', locationLabel: '' });
      setCopied(false);
      setIssuedKey({
        deviceName: res.device?.deviceName,
        branchName: res.branchName,
        serialNumber: res.device?.serialNumber,
        deviceApiKey: res.deviceApiKey,
      });
      refreshDevices();
    },
    onError: e => setError(e.message),
  });

  const rotate = useMutation({
    mutationFn: (device) => employeeAdminApi.rotateBiometricKey(device.id).then(res => ({ device, res })),
    onSuccess: ({ device, res }) => {
      setError('');
      setCopied(false);
      setIssuedKey({
        deviceName: device.deviceName,
        branchName: device.OrganizationBranch?.name,
        serialNumber: device.serialNumber,
        deviceApiKey: res.deviceApiKey,
      });
      refreshDevices();
    },
    onError: e => setError(e.message),
  });

  const toggleStatus = useMutation({
    mutationFn: ({ id, status }) => employeeAdminApi.setBiometricStatus(id, status),
    onSuccess: () => { setError(''); refreshDevices(); },
    onError: e => setError(e.message),
  });

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://seva.banihal.in';
  const pushUrl = `${origin}/api/v1/biometric/punch`;
  const heartbeatUrl = `${origin}/api/v1/biometric/heartbeat`;

  const copyCredentials = () => {
    if (!issuedKey?.deviceApiKey || !navigator.clipboard) return;
    const text = `Push Punch URL: ${pushUrl}\nHeartbeat URL: ${heartbeatUrl}\nHeader: X-Device-Key: ${issuedKey.deviceApiKey}`;
    navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => {});
  };

  return <>
    <Notice error={error || devicesError?.message || punchesError?.message} />
    {issuedKey && (
      <Card
        title={`Device API key issued · ${issuedKey.deviceName}`}
        actions={<div className="row-actions"><Button size="sm" variant="secondary" onClick={copyCredentials}>{copied ? 'Copied' : 'Copy setup'}</Button><Button size="sm" variant="secondary" onClick={() => setIssuedKey(null)}>Dismiss</Button></div>}
      >
        <p>Save this key now. For security, it is only shown once and cannot be retrieved later.</p>
        <div className="ess-scroll">
          <table className="table">
            <tbody>
              <tr><th>Branch</th><td>{issuedKey.branchName || '—'}</td></tr>
              <tr><th>Serial number</th><td><code>{issuedKey.serialNumber}</code></td></tr>
              <tr><th>Push Punch URL</th><td><code>{pushUrl}</code></td></tr>
              <tr><th>Heartbeat URL</th><td><code>{heartbeatUrl}</code></td></tr>
              <tr><th>Header</th><td><code>X-Device-Key: {issuedKey.deviceApiKey}</code></td></tr>
            </tbody>
          </table>
        </div>
      </Card>
    )}

    <Card
      title="Branch biometric machines"
      actions={canManage && <Button size="sm" onClick={() => setShowForm(v => !v)}>{showForm ? 'Close form' : 'Connect machine'}</Button>}
    >
      <p>Connect each branch punching terminal to push staff attendance directly to this server. Punches sync automatically into daily time entries.</p>
      {showForm && canManage && (
        <form onSubmit={e => { e.preventDefault(); register.mutate(); }} className="ess-form">
          <div className="field">
            <label className="field-label" htmlFor="bio-branch">Branch</label>
            <select id="bio-branch" className="input" required value={form.branchId} onChange={e => setForm({ ...form, branchId: e.target.value })}>
              <option value="">Select branch</option>
              {branches.map(b => <option key={b.id} value={b.id}>{b.name}{b.code ? ` (${b.code})` : ''}</option>)}
            </select>
          </div>
          <Input id="bio-name" label="Machine name" placeholder="e.g. Main Lobby Terminal" required value={form.deviceName} onChange={e => setForm({ ...form, deviceName: e.target.value })} />
          <Input id="bio-serial" label="Serial number" placeholder="e.g. ZK-2026-001" required value={form.serialNumber} onChange={e => setForm({ ...form, serialNumber: e.target.value })} />
          <Input id="bio-vendor" label="Vendor / model" placeholder="e.g. eSSL / ZKTeco" value={form.vendor} onChange={e => setForm({ ...form, vendor: e.target.value })} />
          <Input id="bio-ip" label="Device IP address (optional)" placeholder="e.g. 192.168.1.50" value={form.ipAddress} onChange={e => setForm({ ...form, ipAddress: e.target.value })} />
          <Input id="bio-location" label="Location label (optional)" placeholder="e.g. Ground Floor Reception" value={form.locationLabel} onChange={e => setForm({ ...form, locationLabel: e.target.value })} />
          <div className="row-actions">
            <Button type="submit" loading={register.isPending}>Register machine</Button>
            <Button variant="secondary" onClick={() => setShowForm(false)}>Cancel</Button>
          </div>
        </form>
      )}
      <div className="ess-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Branch</th>
              <th>Machine</th>
              <th>Serial</th>
              <th>Key prefix</th>
              <th>Connection</th>
              <th>Last punch</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {devices.map(d => (
              <tr key={d.id}>
                <td>{d.OrganizationBranch?.name || '—'}</td>
                <td>{d.deviceName}{d.locationLabel ? ` · ${d.locationLabel}` : ''}</td>
                <td><code>{d.serialNumber}</code></td>
                <td><code>{d.apiKeyPrefix}…</code></td>
                <td>
                  <Badge variant={d.online ? 'success' : 'default'}>{d.online ? 'ONLINE' : 'OFFLINE'}</Badge>
                  {d.lastHeartbeatAt ? <span> · {bankTime(d.lastHeartbeatAt)}</span> : null}
                </td>
                <td>{d.lastPunchAt ? bankTime(d.lastPunchAt) : '—'}</td>
                <td><Badge variant={d.status === 'ACTIVE' ? 'success' : 'danger'}>{d.status}</Badge></td>
                <td>
                  {canManage && (
                    <div className="row-actions">
                      <Button size="sm" variant="secondary" loading={rotate.isPending} onClick={() => rotate.mutate(d)}>Rotate key</Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={toggleStatus.isPending}
                        onClick={() => toggleStatus.mutate({ id: d.id, status: d.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' })}
                      >
                        {d.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!devices.length && <EmptyState title="No biometric machines registered" />}
    </Card>

    <Card
      title="Live branch staff punch monitor"
      actions={<Button size="sm" variant="secondary" loading={punchesFetching} onClick={() => refetchPunches()}>Refresh</Button>}
    >
      <div className="ess-form">
        <div className="field">
          <label className="field-label" htmlFor="punch-filter-branch">Branch</label>
          <select id="punch-filter-branch" className="input" value={filters.branchId} onChange={e => setFilters({ ...filters, branchId: e.target.value })}>
            <option value="">All accessible branches</option>
            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <Input id="punch-filter-date" label="Date" type="date" value={filters.date} onChange={e => setFilters({ ...filters, date: e.target.value })} />
        <div className="field">
          <label className="field-label" htmlFor="punch-filter-status">Sync status</label>
          <select id="punch-filter-status" className="input" value={filters.syncStatus} onChange={e => setFilters({ ...filters, syncStatus: e.target.value })}>
            <option value="">All statuses</option>
            <option value="RECORDED">Recorded</option>
            <option value="UNMATCHED_EMPLOYEE">Unmatched employee</option>
          </select>
        </div>
      </div>
      <div className="ess-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Punch time (IST)</th>
              <th>Staff</th>
              <th>Branch</th>
              <th>Machine</th>
              <th>Type</th>
              <th>Sync status</th>
            </tr>
          </thead>
          <tbody>
            {punches.map(p => (
              <tr key={p.id}>
                <td>{bankTime(p.punchAt)}</td>
                <td>{p.Employee ? `${p.Employee.name} · ${p.Employee.empCode}` : `Code: ${p.biometricUserCode}`}</td>
                <td>{p.OrganizationBranch?.name || '—'}</td>
                <td>{p.BiometricDevice?.deviceName || '—'}</td>
                <td>{p.punchType}</td>
                <td>
                  <Badge variant={p.syncStatus === 'RECORDED' ? 'success' : p.syncStatus === 'UNMATCHED_EMPLOYEE' ? 'warning' : 'default'}>
                    {p.syncStatus}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!punches.length && <EmptyState title="No biometric punches recorded" />}
    </Card>
  </>;
}

function TimeCorrections() {
  const { canPermission } = useAuth();
  const client = useQueryClient(); const [error, setError] = useState(''); const today = new Date(); const [period, setPeriod] = useState({ year: today.getFullYear(), month: today.getMonth() + 1 });
  const { data, error: queryError } = useQuery({ queryKey: ['org', 'time', period.year, period.month], queryFn: () => employeeAdminApi.time(period.year, period.month) });
  const [editing, setEditing] = useState(null); const [reason, setReason] = useState(''); const [checkInAt, setCheckInAt] = useState(''); const [checkOutAt, setCheckOutAt] = useState('');
  const correct = useMutation({ mutationFn: () => employeeAdminApi.correctTime(editing.id, { checkInAt: bankIso(checkInAt), checkOutAt: bankIso(checkOutAt), reason }), onSuccess: () => { client.invalidateQueries({ queryKey: ['org', 'time'] }); setEditing(null); setError(''); }, onError: e => setError(e.message) });
  return <><Notice error={error || queryError?.message} /><Card title="Daily time records" actions={<input aria-label="Month" className="input" type="month" value={`${period.year}-${String(period.month).padStart(2, '0')}`} onChange={e => { if (e.target.value) { const [year, month] = e.target.value.split('-').map(Number); setPeriod({ year, month }); } }} />}><p>Corrections require a reason and are recorded in the audit log. Monthly LOP remains a separate payroll action.</p><div className="ess-scroll"><table className="table"><thead><tr><th>Employee</th><th>Date</th><th>Check-in</th><th>Check-out</th><th></th></tr></thead><tbody>{(data?.rows || []).map(row => <tr key={row.id}><td>{row.Employee?.name} · {row.Employee?.empCode}</td><td>{fmt.date(row.localDate)}</td><td>{bankTime(row.checkInAt)}</td><td>{row.checkOutAt ? bankTime(row.checkOutAt) : 'Open'}</td><td>{canPermission('attendance.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']) && <Button size="sm" variant="secondary" onClick={() => { setEditing(row); setReason(''); setCheckInAt(bankInput(row.checkInAt)); setCheckOutAt(bankInput(row.checkOutAt)); }}>Correct</Button>}</td></tr>)}</tbody></table></div>{!(data?.rows || []).length && <EmptyState title="No entries this month" />}</Card>{editing && <Card title={`Correct ${editing.Employee?.name} · ${editing.localDate}`}><form onSubmit={e => { e.preventDefault(); correct.mutate(); }} className="ess-form"><Input id="time-correct-in" label="Check-in time (IST)" type="datetime-local" required value={checkInAt} onChange={e => setCheckInAt(e.target.value)} /><Input id="time-correct-out" label="Check-out time (IST)" type="datetime-local" value={checkOutAt} onChange={e => setCheckOutAt(e.target.value)} /><Input id="time-correct-reason" label="Reason" required value={reason} onChange={e => setReason(e.target.value)} /><div className="row-actions"><Button type="submit" loading={correct.isPending}>Save correction</Button><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div></form></Card>}<BiometricMachinesPanel /></>;
}

function ExpenseReview() {
  const { user, canPermission } = useAuth();
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [payment, setPayment] = useState(null);
  const [rejection, setRejection] = useState(null);
  const [reference, setReference] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const { data, error: queryError } = useQuery({ queryKey: ['org', 'expenses'], queryFn: employeeAdminApi.expenses });
  const refresh = () => client.invalidateQueries({ queryKey: ['org', 'expenses'] });
  const action = useMutation({
    mutationFn: ({ id, kind, reason: decisionReason }) => kind === 'prepare' ? employeeAdminApi.prepareExpense(id) : employeeAdminApi.decideExpense(id, kind, decisionReason),
    onSuccess: () => { refresh(); setError(''); setRejection(null); setReason(''); },
    onError: e => setError(e.message),
  });
  const pay = useMutation({
    mutationFn: () => employeeAdminApi.payExpense(payment.id, reference, paymentDate),
    onSuccess: () => { refresh(); setPayment(null); setReference(''); setError(''); },
    onError: e => setError(e.message),
  });
  const rows = data?.rows || [];
  return <>
    <Notice error={error || queryError?.message} />
    <Card title="Reimbursement claims">
      <p>Prepared claims need separate approval. Record payment only after the bank transfer has been made.</p>
      <div className="ess-scroll"><table className="table"><thead><tr><th>Employee</th><th>Expense</th><th>Purpose</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {rows.map(row => <tr key={row.id}>
          <td>{row.Employee?.name || '—'}</td><td>{row.expenseDate ? fmt.date(row.expenseDate) : 'Restricted'} · {row.category || 'Restricted'}</td><td>{row.purpose || 'Restricted'}</td><td>{fmt.money(row.amount)}</td>
          <td><Badge variant={['APPROVED', 'PAID'].includes(row.status) ? 'success' : ['REJECTED', 'WITHDRAWN'].includes(row.status) ? 'danger' : 'warning'}>{row.status}</Badge></td>
          <td><div className="row-actions">
            {canPermission('expenses.view', ['ORG_ADMIN', 'HR_ADMIN', 'ACCOUNTS_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY']) ? <Button size="sm" variant="secondary" onClick={() => employeeAdminApi.openExpenseReceipt(row.id).catch(e => setError(e.message))}>Receipt</Button> : <span>Restricted</span>}
            {row.status === 'SUBMITTED' && canPermission('financialChanges.prepare', ['ACCOUNTS_OFFICER', 'PAYROLL_OFFICER']) && canDecide(user, row, ['submittedBy']) && <Button size="sm" onClick={() => action.mutate({ id: row.id, kind: 'prepare' })}>Prepare</Button>}
            {row.status === 'PREPARED' && canPermission('expenses.approve', ['ORG_ADMIN', 'APPROVING_AUTHORITY']) && canDecide(user, row, ['submittedBy', 'preparedBy']) && <><Button size="sm" onClick={() => action.mutate({ id: row.id, kind: 'APPROVED' })}>Approve independently</Button><Button size="sm" variant="secondary" onClick={() => { setRejection(row); setReason(''); }}>Reject</Button></>}
            {row.status === 'APPROVED' && canPermission('payments.pay', ['ACCOUNTS_OFFICER']) && canDecide(user, row, ['submittedBy', 'preparedBy', 'decidedBy']) && <Button size="sm" onClick={() => setPayment(row)}>Record payment</Button>}
          </div></td>
        </tr>)}
      </tbody></table></div>
      {!rows.length && <EmptyState title="No claims submitted" />}
    </Card>
    {rejection && <Card title={`Reject claim · ${rejection.Employee?.name}`}><form onSubmit={e => { e.preventDefault(); action.mutate({ id: rejection.id, kind: 'REJECTED', reason }); }} className="ess-form"><Input id="rejection-reason" label="Reason for rejection" required value={reason} onChange={e => setReason(e.target.value)} /><div className="row-actions"><Button type="submit" loading={action.isPending}>Confirm rejection</Button><Button variant="secondary" onClick={() => setRejection(null)}>Cancel</Button></div></form></Card>}
    {payment && <Card title={`Record payment · ${payment.Employee?.name}`}><form onSubmit={e => { e.preventDefault(); pay.mutate(); }} className="ess-form"><Input id="payment-reference" label="Bank payment reference" required value={reference} onChange={e => setReference(e.target.value)} /><Input id="payment-date" label="Payment date" type="date" required value={paymentDate} onChange={e => setPaymentDate(e.target.value)} /><div className="row-actions"><Button type="submit" loading={pay.isPending}>Mark paid</Button><Button variant="secondary" onClick={() => setPayment(null)}>Cancel</Button></div></form></Card>}
  </>;
}

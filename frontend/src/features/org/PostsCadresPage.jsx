import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { masterDataApi } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/ui/Toast';
import { Card } from '../../components/ui/Card';
import { Table } from '../../components/ui/Table';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { ConfirmationModal } from '../../components/ui/ConfirmationModal';

const BLANK_FORM = { code: '', name: '', cadre: '', cadreLevel: '', defaultPayScaleId: '', promotionCycleYears: '', status: 'ACTIVE' };

export function PostsCadresPage() {
  const { user, canPermission } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(BLANK_FORM);
  const [error, setError] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [activateTarget, setActivateTarget] = useState(null);
  const [actionError, setActionError] = useState('');

  const canManage = user?.role === 'SUPER_ADMIN';

  const { data, isLoading } = useQuery({
    queryKey: ['post-cadres'],
    queryFn: () => masterDataApi.postCadres(),
  });

  const { data: scales } = useQuery({
    queryKey: ['pay-scales-lite'],
    queryFn: () => masterDataApi.payScales(),
    enabled: canPermission('compensation.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY']),
  });

  const { data: employeesData } = useQuery({
    queryKey: ['employees-count'],
    queryFn: () => masterDataApi.employees(),
    enabled: canPermission('people.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']),
  });

  const getAssignedEmployeeCount = (postId) => {
    const list = employeesData?.rows || [];
    return list.filter((emp) => String(emp.postCadreId) === String(postId)).length;
  };

  const scaleName = (id) => (scales?.rows || []).find((s) => String(s.id) === String(id))?.name || '—';

  const rows = useMemo(() => {
    const all = data?.rows || [];
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((p) => `${p.name} ${p.code} ${p.cadre || ''}`.toLowerCase().includes(q));
  }, [data, search]);

  const saveMutation = useMutation({
    mutationFn: (payload) => {
      const body = {
        ...payload,
        cadreLevel: payload.cadreLevel === '' ? null : Number(payload.cadreLevel),
        promotionCycleYears: payload.promotionCycleYears.trim() ? (payload.promotionCycleYears.trim() === '0' ? [] : payload.promotionCycleYears.split(',').map(Number)) : null,
        defaultPayScaleId: payload.defaultPayScaleId ? Number(payload.defaultPayScaleId) : null,
      };
      return editing ? masterDataApi.updatePostCadre(editing.id, body) : masterDataApi.createPostCadre(body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['post-cadres'] });
      toast.add(editing ? 'Post updated.' : 'Post created.', 'success');
      setModalOpen(false);
      setEditing(null);
      setForm(BLANK_FORM);
    },
    onError: (err) => setError(err.message || 'Could not save post.'),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id) => masterDataApi.deletePostCadre(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['post-cadres'] });
      toast.add('Post deactivated.', 'success');
      setDeactivateTarget(null);
    },
    onError: (err) => setActionError(err.message || 'Could not deactivate post.'),
  });

  const activateMutation = useMutation({
    mutationFn: (id) => masterDataApi.updatePostCadre(id, { status: 'ACTIVE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['post-cadres'] });
      toast.add('Post activated.', 'success');
      setActivateTarget(null);
    },
    onError: (err) => setActionError(err.message || 'Could not activate post.'),
  });

  const columns = [
    { field: 'code', label: 'Code', mono: true },
    { field: 'name', label: 'Name' },
    { field: 'cadre', label: 'Cadre' },
    { field: 'cadreLevel', label: 'Level', mono: true },
    { field: 'defaultPayScaleId', label: 'Default Scale', render: (row) => scaleName(row.defaultPayScaleId) },
    {
      field: 'status',
      label: 'Status',
      render: (row) => <Badge variant={row.status === 'ACTIVE' ? 'success' : 'default'}>{row.status}</Badge>,
    },
    ...(canManage ? [{
      field: 'actions',
      label: '',
      sortable: false,
      render: (row) => (
        <div className="row-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setError('');
              setEditing(row);
              setForm({
                code: row.code || '',
                name: row.name || '',
                cadre: row.cadre || '',
                cadreLevel: row.cadreLevel ?? '',
                defaultPayScaleId: row.defaultPayScaleId ? String(row.defaultPayScaleId) : '',
                promotionCycleYears: row.promotionCycleYears ? row.promotionCycleYears.join(', ') || '0' : '',
                status: row.status || 'ACTIVE',
              });
              setModalOpen(true);
            }}
          >
            Edit
          </Button>
          {row.status === 'ACTIVE' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                setActionError('');
                setDeactivateTarget(row);
              }}
            >
              Deactivate
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                setActionError('');
                setActivateTarget(row);
              }}
            >
              Activate
            </Button>
          )}
        </div>
      ),
    }] : []),
  ];

  return (
    <div className="page">
      <header className="page-header">
        <h1>Posts &amp; Cadres</h1>
        <p>The establishment ladder — each post maps to a cadre and pay scale{!canManage ? ' (managed by the Platform Provider)' : ''}</p>
      </header>

      <Card noPadding>
        <div className="table-toolbar">
          <input type="search" placeholder="Search posts…" value={search} onChange={(e) => setSearch(e.target.value)} className="input table-search" />
          {canManage && (
            <Button onClick={() => { setError(''); setEditing(null); setForm(BLANK_FORM); setModalOpen(true); }}>Add Post</Button>
          )}
        </div>
        <Table columns={columns} data={rows} keyField="id" loading={isLoading} emptyMessage="No posts configured yet." />
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null); }}
        title={editing ? 'Edit Post / Cadre' : 'Add Post / Cadre'}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setModalOpen(false); setEditing(null); }}>Cancel</Button>
            <Button loading={saveMutation.isPending} onClick={() => { setError(''); saveMutation.mutate(form); }}>{editing ? 'Save Changes' : 'Create'}</Button>
          </>
        }
      >
        <form noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <Input id="pc-code" label="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} mono required />
          <Input id="pc-name" label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Input id="pc-cadre" label="Cadre" value={form.cadre} onChange={(e) => setForm({ ...form, cadre: e.target.value })} />
          <Input id="pc-level" label="Cadre Level" type="number" value={form.cadreLevel} onChange={(e) => setForm({ ...form, cadreLevel: e.target.value })} mono />
          <div className="field">
            <label className="field-label" htmlFor="pc-scale">Default Pay Scale</label>
            <select id="pc-scale" className="input" value={form.defaultPayScaleId} onChange={(e) => setForm({ ...form, defaultPayScaleId: e.target.value })}>
              <option value="">None</option>
              {(scales?.rows || []).filter((s) => s.status === 'ACTIVE').map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.code ? ` (${s.code})` : ''}</option>
              ))}
            </select>
          </div>
          <Input id="pc-cycle" label="Promotion Cycle (years of service)" value={form.promotionCycleYears} onChange={(e) => setForm({ ...form, promotionCycleYears: e.target.value })} placeholder="8, 16, 23, 28" mono hint="Total years of service at which each promotion falls due. Blank: standard cycle (8, 16, 23, 28 for Peon posts, none for others). 0: no cycle." />
        </form>
      </Modal>

      <ConfirmationModal
        open={deactivateTarget != null}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => deactivateMutation.mutate(deactivateTarget.id)}
        title="Deactivate Post Cadre"
        itemName={deactivateTarget?.name}
        details={{
          'Post Code': deactivateTarget?.code,
          'Cadre': deactivateTarget?.cadre || '—',
          'Cadre Level': deactivateTarget?.cadreLevel != null ? `Level ${deactivateTarget.cadreLevel}` : '—',
          'Default Scale': scaleName(deactivateTarget?.defaultPayScaleId),
          'Assigned Employees': `${getAssignedEmployeeCount(deactivateTarget?.id)} active employee(s)`,
        }}
        warningMessage="Deactivating this post cadre will disable it for new employee appointments and pay fixations. Existing employee records associated with this post remain intact."
        confirmLabel="Confirm Deactivation"
        confirmVariant="danger"
        requireVerification={true}
        verificationText="DEACTIVATE"
        verificationLabel={`Type "DEACTIVATE" to confirm deactivating ${deactivateTarget?.name || 'this post'}:`}
        loading={deactivateMutation.isPending}
        error={actionError}
      />

      <ConfirmationModal
        open={activateTarget != null}
        onClose={() => setActivateTarget(null)}
        onConfirm={() => activateMutation.mutate(activateTarget.id)}
        title="Activate Post Cadre"
        itemName={activateTarget?.name}
        details={{
          'Post Code': activateTarget?.code,
          'Cadre': activateTarget?.cadre || '—',
          'Cadre Level': activateTarget?.cadreLevel != null ? `Level ${activateTarget.cadreLevel}` : '—',
          'Default Scale': scaleName(activateTarget?.defaultPayScaleId),
        }}
        warningMessage="Activating this post cadre will make it immediately available for new employee appointments, promotions, and payroll fixations."
        confirmLabel="Confirm Activation"
        confirmVariant="primary"
        loading={activateMutation.isPending}
        error={actionError}
      />
    </div>
  );
}

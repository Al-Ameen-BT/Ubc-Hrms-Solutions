import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { platformApi } from '../../api/client';
import { useToast } from '../../components/ui/Toast';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmationModal } from '../../components/ui/ConfirmationModal';
import { RoleFeatureControlCard } from './RoleFeatureControlCard';

const PLATFORM_CAPABILITIES = [
  { code: 'exam.content.edit', label: 'Exam Content Editor', desc: 'Create and edit global or org-specific exam courses and questions.' },
  { code: 'exam.translate', label: 'Malayalam Translator', desc: 'Translate exam questions and options between English and Malayalam.' },
  { code: 'exam.review', label: 'Exam Reviewer', desc: 'Review bilingual question translations before Super Admin publishing.' },
];

export function PlatformRoleControlPage() {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(params.get('tab') === 'platform' ? 'platform' : 'org');
  const [selectedOrgId, setSelectedOrgId] = useState(params.get('orgId') || '');
  const [disableFeatureTarget, setDisableFeatureTarget] = useState(null);

  const { data: orgsData, isLoading: orgsLoading } = useQuery({
    queryKey: ['organisations'],
    queryFn: () => platformApi.organizations(),
  });

  const { data: platformUsersData, isLoading: platformUsersLoading } = useQuery({
    queryKey: ['platform-users', 'rbac'],
    queryFn: () => platformApi.platformUsers({ limit: 100 }),
    enabled: activeTab === 'platform',
  });

  const organisations = orgsData?.rows || [];
  const platformUsers = platformUsersData?.rows || [];

  useEffect(() => {
    if (!selectedOrgId && organisations.length > 0) {
      setSelectedOrgId(String(organisations[0].id));
    }
  }, [organisations, selectedOrgId]);

  const handleOrgChange = (nextId) => {
    setSelectedOrgId(nextId);
    if (nextId) setParams({ ...(activeTab === 'platform' ? { tab: 'platform' } : {}), orgId: nextId });
    else setParams({});
  };

  const { data: featuresData, refetch: refetchFeatures } = useQuery({
    queryKey: ['organization-features', selectedOrgId],
    queryFn: () => platformApi.organizationFeatures(selectedOrgId),
    enabled: !!selectedOrgId && activeTab === 'org',
  });

  const toggleFeatureMutation = useMutation({
    mutationFn: ({ featureCode, enabled }) =>
      platformApi.updateOrganizationFeature(selectedOrgId, featureCode, { enabled }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization-features', selectedOrgId] });
      refetchFeatures();
      toast.add('Feature access updated.', 'success');
      setDisableFeatureTarget(null);
    },
    onError: (err) => toast.add(err.message || 'Could not update feature.', 'error'),
  });

  const toggleCapMutation = useMutation({
    mutationFn: ({ userId, platformCapabilities }) =>
      platformApi.updatePlatformUser(userId, { platformCapabilities }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['platform-users'] });
      toast.add('Platform user capabilities updated.', 'success');
    },
    onError: (err) => toast.add(err.message || 'Could not update platform capabilities.', 'error'),
  });

  const features = featuresData?.rows || [];
  const selectedOrg = organisations.find((o) => String(o.id) === String(selectedOrgId));

  return (
    <div className="page">
      <header className="page-header">
        <div className="org-structure-heading">
          <div>
            <h1>RBAC &amp; Feature Control</h1>
            <p>Manage Platform Admin capabilities and per-organisation role permissions &amp; modules.</p>
          </div>
          {selectedOrgId && activeTab === 'org' && (
            <Link className="org-profile-link" to={`/organisations/${selectedOrgId}`}>
              Open {selectedOrg?.code || 'Organisation'} Details
            </Link>
          )}
        </div>
      </header>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <Button
          size="sm"
          variant={activeTab === 'org' ? 'primary' : 'secondary'}
          onClick={() => setActiveTab('org')}
        >
          Organisation RBAC &amp; Modules
        </Button>
        <Button
          size="sm"
          variant={activeTab === 'platform' ? 'primary' : 'secondary'}
          onClick={() => setActiveTab('platform')}
        >
          Platform Admin RBAC
        </Button>
      </div>

      {activeTab === 'platform' ? (
        <Card
          title="Platform Admin Accounts &amp; Delegated Capabilities"
          actions={<Link className="org-profile-link" to="/platform-users">Manage Platform Users</Link>}
        >
          <p className="form-note" style={{ marginBottom: '16px' }}>
            All active <strong>SUPER_ADMIN</strong> users hold full Platform Governance access. You can additionally assign or revoke specialised exam content &amp; translation capabilities below.
          </p>
          {platformUsersLoading ? (
            <p className="form-note">Loading platform accounts…</p>
          ) : !platformUsers.length ? (
            <p className="form-note">No platform admin users found.</p>
          ) : (
            <div style={{ display: 'grid', gap: '12px' }}>
              {platformUsers.map((pu) => {
                const caps = Array.isArray(pu.platformCapabilities) ? pu.platformCapabilities : [];
                return (
                  <div
                    key={pu.id}
                    style={{
                      padding: '14px 16px',
                      border: '1px solid var(--border-subtle, #e2e8f0)',
                      borderRadius: '10px',
                      display: 'grid',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div>
                        <strong>{pu.name}</strong> <span className="mono" style={{ opacity: 0.75, fontSize: '0.85rem' }}>({pu.email})</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <Badge variant="info">{pu.role}</Badge>
                        <Badge variant={pu.status === 'ACTIVE' ? 'success' : 'default'}>{pu.status}</Badge>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
                      {PLATFORM_CAPABILITIES.map((cap) => {
                        const checked = caps.includes(cap.code);
                        return (
                          <label
                            key={cap.code}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '8px',
                              padding: '10px',
                              borderRadius: '8px',
                              border: `1px solid ${checked ? 'var(--accent-strong, #1d4ed8)' : 'var(--border-subtle, #e2e8f0)'}`,
                              background: checked ? 'var(--accent-soft, #eff6ff)' : 'transparent',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={toggleCapMutation.isPending}
                              onChange={() => {
                                const next = checked ? caps.filter((c) => c !== cap.code) : [...caps, cap.code];
                                toggleCapMutation.mutate({ userId: pu.id, platformCapabilities: next });
                              }}
                            />
                            <div style={{ fontSize: '0.84rem' }}>
                              <div style={{ fontWeight: 700 }}>{cap.label}</div>
                              <div style={{ opacity: 0.75, fontSize: '0.78rem' }}>{cap.desc}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      ) : (
        <>
          <Card title="Select Organisation">
            {orgsLoading ? (
              <p className="form-note">Loading organisations…</p>
            ) : !organisations.length ? (
              <p className="form-note">No organisations onboarded yet.</p>
            ) : (
              <div className="form-grid" style={{ alignItems: 'end' }}>
                <div className="field">
                  <label className="field-label" htmlFor="platform-role-org-select">Organisation</label>
                  <select
                    id="platform-role-org-select"
                    className="input"
                    value={selectedOrgId}
                    onChange={(e) => handleOrgChange(e.target.value)}
                  >
                    {organisations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name} ({org.code}) · {org.status}
                      </option>
                    ))}
                  </select>
                </div>
                {selectedOrg && (
                  <div className="field">
                    <span className="field-label">Bank Class &amp; Plan</span>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', minHeight: '38px' }}>
                      <Badge variant="info">{selectedOrg.bankClassLabel || selectedOrg.bankClass || 'Standard'}</Badge>
                      <Badge variant={selectedOrg.status === 'ACTIVE' ? 'success' : 'default'}>{selectedOrg.status}</Badge>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {selectedOrgId && (
            <>
              <RoleFeatureControlCard organizationId={selectedOrgId} />

              <Card
                title="Module &amp; Feature Access"
                actions={
                  <Badge variant="info">
                    {features.filter((f) => f.enabled).length} / {features.length} Enabled
                  </Badge>
                }
              >
                <p className="form-note" style={{ marginBottom: 'var(--space-4)' }}>
                  Enable or disable application modules for this bank. Changes take effect across web and mobile sessions immediately.
                </p>
                <div className="feature-toggle-grid">
                  {features.map((feat) => (
                    <div
                      key={feat.code}
                      className={`feature-toggle-card ${feat.enabled ? 'enabled' : 'disabled'}`}
                    >
                      <div className="feature-toggle-card-header">
                        <h4 className="feature-toggle-title">{feat.name}</h4>
                        <Badge variant={feat.enabled ? 'success' : 'default'} size="sm">
                          {feat.enabled ? 'Enabled' : 'Disabled'}
                        </Badge>
                      </div>
                      <p className="feature-toggle-desc">{feat.description}</p>
                      <div className="feature-toggle-card-footer">
                        <Button
                          size="sm"
                          variant={feat.enabled ? 'danger' : 'primary'}
                          className="feature-toggle-btn"
                          loading={
                            toggleFeatureMutation.isPending &&
                            toggleFeatureMutation.variables?.featureCode === feat.code
                          }
                          disabled={toggleFeatureMutation.isPending}
                          onClick={() => {
                            if (feat.enabled) {
                              setDisableFeatureTarget(feat);
                            } else {
                              toggleFeatureMutation.mutate({ featureCode: feat.code, enabled: true });
                            }
                          }}
                        >
                          {feat.enabled ? 'Disable' : 'Enable'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}
        </>
      )}

      <ConfirmationModal
        open={disableFeatureTarget != null}
        onClose={() => setDisableFeatureTarget(null)}
        onConfirm={() => {
          toggleFeatureMutation.mutate({
            featureCode: disableFeatureTarget.code,
            enabled: false,
          });
        }}
        title="Disable Feature Module"
        itemName={disableFeatureTarget?.name}
        details={{
          'Feature Code': disableFeatureTarget?.code,
          'Organisation': selectedOrg?.name || selectedOrgId,
        }}
        warningMessage="Disabling this module hides it from all users in this organisation across web and mobile apps."
        confirmLabel="Disable Module"
        confirmVariant="danger"
        loading={toggleFeatureMutation.isPending}
      />
    </div>
  );
}
export default PlatformRoleControlPage;

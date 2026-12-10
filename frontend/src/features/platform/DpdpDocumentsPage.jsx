import React, { useState, useEffect, useMemo } from 'react';
import { Card, Button, Input, Badge, Modal, EmptyState } from '../../components/ui';
import { dpdpApi, fmt } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';

export function DpdpDocumentsPage() {
  const { isSuperAdmin } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filterType, setFilterType] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [publishType, setPublishType] = useState('TERMS');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [version, setVersion] = useState('');
  const [summary, setSummary] = useState('');
  const [effectiveAt, setEffectiveAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [viewingDoc, setViewingDoc] = useState(null);

  useEffect(() => {
    loadDocuments();
  }, []);

  async function loadDocuments() {
    setLoading(true);
    setError(null);
    try {
      const res = await dpdpApi.adminDocuments();
      setDocuments(res.rows || []);
    } catch (err) {
      setError(err.message || 'Failed to load platform DPDP documents.');
    } finally {
      setLoading(false);
    }
  }

  function handleOpenPublish(type) {
    setPublishType(type);
    setTitle(type === 'TERMS' ? 'Terms of Service' : 'Platform Privacy Policy');
    setBody('');
    setVersion('');
    setSummary('');
    setEffectiveAt(new Date().toISOString().slice(0, 16));
    setModalOpen(true);
  }

  async function handlePublish(e) {
    e.preventDefault();
    if (!title.trim() || !body.trim() || !version.trim()) {
      setError('Title, body content, and version string are required.');
      return;
    }
    if (!window.confirm(`Publish version ${version} of ${title}? Published legal versions are immutable.`)) {
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await dpdpApi.adminPublishDocument({
        type: publishType,
        title: title.trim(),
        body: body.trim(),
        version: version.trim(),
        summary: summary.trim() || null,
        effectiveAt: effectiveAt ? new Date(effectiveAt).toISOString() : new Date().toISOString(),
      });
      setModalOpen(false);
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Failed to publish document.');
    } finally {
      setSubmitting(false);
    }
  }

  const activeTerms = useMemo(
    () => documents.find((d) => d.type === 'TERMS' && d.state === 'ACTIVE') || documents.find((d) => d.type === 'TERMS'),
    [documents]
  );
  const activePrivacy = useMemo(
    () => documents.find((d) => d.type === 'PLATFORM_PRIVACY' && d.state === 'ACTIVE') || documents.find((d) => d.type === 'PLATFORM_PRIVACY'),
    [documents]
  );
  const filtered = useMemo(
    () => (filterType === 'ALL' ? documents : documents.filter((d) => d.type === filterType)),
    [documents, filterType]
  );

  if (!isSuperAdmin) {
    return (
      <div className="page">
        <EmptyState title="Access denied" description="Only platform super administrators can manage platform DPDP legal documents." />
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h1>Platform DPDP Legal Documents</h1>
          <p>Publish and version Terms of Service and Platform Privacy Notices required under the DPDP Act across all organisations.</p>
        </div>
        <div className="row-actions">
          <Button onClick={() => handleOpenPublish('TERMS')}>Publish New Terms</Button>
          <Button variant="secondary" onClick={() => handleOpenPublish('PLATFORM_PRIVACY')}>Publish New Privacy Policy</Button>
        </div>
      </header>

      {error && <p className="auth-error" role="alert">{error}</p>}

      <section className="kpi-grid" style={{ marginBottom: '1.25rem' }}>
        <Card title="Terms of Service">
          <p className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.25rem' }}>
            {activeTerms ? `v${activeTerms.version}` : 'Not published'}
          </p>
          <p className="form-note">
            {activeTerms ? `Effective ${fmt.dateTime(activeTerms.effectiveAt)}` : 'Publish Terms of Service for organisation onboarding and login acknowledgement.'}
          </p>
        </Card>
        <Card title="Platform Privacy Notice">
          <p className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.25rem' }}>
            {activePrivacy ? `v${activePrivacy.version}` : 'Not published'}
          </p>
          <p className="form-note">
            {activePrivacy ? `Effective ${fmt.dateTime(activePrivacy.effectiveAt)}` : 'Publish a DPDP-compliant Privacy Notice for all tenant staff.'}
          </p>
        </Card>
        <Card title="Published Revisions">
          <p className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.25rem' }}>
            {documents.length}
          </p>
          <p className="form-note">Immutable audit-tracked legal document versions.</p>
        </Card>
      </section>

      <Card
        title="Published Document History"
        actions={
          <div className="row-actions">
            <Button size="sm" variant={filterType === 'ALL' ? 'primary' : 'secondary'} onClick={() => setFilterType('ALL')}>All</Button>
            <Button size="sm" variant={filterType === 'TERMS' ? 'primary' : 'secondary'} onClick={() => setFilterType('TERMS')}>Terms</Button>
            <Button size="sm" variant={filterType === 'PLATFORM_PRIVACY' ? 'primary' : 'secondary'} onClick={() => setFilterType('PLATFORM_PRIVACY')}>Privacy Notice</Button>
          </div>
        }
      >
        {loading ? (
          <p className="form-note">Loading documents…</p>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No platform documents published yet"
            description="Publish Terms of Service or a Platform Privacy Policy above to begin tracking DPDP acknowledgements."
          />
        ) : (
          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Title</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Effective At</th>
                  <th>Published At</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((doc) => (
                  <tr key={doc.id}>
                    <td>{doc.type === 'TERMS' ? 'Terms of Service' : 'Privacy Notice'}</td>
                    <td>{doc.title}</td>
                    <td className="mono">v{doc.version}</td>
                    <td>
                      <Badge variant={doc.state === 'ACTIVE' ? 'success' : 'default'}>
                        {doc.state}
                      </Badge>
                    </td>
                    <td>{fmt.dateTime(doc.effectiveAt)}</td>
                    <td>{fmt.dateTime(doc.publishedAt)}</td>
                    <td>
                      <Button size="sm" variant="secondary" onClick={() => setViewingDoc(doc)}>View</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        title={`Publish ${publishType === 'TERMS' ? 'Terms of Service' : 'Platform Privacy Notice'}`}
        onClose={() => !submitting && setModalOpen(false)}
      >
        <form onSubmit={handlePublish} className="ess-form">
          <Input id="dpdp-title" label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Input id="dpdp-version" label="Version (e.g. 1.0, 2.0)" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.0" required />
          <Input id="dpdp-summary" label="Summary of Key Changes" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Plain-language summary of clauses or updates" />
          <Input id="dpdp-effective" label="Effective Date & Time" type="datetime-local" value={effectiveAt} onChange={(e) => setEffectiveAt(e.target.value)} required />
          <div className="field">
            <label className="field-label" htmlFor="dpdp-body">Document Content (Plain text / Markdown)</label>
            <textarea
              id="dpdp-body"
              className="input ess-textarea"
              rows={8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Full text of legal document..."
              required
            />
          </div>
          <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>Cancel</Button>
            <Button type="submit" loading={submitting}>Publish Document</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingDoc)}
        title={viewingDoc ? `${viewingDoc.title} (v${viewingDoc.version})` : ''}
        onClose={() => setViewingDoc(null)}
      >
        {viewingDoc && (
          <div className="ess-form">
            {viewingDoc.summary && <p className="form-note"><strong>Summary:</strong> {viewingDoc.summary}</p>}
            <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', maxHeight: '55vh', overflowY: 'auto', padding: '0.75rem', background: 'var(--bg-subtle, #f8fafc)', borderRadius: '0.5rem' }}>
              {viewingDoc.body}
            </pre>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default DpdpDocumentsPage;

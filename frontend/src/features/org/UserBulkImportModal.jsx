import React, { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { usersApi } from '../../api/client';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useToast } from '../../components/ui/Toast';

function downloadCredentialsCsv(results) {
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['Emp Code', 'Name', 'Email', 'Temporary Password', 'Email Sent', 'Login URL'];
  const lines = [
    headers.map(escape).join(','),
    ...results.map((r) => [
      r.empCode,
      r.name,
      r.email,
      r.tempPassword,
      r.emailDelivery?.sent ? 'Yes' : 'No',
      r.loginUrl || '',
    ].map(escape).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bulk-user-credentials.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function UserBulkImportModal({ open, onClose, orgId, smtpConfigured, onSuccess }) {
  const toast = useToast();
  const fileInputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [preview, setPreview] = useState(null);
  const [sendEmail, setSendEmail] = useState(Boolean(smtpConfigured));
  const [createdResult, setCreatedResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setSendEmail(Boolean(smtpConfigured));
  }, [open, smtpConfigured]);

  const resetState = () => {
    setFile(null);
    setPreview(null);
    setCreatedResult(null);
    setError('');
    setIsDragOver(false);
    setSendEmail(Boolean(smtpConfigured));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    resetState();
    onClose?.();
  };

  const previewMutation = useMutation({
    mutationFn: (workbookFile) => usersApi.previewBulkImport(orgId, workbookFile),
    onSuccess: (data) => {
      setPreview(data);
      setError('');
    },
    onError: (err) => {
      setPreview(null);
      setError(err.message || 'Could not validate the workbook.');
    },
  });

  const applyMutation = useMutation({
    mutationFn: () => usersApi.applyBulkImport(orgId, {
      preview,
      sendEmail: smtpConfigured ? Boolean(sendEmail) : false,
    }),
    onSuccess: (data) => {
      setCreatedResult(data);
      toast.add(`Created ${data?.createdCount ?? 0} user accounts.`, 'success');
      onSuccess?.(data);
    },
    onError: (err) => setError(err.message || 'Bulk user import failed.'),
  });

  const handleFilePicked = (selected) => {
    if (!selected) return;
    setFile(selected);
    setPreview(null);
    setCreatedResult(null);
    setError('');
    previewMutation.mutate(selected);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) handleFilePicked(dropped);
  };

  const hasErrors = Boolean(
    preview?.errors?.length || preview?.rows?.some((r) => r.errors?.length)
  );
  const canApply = Boolean(preview && !hasErrors && preview.summary?.valid > 0 && !createdResult);

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={createdResult ? 'Bulk Users Created' : 'Bulk Upload Users'}
      size="lg"
      footer={
        createdResult ? (
          <>
            <Button variant="secondary" onClick={() => downloadCredentialsCsv(createdResult.results || [])}>
              Download Credentials CSV
            </Button>
            <Button onClick={handleClose}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={handleClose}>Cancel</Button>
            <Button
              disabled={!canApply}
              loading={applyMutation.isPending}
              onClick={() => { setError(''); applyMutation.mutate(); }}
            >
              {preview?.summary?.valid ? `Create ${preview.summary.valid} Users` : 'Create Users'}
            </Button>
          </>
        )
      }
    >
      {createdResult ? (
        <div className="stack-md">
          <p className="form-note">
            Created <strong>{createdResult.createdCount}</strong> user accounts with the baseline Employee role. Share or download the temporary passwords below — users must change their password on first sign-in.
          </p>
          <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Emp Code</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Temp Password</th>
                  <th>Email</th>
                </tr>
              </thead>
              <tbody>
                {(createdResult.results || []).map((r) => (
                  <tr key={r.userId}>
                    <td className="mono">{r.empCode}</td>
                    <td>{r.name}</td>
                    <td className="mono">{r.email}</td>
                    <td className="mono">{r.tempPassword}</td>
                    <td>
                      {r.emailDelivery?.sent
                        ? <Badge variant="success">Sent</Badge>
                        : <Badge variant="default">{r.emailDelivery?.bypassed ? 'Bypassed' : 'Failed'}</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="stack-md">
          <p className="form-note">
            Upload an <code>.xlsx</code> workbook with <strong>Emp Code</strong>, <strong>Name</strong> (optional), and <strong>Email</strong> (optional if already on the employee record). The template includes an <em>Unlinked Employees</em> sheet for quick reference.
          </p>
          <div className="row-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => usersApi.downloadBulkTemplate(orgId).catch((e) => setError(e.message || 'Could not download template.'))}
            >
              Download Excel Template
            </Button>
          </div>

          <div
            className={`area-import-dropzone ${isDragOver ? 'is-dragover' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              style={{ display: 'none' }}
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />
            {previewMutation.isPending ? (
              <span>Validating workbook…</span>
            ) : file ? (
              <span>Selected: <strong>{file.name}</strong> (click or drop to replace)</span>
            ) : (
              <span>Drop <code>.xlsx</code> file here or click to browse (max 2 MiB)</span>
            )}
          </div>

          {error && <div className="auth-error" role="alert">{error}</div>}
          {preview?.errors?.length > 0 && (
            <div className="auth-error" role="alert">
              {preview.errors.map((msg, i) => <div key={i}>{msg}</div>)}
            </div>
          )}

          {preview && (
            <>
              <div className="row-actions" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
                <Badge variant="default">Total: {preview.summary?.total ?? 0}</Badge>
                <Badge variant="success">Valid: {preview.summary?.valid ?? 0}</Badge>
                {preview.summary?.invalid > 0 && <Badge variant="danger">Invalid: {preview.summary.invalid}</Badge>}
                {preview.summary?.remainingSeats != null && (
                  <Badge variant="default">Remaining Seats: {preview.summary.remainingSeats}</Badge>
                )}
              </div>

              <div className="table-wrap" style={{ maxHeight: 300, overflowY: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Emp Code</th>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(preview.rows || []).map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="mono">{row.rowNumber}</td>
                        <td className="mono">{row.empCode}</td>
                        <td>{row.name || '—'}</td>
                        <td className="mono">{row.email || '—'}</td>
                        <td>
                          {row.errors?.length ? (
                            <span className="text-danger">{row.errors.join(' ')}</span>
                          ) : (
                            <Badge variant="success">Ready</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {smtpConfigured ? (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(sendEmail)}
                    onChange={(e) => setSendEmail(e.target.checked)}
                  />
                  <span>Send welcome email with temporary password to each created user</span>
                </label>
              ) : (
                <p className="form-note">
                  No SMTP service is configured — temporary passwords will be shown and available for CSV download after creation.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

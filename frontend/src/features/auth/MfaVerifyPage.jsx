import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { authApi } from '../../api/client';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';

function readChallengeMeta() {
  try {
    return JSON.parse(sessionStorage.getItem('mfaChallengeMeta') || '{}');
  } catch {
    return {};
  }
}

export function MfaVerifyPage() {
  const { verifyMfa, confirmMfaSetupChallenge } = useAuth();
  const navigate = useNavigate();
  const [meta] = useState(readChallengeMeta);
  const methods = Array.isArray(meta.methods) && meta.methods.length ? meta.methods : ['TOTP'];
  const [method, setMethod] = useState(meta.defaultMethod || methods[0]);
  const [emailSent, setEmailSent] = useState(Boolean(meta.emailSent));
  const [setup, setSetup] = useState(null);
  const [setupLoading, setSetupLoading] = useState(Boolean(meta.mfaSetupRequired));
  const [copiedKey, setCopiedKey] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState(meta.emailSent && meta.maskedEmail ? `A 6-digit code was sent to ${meta.maskedEmail}.` : '');
  const [loading, setLoading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const setupFetchedRef = useRef(false);

  const challengeToken = sessionStorage.getItem('mfaChallengeToken');

  useEffect(() => {
    if (!challengeToken) {
      navigate('/login', { replace: true });
      return;
    }
    if (meta.mfaSetupRequired && !setupFetchedRef.current) {
      setupFetchedRef.current = true;
      setSetupLoading(true);
      authApi.mfaSetupChallenge(challengeToken)
        .then(data => setSetup(data))
        .catch(err => setError(err.message || 'Unable to start authenticator setup.'))
        .finally(() => setSetupLoading(false));
    }
  }, [challengeToken, meta.mfaSetupRequired, navigate]);

  const sendEmailCode = async () => {
    if (!challengeToken) return;
    setError('');
    setSendingEmail(true);
    try {
      await authApi.sendMfaEmailCode(challengeToken);
      setEmailSent(true);
      setInfo(`A 6-digit verification code was sent to ${meta.maskedEmail || 'your email'}.`);
    } catch (err) {
      setError(err.message || 'Unable to send email verification code.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSelectMethod = async (nextMethod) => {
    setMethod(nextMethod);
    setError('');
    setCode('');
    if (nextMethod === 'EMAIL' && !emailSent) {
      await sendEmailCode();
    } else if (nextMethod === 'TOTP') {
      setInfo('');
    }
  };

  const handleCopyKey = () => {
    if (!setup?.secret || !navigator.clipboard) return;
    navigator.clipboard.writeText(setup.secret).then(() => setCopiedKey(true)).catch(() => {});
  };

  const handleBackToLogin = () => {
    sessionStorage.removeItem('mfaChallengeToken');
    sessionStorage.removeItem('mfaChallengeMeta');
    navigate('/login', { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (meta.mfaSetupRequired) {
        await confirmMfaSetupChallenge(challengeToken, setup?.secret, code);
      } else {
        await verifyMfa(challengeToken, code, method);
      }
      sessionStorage.removeItem('mfaChallengeToken');
      sessionStorage.removeItem('mfaChallengeMeta');
      navigate('/');
    } catch (err) {
      setError(err.message || 'Invalid code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: meta.mfaSetupRequired ? '460px' : '420px' }}>
        <div className="auth-header">
          <h1 className="auth-title">
            {meta.mfaSetupRequired ? 'Set Up Two-Factor Authentication' : 'Two-Factor Verification'}
          </h1>
          <p className="auth-subtitle">
            {meta.mfaSetupRequired
              ? 'Two-factor authentication is enforced. Scan this QR code with your authenticator app, then enter the 6-digit code.'
              : method === 'EMAIL'
                ? `Enter the 6-digit verification code sent to ${meta.maskedEmail || 'your email'}.`
                : 'Enter the 6-digit code from your authenticator app.'}
          </p>
        </div>

        {!meta.mfaSetupRequired && methods.length > 1 && (
          <div className="row-actions" style={{ justifyContent: 'center', marginBottom: '1rem' }}>
            {methods.includes('TOTP') && (
              <Button
                type="button"
                size="sm"
                variant={method === 'TOTP' ? 'primary' : 'secondary'}
                onClick={() => handleSelectMethod('TOTP')}
              >
                Authenticator App
              </Button>
            )}
            {methods.includes('EMAIL') && (
              <Button
                type="button"
                size="sm"
                variant={method === 'EMAIL' ? 'primary' : 'secondary'}
                onClick={() => handleSelectMethod('EMAIL')}
              >
                Email Code
              </Button>
            )}
          </div>
        )}

        {meta.mfaSetupRequired && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
            {setupLoading ? (
              <p>Generating authenticator setup…</p>
            ) : setup ? (
              <>
                <div className="qr-placeholder" aria-label="QR code" style={{ padding: '0.5rem', background: '#fff', borderRadius: '0.5rem', border: '1px solid var(--border-subtle, #e2e8f0)' }}>
                  {setup.qrCodeDataUrl ? <img src={setup.qrCodeDataUrl} alt="Scan this QR code" style={{ display: 'block', width: '180px', height: '180px' }} /> : null}
                </div>
                <div style={{ width: '100%', textAlign: 'center' }}>
                  <p className="mfa-hint" style={{ marginBottom: '0.35rem' }}>Or enter this setup key manually:</p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <code className="manual-key mono" style={{ whiteSpace: 'nowrap', fontSize: '0.85rem', letterSpacing: '0.06em', padding: '0.4rem 0.65rem' }}>
                      {setup.secret}
                    </code>
                    <Button type="button" size="sm" variant="secondary" onClick={handleCopyKey}>
                      {copiedKey ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          {info && !error && <p className="form-note" style={{ textAlign: 'center' }}>{info}</p>}

          <Input
            id="mfa-code"
            label="6-digit Code"
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
            maxLength={6}
            pattern="[0-9]*"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            mono
            style={{ textAlign: 'center', letterSpacing: '0.3em', fontSize: '1.125rem' }}
          />

          <Button type="submit" loading={loading} disabled={code.length !== 6 || (meta.mfaSetupRequired && !setup?.secret)} className="auth-submit">
            {meta.mfaSetupRequired ? 'Enable & Sign In' : 'Verify'}
          </Button>

          {!meta.mfaSetupRequired && method === 'EMAIL' && (
            <Button type="button" variant="secondary" loading={sendingEmail} onClick={sendEmailCode}>
              Resend Email Code
            </Button>
          )}

          <Button type="button" variant="secondary" onClick={handleBackToLogin}>
            Back to Sign In
          </Button>
        </form>
      </div>
    </div>
  );
}

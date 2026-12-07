import React, { useEffect, useState } from 'react';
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
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState(meta.emailSent && meta.maskedEmail ? `A 6-digit code was sent to ${meta.maskedEmail}.` : '');
  const [loading, setLoading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  const challengeToken = sessionStorage.getItem('mfaChallengeToken');

  useEffect(() => {
    if (!challengeToken) {
      navigate('/login', { replace: true });
      return;
    }
    if (meta.mfaSetupRequired) {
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
      <div className="auth-card">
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
          <div className="row-actions" style={{ marginBottom: '1rem' }}>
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
          <div style={{ marginBottom: '1rem' }}>
            {setupLoading ? (
              <p>Generating authenticator setup…</p>
            ) : setup ? (
              <div className="mfa-setup-grid">
                <div className="qr-placeholder" aria-label="QR code">
                  {setup.qrCodeDataUrl ? <img src={setup.qrCodeDataUrl} alt="Scan this QR code" /> : null}
                </div>
                <div className="mfa-manual">
                  <p className="mfa-hint">Manual setup key:</p>
                  <code className="manual-key mono">{setup.secret}</code>
                </div>
              </div>
            ) : null}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}
          {info && !error && <p className="form-note">{info}</p>}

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
          />

          <Button type="submit" loading={loading} disabled={code.length !== 6 || (meta.mfaSetupRequired && !setup?.secret)} className="auth-submit">
            {meta.mfaSetupRequired ? 'Enable & Sign In' : 'Verify'}
          </Button>

          {!meta.mfaSetupRequired && method === 'EMAIL' && (
            <Button type="button" variant="secondary" loading={sendingEmail} onClick={sendEmailCode}>
              Resend Email Code
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}

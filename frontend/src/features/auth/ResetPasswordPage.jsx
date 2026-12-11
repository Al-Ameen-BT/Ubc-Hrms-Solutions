import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { authApi } from '../../api/client';
import { AuthShell } from './AuthShell';
import { Button } from '../../components/ui/Button';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await authApi.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err.message || 'Reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell subtitle="Set a new password">
      {done ? (
        <div className="login-success" role="status">
          <h2 className="login-step-title">Password updated</h2>
          <p className="login-step-text">Your password has been changed. You can now sign in with your new password.</p>
          <div className="login-success-actions">
            <a href="#/login" className="login-submit login-submit-link">Back to sign in</a>
          </div>
        </div>
      ) : (
        <>
          <div className="login-step">
            <h2 className="login-step-title">Set a new password</h2>
            <p className="login-step-text">Choose a strong password of at least 8 characters.</p>
          </div>

          <form onSubmit={handleSubmit} className="login-form" noValidate>
            {error && (
              <div className="login-alert" role="alert">
                <div>
                  <p className="login-alert-body">{error}</p>
                </div>
              </div>
            )}

            <div className="login-field">
              <label htmlFor="password" className="login-label">New password</label>
              <input
                id="password"
                type="password"
                className="login-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
              />
            </div>

            <div className="login-field">
              <label htmlFor="confirm" className="login-label">Confirm new password</label>
              <input
                id="confirm"
                type="password"
                className="login-input"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>

            <Button type="submit" loading={loading} className="login-submit">
              Update password
            </Button>

            <div className="login-success-actions" style={{ marginTop: '0.75rem' }}>
              <a href="#/login" className="login-text-btn">Back to sign in</a>
            </div>
          </form>
        </>
      )}
    </AuthShell>
  );
}

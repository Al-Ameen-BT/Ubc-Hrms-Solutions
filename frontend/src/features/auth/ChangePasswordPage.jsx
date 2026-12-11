import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { authApi } from '../../api/client';
import { AuthShell } from './AuthShell';
import { Button } from '../../components/ui/Button';

export function ChangePasswordPage() {
  const { user, refreshMe, logout } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const forced = !!user?.mustChangePassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!current) {
      setError('Enter your current password.');
      return;
    }
    if (next !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    if (next.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await authApi.changePassword(current, next);
      await refreshMe();
      navigate('/');
    } catch (err) {
      setError(err.message || 'Failed to change password.');
    } finally {
      setLoading(false);
    }
  };

  const signOut = (e) => {
    e.preventDefault();
    logout();
    navigate('/login');
  };

  return (
    <AuthShell subtitle={forced ? 'Password update required' : 'Change password'}>
      <div className="login-step">
        <h2 className="login-step-title">{forced ? 'Choose a new password' : 'Change password'}</h2>
        <p className="login-step-text">
          {forced
            ? `Hello ${user?.name || user?.email} — you signed in with a temporary password. Please choose your own password to continue.`
            : `Signed in as ${user?.email}`}
        </p>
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
          <label htmlFor="current" className="login-label">Current password</label>
          <input
            id="current"
            type="password"
            className="login-input"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
            autoComplete="current-password"
          />
        </div>

        <div className="login-field">
          <label htmlFor="next" className="login-label">New password</label>
          <input
            id="next"
            type="password"
            className="login-input"
            value={next}
            onChange={(e) => setNext(e.target.value)}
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
          {forced ? (
            <button type="button" className="login-text-btn" onClick={signOut}>
              Sign out
            </button>
          ) : (
            <button type="button" className="login-text-btn" onClick={() => navigate('/account')}>
              Back to My Account
            </button>
          )}
        </div>
      </form>
    </AuthShell>
  );
}

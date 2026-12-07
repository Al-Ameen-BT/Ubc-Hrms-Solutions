import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { api } from '../api/client';

export function TopBar({ onToggleSidebar }) {
  const { user, branding, logout } = useAuth();
  const qc = useQueryClient();
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);

  const platformName = branding?.platformName || 'UCB HRMS & Payroll';
  const orgName = user?.organizationName || branding?.name || branding?.organizationName || '';
  const isPlatform = !user?.organizationId;
  const notifications = useQuery({
    queryKey: ['notifications', 'topbar'],
    queryFn: () => api.getRaw('/notifications?limit=15'),
    enabled: Boolean(user?.organizationId),
    refetchInterval: 30000,
  });

  const rows = notifications.data?.data || [];
  const unread = Number(notifications.data?.unread || 0);

  const markRead = useMutation({
    mutationFn: id => api.post(`/notifications/${id}/read`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () => api.post('/notifications/read-all', {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  useEffect(() => {
    if (!notifOpen) return undefined;
    const onDocClick = e => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    const onKey = e => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [notifOpen]);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="topbar-menu-btn" onClick={onToggleSidebar} aria-label="Toggle sidebar">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path d="M2 4h16M2 10h16M2 16h16" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        <div className="topbar-brand">
          {isPlatform ? (
            <Link to="/" className="topbar-brand-link" title="Return to Overview">
              <img src={branding?.logoUrl || '/alert.png'} alt="" className={`topbar-logo${!branding?.logoUrl || branding.logoUrl === '/alert.png' ? ' topbar-logo-round' : ''}`} />
              <span className="topbar-platform-name">{platformName}</span>
            </Link>
          ) : (
            <Link to="/" className="topbar-brand-link" title="Return to Overview">
              {branding?.logoUrl ? (
                <img src={branding.logoUrl} alt={`${orgName} logo`} className="topbar-logo" />
              ) : (
                <span className="topbar-logo-badge" aria-hidden="true">
                  {orgName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'UB'}
                </span>
              )}
              {!branding?.logoUrl && (
                <span className="topbar-org-name">{orgName}</span>
              )}
            </Link>
          )}
        </div>
      </div>
      <div className="topbar-right">
        <button
          type="button"
          className="topbar-search-btn"
          onClick={() => window.dispatchEvent(new Event('ucb:open-command-palette'))}
          title="Quick search (Ctrl+K)"
          aria-label="Quick search (Ctrl+K)"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <span className="topbar-search-text">Search</span>
          <kbd className="topbar-search-kbd">Ctrl K</kbd>
        </button>

        {!isPlatform && (
          <div ref={notifRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="topbar-notification-btn"
              onClick={() => setNotifOpen(o => !o)}
              aria-expanded={notifOpen}
              aria-label={unread ? `${unread} unread notifications` : 'Notifications'}
              title="Notifications"
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
            </button>

            {notifOpen && (
              <div
                role="dialog"
                aria-label="Recent notifications"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 8px)',
                  width: 'min(360px, 90vw)',
                  background: 'var(--surface-card, #ffffff)',
                  border: '1px solid var(--border-subtle, #e2e8f0)',
                  borderRadius: '12px',
                  boxShadow: '0 16px 40px rgba(15, 23, 42, 0.16)',
                  zIndex: 80,
                  overflow: 'hidden',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid var(--border-subtle, #e2e8f0)' }}>
                  <strong style={{ fontSize: '0.92rem' }}>Notifications {unread > 0 ? `(${unread} new)` : ''}</strong>
                  {unread > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllRead.mutate()}
                      disabled={markAllRead.isPending}
                      style={{ background: 'none', border: 0, color: 'var(--accent-strong, #1d4ed8)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                  {rows.length === 0 ? (
                    <p style={{ margin: 0, padding: '18px 14px', fontSize: '0.86rem', color: 'var(--text-secondary, #64748b)' }}>
                      You are all caught up — no notifications yet.
                    </p>
                  ) : (
                    rows.slice(0, 8).map(row => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => { if (!row.readAt) markRead.mutate(row.id); }}
                        style={{
                          display: 'grid',
                          gap: '4px',
                          width: '100%',
                          textAlign: 'left',
                          padding: '10px 14px',
                          border: 0,
                          borderBottom: '1px solid var(--border-subtle, #f1f5f9)',
                          background: row.readAt ? 'transparent' : 'var(--accent-soft, #eff6ff)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                          <strong style={{ fontSize: '0.85rem', color: 'var(--text-primary, #0f172a)', overflowWrap: 'anywhere' }}>{row.title}</strong>
                          {!row.readAt && <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: 'var(--accent-strong, #1d4ed8)', flexShrink: 0 }} />}
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #475569)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                          {row.message}
                        </span>
                        <small style={{ fontSize: '0.72rem', color: 'var(--text-tertiary, #64748b)' }}>
                          {row.sender} · {new Date(row.createdAt).toLocaleString('en-IN')}
                        </small>
                      </button>
                    ))
                  )}
                </div>
                <div style={{ padding: '10px 14px', borderTop: '1px solid var(--border-subtle, #e2e8f0)', textAlign: 'center', background: 'var(--surface-sunken, #f8fafc)' }}>
                  <Link
                    to="/notifications"
                    onClick={() => setNotifOpen(false)}
                    style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--accent-strong, #1d4ed8)', textDecoration: 'none' }}
                  >
                    Open full notification inbox →
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}

        <Link to={isPlatform ? '/platform-settings' : '/account'} className="topbar-user topbar-user-link" title="My Profile & Account">
          <span className="topbar-user-name">{user?.name}</span>
          <span className="topbar-user-role">{user?.role?.replace(/_/g, ' ')}</span>
        </Link>
        <button className="topbar-logout-btn" onClick={logout} aria-label="Sign out" title="Sign out">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M6 2H3a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h3M12 12l3-3-3-3M15 9H6" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </div>
    </header>
  );
}

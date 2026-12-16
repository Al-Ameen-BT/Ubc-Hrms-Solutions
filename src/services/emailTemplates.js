'use strict';

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function sanitizeHexColor(value, fallback) {
  const raw = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback;
}

function renderKeyValueRows(rows) {
  return rows
    .filter((r) => r && (r.htmlValue || (r.value != null && String(r.value).trim() !== '')))
    .map(
      (r) =>
        '<tr>' +
        `<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#4b5563;font-size:13px;width:38%;vertical-align:top;">${escapeHtml(r.label)}</td>` +
        `<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#111827;font-size:13px;font-weight:600;word-break:break-word;">${r.htmlValue || escapeHtml(r.value)}</td>` +
        '</tr>'
    )
    .join('');
}

function renderEmailLayout({
  scope,
  title,
  subtitle,
  orgName,
  platformName = 'Seva',
  brandColor,
  bodyHtml,
  footerNote,
}) {
  const isOrg = scope === 'ORGANISATION' && Boolean(orgName);
  const accent = isOrg ? sanitizeHexColor(brandColor, '#176257') : sanitizeHexColor(brandColor, '#0f766e');
  const headerBg = isOrg ? '#f7ecda' : '#d9eeeb';
  const headerInk = isOrg ? '#173748' : '#12394a';
  const badgeText = isOrg ? 'HR & Employee Portal' : 'Platform Administration';
  const brandTitle = isOrg ? orgName : platformName;
  const footerBrand = isOrg ? `${escapeHtml(orgName)} · Powered by ${escapeHtml(platformName)}, a product of Banihal Technologies` : `${escapeHtml(platformName)} · A product of Banihal Technologies`;
  const note = footerNote || 'This is an automated message. Please do not share passwords, verification codes, or reset links with anyone.';

  return (
    '<!DOCTYPE html>' +
    '<html lang="en">' +
    '<body style="margin:0;padding:0;background-color:#edf0f2;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Arial,Helvetica,sans-serif;color:#1f2937;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#edf0f2;padding:24px 12px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #dbe2e8;">' +
    // Top Brand Header
    `<tr><td style="background-color:${headerBg};padding:22px 28px;border-bottom:3px solid ${accent};">` +
    `<div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:6px;">${escapeHtml(badgeText)}</div>` +
    `<div style="font-size:20px;font-weight:700;color:${headerInk};line-height:1.25;">${escapeHtml(brandTitle)}</div>` +
    '</td></tr>' +
    // Main Body
    '<tr><td style="padding:28px;">' +
    `<h1 style="margin:0 0 8px 0;font-size:20px;line-height:1.3;color:#111827;">${escapeHtml(title)}</h1>` +
    (subtitle ? `<p style="margin:0 0 18px 0;font-size:14px;color:#4b5563;line-height:1.5;">${escapeHtml(subtitle)}</p>` : '') +
    `<div style="font-size:14px;line-height:1.6;color:#1f2937;">${bodyHtml}</div>` +
    '</td></tr>' +
    // Footer
    '<tr><td style="background-color:#f8fafc;padding:16px 28px;border-top:1px solid #e5e7eb;">' +
    `<p style="margin:0 0 6px 0;font-size:12px;color:#4b5563;line-height:1.45;">${escapeHtml(note)}</p>` +
    `<p style="margin:0;font-size:11px;color:#6b7280;font-weight:600;">${footerBrand}</p>` +
    '</td></tr>' +
    '</table>' +
    '</td></tr>' +
    '</table>' +
    '</body>' +
    '</html>'
  );
}

function renderCtaButton(href, label, accent) {
  return (
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0;">' +
    '<tr><td align="center" style="border-radius:8px;" bgcolor="' + accent + '">' +
    `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;background-color:${accent};">${escapeHtml(label)}</a>` +
    '</td></tr>' +
    '</table>'
  );
}

function welcomeEmail({ name, email, tempPassword, loginUrl, orgName, brandColor, platformName = 'Seva' }) {
  const isOrg = Boolean(orgName);
  const scope = isOrg ? 'ORGANISATION' : 'PLATFORM';
  const accent = isOrg ? sanitizeHexColor(brandColor, '#176257') : sanitizeHexColor(brandColor, '#0f766e');
  const where = isOrg ? ` for ${orgName}` : ` on ${platformName} Platform Administration`;

  const rowsHtml = renderKeyValueRows([
    { label: 'Login Portal', htmlValue: `<a href="${escapeHtml(loginUrl)}" style="color:${accent};text-decoration:underline;">${escapeHtml(loginUrl)}</a>` },
    { label: 'Work Email', value: email },
    {
      label: 'Temporary Password',
      htmlValue: `<code style="display:inline-block;padding:3px 8px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:4px;font-family:monospace;font-size:14px;color:#0f172a;">${escapeHtml(tempPassword)}</code>`,
    },
  ]);

  const bodyHtml =
    `<p style="margin:0 0 14px 0;">Hello ${escapeHtml(name)},</p>` +
    `<p style="margin:0 0 16px 0;">Your account${escapeHtml(where)} is ready. Use the temporary password below to sign in—you will be prompted to set your own password immediately on first login.</p>` +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e5e7eb;border-radius:8px;border-collapse:collapse;background-color:#f8fafc;">${rowsHtml}</table>` +
    renderCtaButton(loginUrl, 'Sign in to Portal', accent) +
    '<p style="margin:0;font-size:13px;color:#4b5563;">Keep your credentials confidential and complete two-factor authentication when prompted.</p>';

  return {
    subject: isOrg ? `Your ${orgName} HRMS Account is Ready` : `Your ${platformName} Platform Admin Account is Ready`,
    text:
      `Hello ${name},\n\nAn account has been created for you${where}.\n\n` +
      `Sign in at: ${loginUrl}\nEmail: ${email}\nTemporary password: ${tempPassword}\n\n` +
      'You will be asked to choose your own password when you first sign in.\n',
    html: renderEmailLayout({
      scope,
      title: 'Your account is ready',
      subtitle: isOrg ? `Welcome to ${orgName}` : `Welcome to ${platformName} Platform Administration`,
      orgName,
      platformName,
      brandColor,
      bodyHtml,
    }),
  };
}

function resetEmail({ name, resetUrl, orgName, brandColor, expiresMinutes = 5, platformName = 'Seva' }) {
  const isOrg = Boolean(orgName);
  const scope = isOrg ? 'ORGANISATION' : 'PLATFORM';
  const accent = isOrg ? sanitizeHexColor(brandColor, '#176257') : sanitizeHexColor(brandColor, '#0f766e');

  const bodyHtml =
    `<p style="margin:0 0 14px 0;">Hello ${escapeHtml(name)},</p>` +
    `<p style="margin:0 0 14px 0;">We received a request to reset your password${isOrg ? ` for <strong>${escapeHtml(orgName)}</strong>` : ''}. Click the button below within <strong>${expiresMinutes} minutes</strong> to choose a new password:</p>` +
    renderCtaButton(resetUrl, 'Reset Password', accent) +
    `<div style="padding:12px 14px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;color:#92400e;margin-bottom:14px;">` +
    `<strong>Strict expiry:</strong> This single-use link expires in ${expiresMinutes} minutes.` +
    '</div>' +
    `<p style="margin:0 0 8px 0;font-size:12px;color:#4b5563;">If the button doesn’t work, copy and paste this link into your browser:</p>` +
    `<p style="margin:0 0 14px 0;font-size:12px;word-break:break-all;"><a href="${escapeHtml(resetUrl)}" style="color:${accent};">${escapeHtml(resetUrl)}</a></p>` +
    '<p style="margin:0;font-size:13px;color:#4b5563;">If you did not request a password reset, you can safely ignore this email—your password has not been changed.</p>';

  return {
    subject: isOrg ? `${orgName} — Reset your password` : `${platformName} — Reset your password`,
    text:
      `Hello ${name},\n\nA password reset was requested for your account. Open this link within ${expiresMinutes} minutes to choose a new password:\n\n${resetUrl}\n\n` +
      'If you did not request this, ignore this email — your password has not been changed.\n',
    html: renderEmailLayout({
      scope,
      title: 'Reset your password',
      subtitle: `Valid for ${expiresMinutes} minutes · Single-use link`,
      orgName,
      platformName,
      brandColor,
      bodyHtml,
    }),
  };
}

function mfaOtpEmail({ name, code, orgName, brandColor, expiresMinutes = 10, platformName = 'Seva' }) {
  const isOrg = Boolean(orgName);
  const scope = isOrg ? 'ORGANISATION' : 'PLATFORM';
  const accent = isOrg ? sanitizeHexColor(brandColor, '#176257') : sanitizeHexColor(brandColor, '#0f766e');

  const bodyHtml =
    `<p style="margin:0 0 14px 0;">Hello ${escapeHtml(name || 'User')},</p>` +
    `<p style="margin:0 0 16px 0;">Enter the following 6-digit verification code to complete your sign-in${isOrg ? ` to <strong>${escapeHtml(orgName)}</strong>` : ` to <strong>${escapeHtml(platformName)} Platform Administration</strong>`}:</p>` +
    '<div style="text-align:center;margin:18px 0;padding:18px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;">' +
    `<span style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:${accent};">${escapeHtml(code)}</span>` +
    '</div>' +
    `<p style="margin:0 0 10px 0;font-size:13px;color:#4b5563;">This code expires in <strong>${expiresMinutes} minutes</strong> and allows up to 5 attempts.</p>` +
    '<p style="margin:0;font-size:13px;color:#b42318;">If you did not try to sign in, change your password immediately and contact your administrator.</p>';

  return {
    subject: isOrg ? `${orgName} — Two-Factor Verification Code` : `${platformName} — Two-Factor Verification Code`,
    text:
      `Hello ${name || 'User'},\n\nYour 2-factor verification code is: ${code}\n\n` +
      `This code expires in ${expiresMinutes} minutes. If you did not try to sign in, change your password immediately.\n`,
    html: renderEmailLayout({
      scope,
      title: 'Two-Factor Verification Code',
      subtitle: 'One-time sign-in verification',
      orgName,
      platformName,
      brandColor,
      bodyHtml,
    }),
  };
}

function payslipEmail({ employeeName, empCode, postName, periodLabel, netPayFormatted, orgName, brandColor }) {
  const accent = sanitizeHexColor(brandColor, '#176257');
  const rowsHtml = renderKeyValueRows([
    { label: 'Pay Period', value: periodLabel },
    { label: 'Employee', value: `${employeeName}${empCode ? ` (${empCode})` : ''}` },
    { label: 'Designation / Post', value: postName || '—' },
    { label: 'Net Pay', htmlValue: `<span style="color:${accent};font-size:15px;">${escapeHtml(netPayFormatted)}</span>` },
  ]);

  const bodyHtml =
    `<p style="margin:0 0 14px 0;">Dear ${escapeHtml(employeeName)},</p>` +
    `<p style="margin:0 0 16px 0;">Please find attached your official payslip PDF for <strong>${escapeHtml(periodLabel)}</strong>.</p>` +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e5e7eb;border-radius:8px;border-collapse:collapse;background-color:#f8fafc;margin-bottom:16px;">${rowsHtml}</table>` +
    '<p style="margin:0;font-size:13px;color:#4b5563;">The attached PDF contains your complete earnings, allowances, and deductions breakdown.</p>';

  return {
    subject: `${orgName ? `${orgName} — ` : ''}Payslip for ${periodLabel}`,
    text:
      `Dear ${employeeName},\n\nPlease find attached your payslip for ${periodLabel}.\n\n` +
      `Employee: ${employeeName}${empCode ? ` (${empCode})` : ''}\n` +
      (postName ? `Post: ${postName}\n` : '') +
      `Net pay: ${netPayFormatted}\n\nThis is a system-generated message; please do not reply.\n`,
    html: renderEmailLayout({
      scope: 'ORGANISATION',
      title: `Payslip — ${periodLabel}`,
      subtitle: 'Monthly salary statement attached',
      orgName: orgName || 'Organisation HRMS',
      brandColor,
      bodyHtml,
      footerNote: 'This is a confidential payroll communication. Please do not reply to this automated email.',
    }),
  };
}

function smtpTestEmail({ host, port, security, fromEmail, orgName, brandColor, platformName = 'Seva' }) {
  const isOrg = Boolean(orgName);
  const scope = isOrg ? 'ORGANISATION' : 'PLATFORM';

  const rowsHtml = renderKeyValueRows([
    { label: 'Scope', value: isOrg ? `Organisation (${orgName})` : 'Platform Administration' },
    { label: 'SMTP Server', value: `${host}:${port} (${security})` },
    { label: 'From Address', value: fromEmail },
  ]);

  const bodyHtml =
    '<p style="margin:0 0 16px 0;">This test message confirms that outgoing mail is configured and working properly:</p>' +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e5e7eb;border-radius:8px;border-collapse:collapse;background-color:#f8fafc;margin-bottom:14px;">${rowsHtml}</table>` +
    '<p style="margin:0;font-size:13px;color:#4b5563;">No action is needed.</p>';

  return {
    subject: `${isOrg ? orgName : platformName} — SMTP Test Message`,
    text:
      `This is a test message confirming that outgoing mail works with these settings:\n\n` +
      `Server: ${host}:${port} (${security})\nFrom: ${fromEmail}\n\nNo action is needed.\n`,
    html: renderEmailLayout({
      scope,
      title: 'SMTP Configuration Verified',
      subtitle: 'Outgoing mail delivery test succeeded',
      orgName,
      platformName,
      brandColor,
      bodyHtml,
    }),
  };
}

module.exports = {
  escapeHtml,
  sanitizeHexColor,
  renderEmailLayout,
  welcomeEmail,
  resetEmail,
  mfaOtpEmail,
  payslipEmail,
  smtpTestEmail,
};

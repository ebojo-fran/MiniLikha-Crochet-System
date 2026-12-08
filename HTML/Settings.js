/**
 * Settings page — all data is loaded from the backend.
 *
 * Expected endpoints and response shapes (adjust API to match your server):
 *
 *   GET   /api/settings/profile             -> { firstName, lastName, email, role }
 *   PUT   /api/settings/profile             <- { firstName, lastName, email }        -> updated profile
 *   PUT   /api/settings/password            <- { currentPassword, newPassword }
 *   GET   /api/settings/system              -> [{ key, label, description, value }]
 *   GET   /api/settings/notifications       -> [{ key, label, description, enabled }]
 *   PATCH /api/settings/notifications/:key  <- { enabled }
 *   GET   /api/settings/security            -> [{ key, label, description, enabled }]
 *   PATCH /api/settings/security/:key       <- { enabled }
 *   GET   /api/settings/login-history       -> [{ timestamp, device, location, status }]
 *         (timestamp: ISO string or epoch ms; status: "Successful" | "Failed")
 */
(function () {
  'use strict';

  const API_BASE = '/api/settings';
  const API = {
    profile: `${API_BASE}/profile`,
    password: `${API_BASE}/password`,
    system: `${API_BASE}/system`,
    notifications: `${API_BASE}/notifications`,
    security: `${API_BASE}/security`,
    loginHistory: `${API_BASE}/login-history?limit=10`,
  };

  const $ = (id) => document.getElementById(id);
  let profile = null;

  // ---------- helpers ----------
  async function request(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      ...options,
    });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (body && body.message) message = body.message;
      } catch (_) { /* no JSON body */ }
      throw new Error(message);
    }
    return res.status === 204 ? null : res.json();
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initialsOf(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean)
      .slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  }

  function fullName(p) {
    return `${p.firstName || ''} ${p.lastName || ''}`.trim();
  }

  function showState(container, message, isError = false, tag = 'div') {
    container.innerHTML = `<${tag} class="state${isError ? ' state--error' : ''}">${escapeHtml(message)}</${tag}>`;
  }

  // ---------- profile ----------
  function renderProfile(p) {
    const name = fullName(p) || p.email;
    $('profile-avatar').textContent = initialsOf(name);
    $('profile-name').textContent = name;
    $('profile-email').textContent = p.email;
    const role = $('profile-role');
    role.textContent = p.role || '';
    role.hidden = !p.role;

    $('firstName').value = p.firstName || '';
    $('lastName').value = p.lastName || '';
    $('email').value = p.email || '';

    $('history-subtitle').textContent = `Recent sign-ins for ${name}`;
    $('history-email').textContent = p.email;
  }

  async function loadProfile() {
    try {
      profile = await request(API.profile);
      renderProfile(profile);
    } catch (err) {
      showProfileError(`Couldn't load your profile: ${err.message}`);
    }
  }

  function showProfileError(message) {
    const el = $('profile-error');
    el.textContent = message;
    el.hidden = !message;
  }

  async function handleProfileSave(event) {
    event.preventDefault();
    showProfileError('');

    const button = $('profile-save');
    const payload = {
      firstName: $('firstName').value.trim(),
      lastName: $('lastName').value.trim(),
      email: $('email').value.trim(),
    };
    const currentPassword = $('currentPassword').value;
    const newPassword = $('newPassword').value;

    if (!payload.email) return showProfileError('Enter an email address.');
    if ((currentPassword || newPassword) && !(currentPassword && newPassword)) {
      return showProfileError('Enter both your current and new password to change it.');
    }

    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      const updated = await request(API.profile, { method: 'PUT', body: JSON.stringify(payload) });
      profile = { ...profile, ...payload, ...(updated || {}) };
      renderProfile(profile);

      if (currentPassword && newPassword) {
        await request(API.password, { method: 'PUT', body: JSON.stringify({ currentPassword, newPassword }) });
        $('currentPassword').value = '';
        $('newPassword').value = '';
      }

      button.classList.add('btn--saved');
      button.textContent = 'Saved!';
      setTimeout(() => {
        button.classList.remove('btn--saved');
        button.textContent = 'Save Account Changes';
      }, 2000);
    } catch (err) {
      showProfileError(`Couldn't save changes: ${err.message}`);
      button.textContent = 'Save Account Changes';
    } finally {
      button.disabled = false;
    }
  }

  // ---------- system settings ----------
  async function loadSystemSettings() {
    const container = $('system-settings');
    showState(container, 'Loading…');
    try {
      const items = await request(API.system);
      if (!items.length) return showState(container, 'No system settings configured.');
      container.innerHTML = items.map((s) => `
        <div class="setting-row">
          <div>
            <div class="setting-row__label">${escapeHtml(s.label)}</div>
            <div class="setting-row__sub">${escapeHtml(s.description)}</div>
          </div>
          <div class="setting-row__value">${escapeHtml(s.value)}</div>
        </div>`).join('');
    } catch (err) {
      showState(container, `Couldn't load system settings: ${err.message}`, true);
    }
  }

  // ---------- toggle lists (notifications, security) ----------
  async function loadToggleList(containerId, url, emptyText) {
    const container = $(containerId);
    showState(container, 'Loading…');
    try {
      const items = await request(url);
      if (!items.length) return showState(container, emptyText);
      container.innerHTML = items.map((item) => `
        <div class="setting-row">
          <div>
            <div class="setting-row__label">${escapeHtml(item.label)}</div>
            <div class="setting-row__sub">${escapeHtml(item.description)}</div>
          </div>
          <button type="button" class="toggle" role="switch"
            aria-checked="${item.enabled ? 'true' : 'false'}"
            aria-label="${escapeHtml(item.label)}"
            data-key="${escapeHtml(item.key)}"></button>
        </div>`).join('');

      container.querySelectorAll('.toggle').forEach((btn) => {
        btn.addEventListener('click', () => handleToggle(btn, url));
      });
    } catch (err) {
      showState(container, `Couldn't load settings: ${err.message}`, true);
    }
  }

  async function handleToggle(btn, baseUrl) {
    const next = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', String(next)); // optimistic update
    btn.disabled = true;
    try {
      await request(`${baseUrl}/${encodeURIComponent(btn.dataset.key)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: next }),
      });
    } catch (err) {
      btn.setAttribute('aria-checked', String(!next)); // revert on failure
      console.error('Toggle update failed:', err);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- login history ----------
  const LOGIN_ICON = '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" /></svg>';

  async function loadLoginHistory() {
    const list = $('login-history');
    showState(list, 'Loading…', false, 'li');
    try {
      const entries = await request(API.loginHistory);
      if (!entries.length) return showState(list, 'No sign-ins recorded yet.', false, 'li');
      list.innerHTML = entries.map((l) => {
        const ts = new Date(l.timestamp);
        const date = ts.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const time = ts.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        const ok = String(l.status).toLowerCase() === 'successful';
        return `
          <li class="history__item${ok ? '' : ' history__item--failed'}">
            <span class="history__icon">${LOGIN_ICON}</span>
            <div class="history__body">
              <div class="history__date">${escapeHtml(date)} <span class="history__time">· ${escapeHtml(time)}</span></div>
              <div class="history__meta">${escapeHtml(l.device)} · ${escapeHtml(l.location)}</div>
            </div>
            <span class="status${ok ? '' : ' status--failed'}">${escapeHtml(l.status)}</span>
          </li>`;
      }).join('');
    } catch (err) {
      showState(list, `Couldn't load login history: ${err.message}`, true, 'li');
    }
  }

  // ---------- init ----------
  document.addEventListener('DOMContentLoaded', () => {
    $('profile-form').addEventListener('submit', handleProfileSave);
    loadProfile();
    loadSystemSettings();
    loadToggleList('notification-settings', API.notifications, 'No notification preferences available.');
    loadToggleList('security-settings', API.security, 'No security options available.');
    loadLoginHistory();
  });
})();
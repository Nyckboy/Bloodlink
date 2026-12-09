let currentUser = null;
let selectedRole = 'DONOR';
let geoCoords = { latitude: null, longitude: null };
let forgotTargetEmail = '';
let centerRequestsCache = [];
let pendingRejectCenterId = null;
let publicOverviewCache = null;

document.addEventListener('DOMContentLoaded', () => {
  setupModalDismiss();
  loadPublicOverview();
  restoreSession();
});

// =========================================================================
// Centralized API Helper (JWT + Cookie + Error Handling)
// =========================================================================

const API_BASE =
  window.location.protocol === 'file:' ||
  (['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    !['', '3000', '4000'].includes(window.location.port))
    ? 'http://localhost:4000'
    : '';

function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, val) {
  try { localStorage.setItem(key, val); } catch {}
}
function storageRemove(key) {
  try { localStorage.removeItem(key); } catch {}
}

async function apiFetch(url, options = {}) {
  const token = storageGet('bloodlink_token');
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers
  };

  const fullUrl = url.startsWith('http') ? url : `${API_BASE}${url}`;
  const res = await fetch(fullUrl, {
    ...options,
    headers,
    credentials: 'include'
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/register')) {
    storageRemove('bloodlink_token');
    currentUser = null;
    showLandingView();
  }

  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    err.data = data;
    throw err;
  }

  return data;
}

// =========================================================================
// Public Landing Page Live Data
// =========================================================================

async function loadPublicOverview() {
  try {
    const data = await apiFetch('/api/platform/public/overview');
    if (data.success) {
      publicOverviewCache = data;
      previewDispatch('O-');
    }
  } catch (e) {
    // Keep graceful initial fallback if offline
  }
}

function previewDispatch(bloodType) {
  document.querySelectorAll('.hero-blood-tab').forEach(btn => {
    const active = btn.dataset.preview === bloodType;
    btn.className = active
      ? 'hero-blood-tab px-2.5 py-1 rounded font-mono text-xs font-bold bg-primary text-on-primary cursor-pointer'
      : 'hero-blood-tab px-2.5 py-1 rounded font-mono text-xs font-bold text-on-surface-variant hover:text-on-surface cursor-pointer';
  });

  const live = publicOverviewCache?.dispatchByType?.[bloodType];
  if (!live) return;

  const isCrit = live.status === 'Critical';
  const isLow = live.status === 'Low';
  const statusText = isCrit ? 'Critical threshold' : isLow ? 'Low safety stock' : 'Healthy reserve';
  const statusColor = isCrit ? 'text-primary' : isLow ? 'text-warning' : 'text-success';
  const badgeText = isCrit ? 'Auto-Alert Ready' : isLow ? 'Targeted Dispatch' : 'Reserve Healthy';
  const badgeCls = isCrit
    ? 'bg-error-container text-on-error-container'
    : isLow
    ? 'bg-warning-container text-on-warning-container'
    : 'bg-success-container text-on-success-container';

  const body = document.getElementById('heroDispatchBody');
  if (!body) return;

  const confirmedText = live.neededUnits > 0
    ? `${live.acceptedUnits} / ${live.neededUnits} units`
    : 'No deficit';

  body.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <span class="text-xs text-outline">Live Inventory (${escapeHtml(bloodType)})</span>
        <div class="text-lg font-extrabold text-on-surface tabular-nums">${live.unites} / ${live.target_7d} bags <span class="text-xs font-semibold ${statusColor} ml-1">(${statusText})</span></div>
      </div>
      <span class="px-2.5 py-1 rounded-full ${badgeCls} text-xs font-semibold">${badgeText}</span>
    </div>
    <div class="grid grid-cols-3 gap-2.5">
      <div class="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
        <div class="text-[11px] text-outline">Matched in DB</div>
        <div class="font-mono text-base font-bold text-on-surface tabular-nums mt-0.5">${live.compatibleDonorsCount} eligible</div>
      </div>
      <div class="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
        <div class="text-[11px] text-outline">Alert Radius</div>
        <div class="font-mono text-base font-bold text-on-surface tabular-nums mt-0.5">${isCrit || isLow ? 'Within 10 km' : 'Standby'}</div>
      </div>
      <div class="p-3 rounded-lg bg-success-container border border-outline-variant">
        <div class="text-[11px] text-on-success-container">Confirmed En Route</div>
        <div class="font-mono text-base font-bold text-on-success-container tabular-nums mt-0.5">${confirmedText}</div>
      </div>
    </div>
  `;
}

// =========================================================================
// Session & Shell Routing
// =========================================================================

async function restoreSession() {
  try {
    const data = await apiFetch('/api/auth/me');
    if (data.success && data.user) {
      currentUser = data.user;
      await enterAppShell(data.user);
    } else {
      showLandingView();
    }
  } catch (err) {
    showLandingView();
  }
}

function showLandingView() {
  document.getElementById('landingPage').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
  loadPublicOverview();
}

async function enterAppShell(user) {
  document.getElementById('landingPage').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');

  const initials = (user.nom || 'BL').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
  document.getElementById('sidebarAvatar').textContent = initials;
  document.getElementById('sidebarUserName').textContent = user.nom;

  document.getElementById('centerWorkspace').classList.add('hidden');
  document.getElementById('donorWorkspace').classList.add('hidden');
  document.getElementById('adminWorkspace').classList.add('hidden');

  if (user.role === 'CENTER_AGENT') {
    setupCenterShell(user);
    await loadCenterWorkspace();
  } else if (user.role === 'ADMIN') {
    setupAdminShell(user);
    await loadAdminWorkspace();
  } else {
    setupDonorShell(user);
    await loadDonorWorkspace();
  }
}

async function refreshActiveWorkspace() {
  if (!currentUser) return;
  if (currentUser.role === 'CENTER_AGENT') await loadCenterWorkspace();
  else if (currentUser.role === 'ADMIN') await loadAdminWorkspace();
  else await loadDonorWorkspace();
}

function setupCenterShell(user) {
  document.getElementById('sidebarUnitSubtitle').textContent = user.center_name || 'Blood Center Unit';
  document.getElementById('sidebarUserRole').textContent = 'Blood Center Agent';
  document.getElementById('topBarTitle').textContent = 'Stock & Requests';
  document.getElementById('topBarRoleBadge').textContent = 'Blood Center Agent';
  document.getElementById('topBarQuickAction').innerHTML = `
    <button type="button" onclick="openCreateRequestModal()" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:opacity-90 cursor-pointer">
      <span class="material-symbols-outlined text-[16px]">add</span>
      <span>New Urgent Request</span>
    </button>
  `;

  document.getElementById('sidebarNav').innerHTML = `
    <a href="#centerStockGrid" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg bg-primary-container text-on-primary-container text-sm font-semibold">
      <span class="material-symbols-outlined text-[19px]">inventory_2</span><span>Stock &amp; Requests</span>
    </a>
    <button type="button" onclick="openCreateRequestModal()" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium cursor-pointer">
      <span class="material-symbols-outlined text-[19px]">campaign</span><span>Urgent Alerts</span>
    </button>
    <button type="button" onclick="openFirstPendingDrawer()" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium cursor-pointer">
      <span class="material-symbols-outlined text-[19px]">how_to_reg</span><span>Donor Check-In</span>
    </button>
    <a href="#centerDonationLogSection" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">receipt_long</span><span>Donation Log</span>
    </a>
  `;
  document.getElementById('centerWorkspace').classList.remove('hidden');
}

function setupDonorShell(user) {
  document.getElementById('sidebarUnitSubtitle').textContent = `${user.ville || 'Morocco'} · ${user.groupe_sanguin || ''}`;
  document.getElementById('sidebarUserRole').textContent = `Verified Donor · ${user.groupe_sanguin || ''}`;
  document.getElementById('topBarTitle').textContent = 'Donor Dashboard';
  document.getElementById('topBarRoleBadge').textContent = `Verified Donor · ${user.groupe_sanguin || '—'}`;
  document.getElementById('topBarQuickAction').innerHTML = `
    <button type="button" onclick="openSettingsModal()" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface text-xs font-semibold text-on-surface hover:bg-surface-container-low cursor-pointer">
      <span class="material-symbols-outlined text-[16px]">manage_accounts</span>
      <span>Profile</span>
    </button>
  `;

  document.getElementById('sidebarNav').innerHTML = `
    <a href="#donorEligibilityCard" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg bg-primary-container text-on-primary-container text-sm font-semibold">
      <span class="material-symbols-outlined text-[19px]">home</span><span>Donor Home</span>
    </a>
    <a href="#donorAlertsContainer" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">notifications_active</span><span>Nearby Alerts</span>
    </a>
    <a href="#donorHistoryList" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">history</span><span>Donation History</span>
    </a>
    <a href="#donorBadgesGrid" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">workspace_premium</span><span>Earned Badges</span>
    </a>
    <button type="button" onclick="openSettingsModal()" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium cursor-pointer">
      <span class="material-symbols-outlined text-[19px]">settings</span><span>Account Settings</span>
    </button>
  `;
  document.getElementById('donorWorkspace').classList.remove('hidden');
}

function setupAdminShell(user) {
  document.getElementById('sidebarUnitSubtitle').textContent = 'CNTS National Hub';
  document.getElementById('sidebarUserRole').textContent = 'National Admin';
  document.getElementById('topBarTitle').textContent = 'National Admin Portal';
  document.getElementById('topBarRoleBadge').textContent = 'National Admin';
  document.getElementById('topBarQuickAction').innerHTML = `
    <span class="px-3 py-1 rounded-full bg-surface-container text-on-secondary-container text-xs font-semibold border border-outline-variant">Audit Mode Active</span>
  `;

  document.getElementById('sidebarNav').innerHTML = `
    <a href="#adminKpiDonors" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg bg-primary-container text-on-primary-container text-sm font-semibold">
      <span class="material-symbols-outlined text-[19px]">dashboard</span><span>National Overview</span>
    </a>
    <a href="#adminCentersBody" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">verified</span><span>Center Validation</span>
    </a>
    <a href="#adminBloodChart" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">bar_chart</span><span>Regional Stock</span>
    </a>
    <a href="#adminAuditSection" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
      <span class="material-symbols-outlined text-[19px]">fact_check</span><span>Audit Logs</span>
    </a>
  `;
  document.getElementById('adminWorkspace').classList.remove('hidden');
}

// =========================================================================
// 1. Center Agent Workspace
// =========================================================================

async function loadCenterWorkspace() {
  try {
    const data = await apiFetch('/api/platform/center/overview');
    if (!data.success) return;

    const isVerified = data.center ? data.center.status === 'VERIFIED' : Boolean(currentUser.center_verified);
    document.getElementById('centerPendingNotice').classList.toggle('hidden', isVerified);

    // Render 8 Stock Cards with +/- adjustment buttons (UC2)
    const stockGrid = document.getElementById('centerStockGrid');
    stockGrid.innerHTML = data.stocks.map(s => {
      const pct = Math.min(100, Math.round((s.unites / Math.max(1, s.target_7d)) * 100));
      const isCritical = s.status === 'Critical';
      const isLow = s.status === 'Low';

      const badgeCls = isCritical
        ? 'bg-error-container text-on-error-container'
        : isLow
        ? 'bg-warning-container text-on-warning-container'
        : 'bg-success-container text-on-success-container';

      const barCls = isCritical ? 'bg-primary' : isLow ? 'bg-warning' : 'bg-success';
      const typeCls = isCritical
        ? 'bg-primary text-on-primary'
        : isLow
        ? 'bg-warning text-on-warning'
        : 'bg-secondary text-on-secondary';

      const actionBtn = (isCritical || isLow)
        ? `<button type="button" onclick="openCreateRequestModal('${escapeHtml(s.groupe_sanguin)}')" class="w-full mt-3 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:opacity-90 cursor-pointer">
             Create Pre-filled Urgent Request
           </button>`
        : `<div class="mt-3 py-2 text-center text-xs font-medium text-on-success-container bg-success-container/60 rounded-lg">
             Above ${s.seuil_min}-bag minimum
           </div>`;

      return `
        <div class="bg-surface border border-outline-variant rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between mb-3">
              <span class="px-2.5 py-1 rounded font-mono text-sm font-bold ${typeCls}">${escapeHtml(s.groupe_sanguin)}</span>
              <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeCls}">${escapeHtml(s.status)}</span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-baseline gap-1.5">
                <span class="font-display text-2xl font-extrabold text-on-surface tabular-nums">${s.unites}</span>
                <span class="text-xs text-outline">bags</span>
              </div>
              <div class="inline-flex items-center gap-1" title="Adjust stock (UC2)">
                <button type="button" onclick="adjustStock('${escapeHtml(s.groupe_sanguin)}', -1)" class="w-7 h-7 rounded border border-outline-variant bg-surface-container-low text-on-surface text-sm font-bold hover:bg-surface-container cursor-pointer">−</button>
                <button type="button" onclick="adjustStock('${escapeHtml(s.groupe_sanguin)}', 1)" class="w-7 h-7 rounded border border-outline-variant bg-surface-container-low text-on-surface text-sm font-bold hover:bg-surface-container cursor-pointer">+</button>
              </div>
            </div>
            <div class="h-1.5 bg-surface-container rounded-full overflow-hidden mt-2.5">
              <div class="h-full rounded-full ${barCls}" style="width: ${pct}%;"></div>
            </div>
            <div class="text-[11px] text-outline mt-1.5 tabular-nums">${pct}% of 7-day target (${s.target_7d} bags)</div>
          </div>
          ${actionBtn}
        </div>
      `;
    }).join('');

    // Render Active Urgent Requests
    centerRequestsCache = data.requests || [];
    const tbody = document.getElementById('centerRequestsBody');
    if (centerRequestsCache.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-outline">No urgent requests posted yet.</td></tr>`;
    } else {
      tbody.innerHTML = centerRequestsCache.map(r => {
        const urgCls = r.urgence === 'Critical'
          ? 'bg-error-container text-on-error-container'
          : r.urgence === 'High'
          ? 'bg-warning-container text-on-warning-container'
          : 'bg-surface-container text-on-surface-variant';

        const progressPct = Math.min(100, Math.round((r.acceptedCount / Math.max(1, r.unites_demandees)) * 100));
        const isCovered = r.statut === 'COUVERTE';

        const actionHtml = isCovered
          ? `<span class="px-2.5 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Fulfilled</span>`
          : `<button type="button" onclick="openConfirmDrawer(${r.id})" class="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary text-xs font-semibold hover:opacity-90 cursor-pointer">
               Confirm Donors (${r.donors.filter(d => d.statut === 'ACCEPTED').length})
             </button>`;

        return `
          <tr>
            <td class="px-5 py-3.5"><span class="px-2.5 py-1 rounded bg-primary-container text-on-primary-container font-mono text-xs font-bold">${escapeHtml(r.groupe_sanguin)}</span></td>
            <td class="px-5 py-3.5"><span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ${urgCls}">${escapeHtml(r.urgence)}</span></td>
            <td class="px-5 py-3.5 text-xs text-on-surface-variant font-mono">${escapeHtml(r.date_limite)}</td>
            <td class="px-5 py-3.5 text-xs text-on-surface-variant tabular-nums">${r.notified_count} donors notified</td>
            <td class="px-5 py-3.5 min-w-[180px]">
              <div class="flex justify-between text-xs font-semibold mb-1 tabular-nums">
                <span>${r.acceptedCount} / ${r.unites_demandees} units</span>
                <span class="text-outline">${progressPct}%</span>
              </div>
              <div class="h-1.5 bg-surface-container rounded-full overflow-hidden">
                <div class="h-full bg-success rounded-full" style="width: ${progressPct}%;"></div>
              </div>
            </td>
            <td class="px-5 py-3.5 text-right">${actionHtml}</td>
          </tr>
        `;
      }).join('');
    }

    // Render Center Donation Log
    const logs = data.recentDonations || [];
    document.getElementById('centerDonationLogCount').textContent = `${logs.length} logged`;
    const logEl = document.getElementById('centerDonationLogBody');
    logEl.innerHTML = logs.length === 0
      ? `<div class="px-5 py-6 text-center text-xs text-outline">No donations confirmed at this center yet.</div>`
      : logs.map(d => `
          <div class="px-5 py-3 flex items-center justify-between text-xs">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-primary-container text-on-primary-container font-mono font-bold">${escapeHtml(d.groupe_sanguin)}</span>
              <div>
                <div class="font-semibold text-on-surface">${escapeHtml(d.donor_name)}</div>
                <div class="text-outline font-mono">${escapeHtml(d.date_don)} · ${d.volume_ml} ml whole blood</div>
              </div>
            </div>
            <span class="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-semibold">Confirmed</span>
          </div>
        `).join('');

    // Render Notifications Popover for Center Agent
    const notifs = (data.notifications || []).map(n => ({
      title: `${n.donor_name} (${n.groupe_sanguin})`,
      desc: `Status: ${n.statut} · ${n.distance_km} km away`
    }));
    renderNotifications(notifs);
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function adjustStock(groupe_sanguin, delta) {
  try {
    const data = await apiFetch('/api/platform/center/stock/adjust', {
      method: 'POST',
      body: JSON.stringify({ groupe_sanguin, delta })
    });
    showWorkspaceToast(data.message, data.belowThreshold ? 'warn' : 'success');
    await loadCenterWorkspace();
    if (data.belowThreshold && delta < 0) {
      openCreateRequestModal(groupe_sanguin);
    }
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

function openCreateRequestModal(prefillBlood = 'O-') {
  document.getElementById('reqBloodGroup').value = prefillBlood;
  showModalEl('createReqModal');
}

async function submitUrgentRequest(e) {
  e.preventDefault();
  try {
    const data = await apiFetch('/api/platform/center/requests', {
      method: 'POST',
      body: JSON.stringify({
        groupe_sanguin: document.getElementById('reqBloodGroup').value,
        unites_demandees: document.getElementById('reqUnits').value,
        urgence: document.getElementById('reqUrgency').value,
        date_limite: document.getElementById('reqDeadline').value,
        notes: document.getElementById('reqNotes').value.trim()
      })
    });
    closeModal('createReqModal');
    showWorkspaceToast(data.message, 'success');
    await loadCenterWorkspace();
  } catch (err) {
    closeModal('createReqModal');
    showWorkspaceToast(err.message, 'error');
  }
}

function openFirstPendingDrawer() {
  const firstWithDonors = centerRequestsCache.find(r => r.donors && r.donors.length > 0) || centerRequestsCache[0];
  if (firstWithDonors) openConfirmDrawer(firstWithDonors.id);
}

function openConfirmDrawer(requestId) {
  const reqItem = centerRequestsCache.find(r => r.id === requestId);
  if (!reqItem) return;

  document.getElementById('drawerSubtitle').textContent = `${reqItem.groupe_sanguin} Request · ${reqItem.acceptedCount}/${reqItem.unites_demandees} units`;
  const list = document.getElementById('drawerDonorsList');

  if (!reqItem.donors || reqItem.donors.length === 0) {
    list.innerHTML = `<div class="p-6 text-center text-sm text-outline bg-surface-container-low rounded-xl border border-outline-variant">No donors have accepted this alert yet.</div>`;
  } else {
    list.innerHTML = reqItem.donors.map(d => {
      const statusHtml = d.statut === 'CONFIRMED'
        ? `<span class="px-2.5 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Confirmed</span>`
        : d.statut === 'INELIGIBLE'
        ? `<span class="px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container text-xs font-semibold">Not Eligible on Site</span>`
        : `<div class="flex gap-2 mt-3">
             <button type="button" onclick="confirmDonorOnSite(${d.response_id}, ${reqItem.id})" class="flex-1 py-2 rounded-lg bg-success text-on-success text-xs font-semibold hover:opacity-90 cursor-pointer">Confirm Donation</button>
             <button type="button" onclick="markDonorIneligible(${d.response_id}, ${reqItem.id})" class="flex-1 py-2 rounded-lg bg-surface border border-outline-variant text-on-surface text-xs font-semibold hover:bg-surface-container-low cursor-pointer">Not Eligible on Site</button>
           </div>`;

      return `
        <div class="p-4 rounded-xl border border-outline-variant bg-surface-container-low">
          <div class="flex items-center justify-between">
            <div>
              <div class="text-sm font-bold text-on-surface">${escapeHtml(d.nom)}</div>
              <div class="text-xs text-outline font-mono">${escapeHtml(d.ville || 'Nearby')} · ${d.distance_km} km away</div>
            </div>
            <span class="px-2 py-0.5 rounded bg-primary-container text-on-primary-container font-mono text-xs font-bold">${escapeHtml(d.groupe_sanguin)}</span>
          </div>
          ${d.statut === 'ACCEPTED' ? statusHtml : `<div class="mt-2">${statusHtml}</div>`}
        </div>
      `;
    }).join('');
  }

  showModalEl('confirmDrawer');
}

async function confirmDonorOnSite(responseId, requestId) {
  try {
    const data = await apiFetch(`/api/platform/center/responses/${responseId}/confirm`, { method: 'POST' });
    showWorkspaceToast(data.message, 'success');
    await loadCenterWorkspace();
    openConfirmDrawer(requestId);
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function markDonorIneligible(responseId, requestId) {
  try {
    const data = await apiFetch(`/api/platform/center/responses/${responseId}/ineligible`, { method: 'POST' });
    showWorkspaceToast(data.message, 'warn');
    await loadCenterWorkspace();
    openConfirmDrawer(requestId);
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

// =========================================================================
// 2. Donor Workspace
// =========================================================================

async function loadDonorWorkspace() {
  try {
    const data = await apiFetch('/api/platform/donor/overview');
    if (!data.success) return;

    if (data.user) {
      currentUser = { ...currentUser, ...data.user, eligibility: data.eligibility };
    }

    const elig = data.eligibility;
    const iconWrap = document.getElementById('donorEligIconWrap');
    const icon = document.getElementById('donorEligIcon');
    const title = document.getElementById('donorEligTitle');
    const desc = document.getElementById('donorEligDesc');

    if (elig.eligible) {
      iconWrap.className = 'w-11 h-11 rounded-full bg-success-container text-on-success-container flex items-center justify-center shrink-0';
      icon.textContent = 'check_circle';
      title.textContent = 'Eligible to Donate';
      desc.textContent = `You are cleared to respond to compatible ${currentUser.groupe_sanguin} alerts within ${currentUser.rayon_alerte_km} km.`;
    } else {
      iconWrap.className = 'w-11 h-11 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center shrink-0';
      icon.textContent = 'schedule';
      title.textContent = elig.daysRemaining > 0 ? `Eligible in ${elig.daysRemaining} days` : 'Temporarily Ineligible';
      desc.textContent = elig.reasons.join(' ');
    }

    document.getElementById('donorEligLastDon').textContent = currentUser.dernier_don
      ? `· Last donation: ${currentUser.dernier_don}`
      : '';

    document.getElementById('donorAvailToggle').checked = Boolean(currentUser.disponible);
    document.querySelectorAll('.radius-pill').forEach(btn => {
      const active = Number(btn.dataset.radius) === Number(currentUser.rayon_alerte_km || 10);
      btn.className = active
        ? 'radius-pill px-3 py-1 rounded text-xs font-mono font-semibold cursor-pointer bg-surface text-on-surface shadow-xs'
        : 'radius-pill px-3 py-1 rounded text-xs font-mono font-semibold cursor-pointer text-on-surface-variant';
    });

    // Render Urgent Alerts Nearby
    const alertsWrap = document.getElementById('donorAlertsContainer');
    if (!data.alerts || data.alerts.length === 0) {
      alertsWrap.innerHTML = `<div class="bg-surface border border-outline-variant rounded-xl p-6 text-center text-sm text-outline">No compatible urgent alerts in your area right now.</div>`;
    } else {
      alertsWrap.innerHTML = data.alerts.map(a => {
        let actionArea = '';
        if (a.my_response === 'ACCEPTED') {
          actionArea = `<span class="px-3 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Accepted · Directions: ${escapeHtml(a.center_address)}</span>`;
        } else if (a.my_response === 'CONFIRMED') {
          actionArea = `<span class="px-3 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Donation Confirmed</span>`;
        } else if (a.my_response === 'DECLINED') {
          actionArea = `<span class="px-3 py-1 rounded-full bg-surface-container text-outline text-xs font-semibold">Declined</span>`;
        } else {
          actionArea = `<div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="respondAlert(${a.id}, 'DECLINED')" class="px-4 py-2 rounded-lg border border-outline-variant bg-surface text-on-surface text-xs font-semibold hover:bg-surface-container-low cursor-pointer">Decline</button>
            <button type="button" onclick="respondAlert(${a.id}, 'ACCEPTED')" class="px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:opacity-90 cursor-pointer">Accept &amp; Get Directions</button>
          </div>`;
        }

        return `
          <div class="bg-surface border border-outline-variant rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div class="flex items-start gap-4">
              <div class="w-12 h-12 rounded-xl bg-primary text-on-primary font-mono text-lg font-bold flex items-center justify-center shrink-0">${escapeHtml(a.groupe_sanguin)}</div>
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-sm font-bold text-on-surface">${escapeHtml(a.center_name)}</h3>
                  <span class="px-2 py-0.5 rounded-full bg-error-container text-on-error-container text-[11px] font-semibold">${escapeHtml(a.urgence)}</span>
                </div>
                <div class="text-xs text-on-surface-variant mt-1 flex flex-wrap gap-3">
                  <span class="font-mono font-semibold text-on-surface">${a.distance_km} km away</span>
                  <span>· Deadline: ${escapeHtml(a.date_limite)}</span>
                  <span>· Exact location kept private (Law 09-08)</span>
                </div>
              </div>
            </div>
            ${actionArea}
          </div>
        `;
      }).join('');
    }

    // Render Donation History
    document.getElementById('donorHistoryCount').textContent = `${data.history.length} verified`;
    const histWrap = document.getElementById('donorHistoryList');
    histWrap.innerHTML = data.history.length === 0
      ? `<div class="py-6 text-center text-sm text-outline">No confirmed donations yet.</div>`
      : data.history.map(h => `
          <div class="py-3 flex items-center justify-between gap-3">
            <div>
              <div class="text-sm font-semibold text-on-surface">${escapeHtml(h.center_name)}</div>
              <div class="text-xs text-outline font-mono">${escapeHtml(h.date_don)} · Whole blood (${h.volume_ml} ml)</div>
            </div>
            <span class="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Verified</span>
          </div>
        `).join('');

    // Render Earned Badges
    const unlocked = data.badges.filter(b => b.earned).length;
    document.getElementById('donorBadgesCount').textContent = `${unlocked} of ${data.badges.length} Unlocked`;
    document.getElementById('donorBadgesGrid').innerHTML = data.badges.map(b => `
      <div class="p-3.5 rounded-xl border ${b.earned ? 'border-outline-variant bg-surface-container-low' : 'border-dashed border-outline-variant opacity-65'} flex items-start gap-3">
        <span class="w-9 h-9 rounded-lg ${b.earned ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container text-outline'} flex items-center justify-center shrink-0">
          <span class="material-symbols-outlined text-[19px]">${b.icon}</span>
        </span>
        <div>
          <div class="text-xs font-bold text-on-surface">${escapeHtml(b.title)} ${b.progress && !b.earned ? `(${b.progress})` : ''}</div>
          <div class="text-[11px] text-on-surface-variant mt-0.5">${escapeHtml(b.desc)}</div>
        </div>
      </div>
    `).join('');

    const notifs = (data.alerts || []).filter(a => !a.my_response).map(a => ({
      title: `${a.groupe_sanguin} Needed at ${a.center_name}`,
      desc: `${a.distance_km} km away · Deadline: ${a.date_limite}`
    }));
    renderNotifications(notifs);
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function toggleDonorAvailability(checked) {
  try {
    const data = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ disponible: checked })
    });
    if (data.success) {
      currentUser = data.user;
      showWorkspaceToast(checked ? 'You are now marked Available for alerts.' : 'Alerts paused.', 'success');
    }
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function updateDonorRadius(km) {
  try {
    const data = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ rayon_alerte_km: km })
    });
    if (data.success) {
      currentUser = data.user;
      await loadDonorWorkspace();
      showWorkspaceToast(`Alert radius updated to ${km} km.`, 'success');
    }
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function respondAlert(requestId, action) {
  try {
    const data = await apiFetch(`/api/platform/donor/alerts/${requestId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action })
    });
    showWorkspaceToast(data.message, 'success');
    await loadDonorWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

function openSettingsModal() {
  if (!currentUser) return;
  document.getElementById('settingsAlert').className = 'hidden';
  document.getElementById('setNom').value = currentUser.nom || '';
  document.getElementById('setTel').value = currentUser.telephone || '';
  document.getElementById('setVille').value = currentUser.ville || '';
  document.getElementById('setPoids').value = currentUser.poids || '';
  document.getElementById('setDernierDon').value = currentUser.dernier_don || '';

  showModalEl('donorSettingsModal');
}

async function submitProfileUpdate(e) {
  e.preventDefault();
  const alertEl = document.getElementById('settingsAlert');
  try {
    const data = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({
        nom: document.getElementById('setNom').value.trim(),
        telephone: document.getElementById('setTel').value.trim(),
        ville: document.getElementById('setVille').value.trim(),
        poids: document.getElementById('setPoids').value,
        dernier_don: document.getElementById('setDernierDon').value || null
      })
    });
    currentUser = data.user;
    document.getElementById('sidebarUserName').textContent = currentUser.nom;
    alertEl.className = 'mb-4 p-3 rounded-lg border bg-success-container border-outline-variant text-on-success-container text-xs';
    alertEl.textContent = data.message;
    await loadDonorWorkspace();
  } catch (err) {
    alertEl.className = 'mb-4 p-3 rounded-lg border bg-error-container border-outline-variant text-on-error-container text-xs';
    alertEl.textContent = err.message;
  }
}

async function submitPasswordChange(e) {
  e.preventDefault();
  const alertEl = document.getElementById('settingsAlert');
  try {
    const data = await apiFetch('/api/auth/change-password', {
      method: 'PUT',
      body: JSON.stringify({
        currentPassword: document.getElementById('setCurrPwd').value,
        newPassword: document.getElementById('setNewPwd').value
      })
    });
    document.getElementById('setCurrPwd').value = '';
    document.getElementById('setNewPwd').value = '';
    alertEl.className = 'mb-4 p-3 rounded-lg border bg-success-container border-outline-variant text-on-success-container text-xs';
    alertEl.textContent = data.message;
  } catch (err) {
    alertEl.className = 'mb-4 p-3 rounded-lg border bg-error-container border-outline-variant text-on-error-container text-xs';
    alertEl.textContent = err.message;
  }
}

// =========================================================================
// 3. Admin Portal Workspace
// =========================================================================

async function loadAdminWorkspace() {
  try {
    const data = await apiFetch('/api/platform/admin/overview');
    if (!data.success) return;

    document.getElementById('adminKpiDonors').textContent = data.kpis.activeDonors.toLocaleString();
    document.getElementById('adminKpiCenters').textContent = data.kpis.verifiedCenters;
    document.getElementById('adminKpiFulfilled').textContent = data.kpis.fulfilledRequests.toLocaleString();
    document.getElementById('adminKpiHealth').textContent = data.kpis.nationalStockHealth;

    document.getElementById('adminBloodChart').innerHTML = data.nationalByBloodType.map(b => {
      const color = b.pct < 45 ? 'bg-primary' : b.pct < 70 ? 'bg-warning' : 'bg-success';
      return `
        <div class="flex flex-col items-center h-full justify-end gap-1.5">
          <span class="font-mono text-[10px] font-semibold text-outline">${b.pct}%</span>
          <div class="w-full max-w-[36px] ${color} rounded-t" style="height: ${Math.max(12, b.pct)}%;"></div>
          <span class="font-mono text-xs font-bold text-on-surface">${escapeHtml(b.groupe_sanguin)}</span>
        </div>
      `;
    }).join('');

    document.getElementById('adminRegionalBars').innerHTML = data.regionalHealth.map(r => {
      const color = r.status === 'Critical' ? 'bg-primary' : r.status === 'Low' ? 'bg-warning' : 'bg-success';
      return `
        <div>
          <div class="flex justify-between text-xs font-semibold mb-1">
            <span class="text-on-surface">${escapeHtml(r.region)}</span>
            <span class="font-mono text-on-surface-variant">${r.pct}%</span>
          </div>
          <div class="h-2 bg-surface-container rounded-full overflow-hidden">
            <div class="h-full ${color} rounded-full" style="width: ${r.pct}%;"></div>
          </div>
        </div>
      `;
    }).join('');

    const pendingCenters = data.centers.filter(c => c.status === 'PENDING');
    document.getElementById('adminPendingBadge').textContent = `${pendingCenters.length} Pending`;

    document.getElementById('adminCentersBody').innerHTML = data.centers.map(c => {
      const badge = c.status === 'VERIFIED'
        ? `<span class="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Verified</span>`
        : c.status === 'REJECTED'
        ? `<span class="px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container text-xs font-semibold">Rejected</span>`
        : `<span class="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-xs font-semibold">Pending</span>`;

      const actions = c.status === 'PENDING'
        ? `<div class="inline-flex gap-2">
             <button type="button" onclick="approveCenter(${c.id})" class="px-3 py-1.5 rounded-lg bg-success text-on-success text-xs font-semibold hover:opacity-90 cursor-pointer">Approve</button>
             <button type="button" onclick="openRejectModal(${c.id}, '${escapeHtml(c.name)}')" class="px-3 py-1.5 rounded-lg border border-outline-variant bg-surface text-primary text-xs font-semibold hover:bg-error-container/40 cursor-pointer">Reject with Reason</button>
           </div>`
        : `<span class="text-xs text-outline">${c.rejection_reason ? escapeHtml(c.rejection_reason) : 'Processed'}</span>`;

      return `
        <tr>
          <td class="px-5 py-3.5 font-semibold text-on-surface">${escapeHtml(c.name)}</td>
          <td class="px-5 py-3.5 text-xs text-on-surface-variant">${escapeHtml(c.address)}</td>
          <td class="px-5 py-3.5 text-xs font-mono text-outline">${c.latitude ?? '—'}, ${c.longitude ?? '—'}</td>
          <td class="px-5 py-3.5">${badge}</td>
          <td class="px-5 py-3.5 text-right">${actions}</td>
        </tr>
      `;
    }).join('');

    // Render Audit Logs
    const logs = data.auditLogs || [];
    document.getElementById('adminAuditBody').innerHTML = logs.length === 0
      ? `<div class="px-5 py-6 text-center text-xs text-outline">No audit events recorded yet.</div>`
      : logs.map(l => `
          <div class="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span class="font-mono font-semibold text-primary mr-2">${escapeHtml(l.action)}</span>
              <span class="text-on-surface">${escapeHtml(l.details)}</span>
            </div>
            <div class="text-outline font-mono">${escapeHtml(l.actor_name)} (${escapeHtml(l.actor_role)})</div>
          </div>
        `).join('');

    renderNotifications(pendingCenters.map(c => ({
      title: `Pending Verification: ${c.name}`,
      desc: `${c.ville} · ${c.address}`
    })));
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function approveCenter(centerId) {
  try {
    const data = await apiFetch(`/api/platform/admin/centers/${centerId}/approve`, { method: 'POST' });
    showWorkspaceToast(data.message, 'success');
    await loadAdminWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

function openRejectModal(centerId, name) {
  pendingRejectCenterId = centerId;
  document.getElementById('rejectCenterName').textContent = `Center: ${name}`;
  document.getElementById('rejectReasonInput').value = '';
  showModalEl('rejectCenterModal');
}

async function submitRejectCenter(e) {
  e.preventDefault();
  if (!pendingRejectCenterId) return;
  try {
    const reason = document.getElementById('rejectReasonInput').value.trim();
    const data = await apiFetch(`/api/platform/admin/centers/${pendingRejectCenterId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    closeModal('rejectCenterModal');
    showWorkspaceToast(data.message, 'warn');
    await loadAdminWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

// =========================================================================
// Notifications Popover
// =========================================================================

function renderNotifications(items) {
  const dot = document.getElementById('notifDot');
  const list = document.getElementById('notifList');
  dot.classList.toggle('hidden', !items || items.length === 0);

  if (!items || items.length === 0) {
    list.innerHTML = `<div class="p-4 text-center text-outline">No new notifications.</div>`;
    return;
  }
  list.innerHTML = items.map(i => `
    <div class="p-3 hover:bg-surface-container-low">
      <div class="font-semibold text-on-surface">${escapeHtml(i.title)}</div>
      <div class="text-outline mt-0.5">${escapeHtml(i.desc)}</div>
    </div>
  `).join('');
}

function toggleNotifications() {
  document.getElementById('notifPopover').classList.toggle('hidden');
}

// =========================================================================
// Authentication Modal Controls & Handlers
// =========================================================================

function showModalEl(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('hidden');
  el.classList.add('flex');
  el.style.display = 'flex';
}

function openAuth(tab = 'login', role = 'DONOR') {
  clearAuthAlert();
  showModalEl('authModal');
  document.body.style.overflow = 'hidden';

  switchAuthTab(tab);
  if (tab === 'register') selectRole(role);
}

function closeAuth() {
  closeModal('authModal');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
  el.style.display = 'none';
  document.body.style.overflow = '';
}

function setupModalDismiss() {
  ['authModal', 'createReqModal', 'confirmDrawer', 'rejectCenterModal', 'donorSettingsModal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('click', (e) => { if (e.target === el) closeModal(id); });
    }
  });
  document.addEventListener('click', (e) => {
    const pop = document.getElementById('notifPopover');
    if (pop && !pop.classList.contains('hidden') && !e.target.closest('#notifPopover') && !e.target.closest('button[title="Notifications"]')) {
      pop.classList.add('hidden');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['authModal', 'createReqModal', 'confirmDrawer', 'rejectCenterModal', 'donorSettingsModal'].forEach(closeModal);
      const pop = document.getElementById('notifPopover');
      if (pop) pop.classList.add('hidden');
    }
  });
}

function switchAuthTab(tab) {
  clearAuthAlert();
  document.getElementById('authTabs').classList.remove('hidden');
  document.getElementById('forgotView').classList.add('hidden');

  const isLogin = tab === 'login';
  document.getElementById('tabLogin').className = isLogin
    ? 'py-2 rounded-md text-sm font-semibold cursor-pointer bg-surface text-on-surface shadow-xs'
    : 'py-2 rounded-md text-sm font-semibold cursor-pointer text-on-surface-variant';
  document.getElementById('tabRegister').className = !isLogin
    ? 'py-2 rounded-md text-sm font-semibold cursor-pointer bg-surface text-on-surface shadow-xs'
    : 'py-2 rounded-md text-sm font-semibold cursor-pointer text-on-surface-variant';

  document.getElementById('loginView').classList.toggle('hidden', !isLogin);
  document.getElementById('registerView').classList.toggle('hidden', isLogin);
  if (!isLogin) backToStep1();
  setTimeout(() => document.getElementById(isLogin ? 'loginEmail' : 'regNom')?.focus?.(), 20);
}

function showForgotView() {
  clearAuthAlert();
  document.getElementById('authTabs').classList.add('hidden');
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('registerView').classList.add('hidden');
  document.getElementById('forgotView').classList.remove('hidden');
  document.getElementById('forgotStep1').classList.remove('hidden');
  document.getElementById('forgotStep2').classList.add('hidden');
}

function selectRole(role) {
  selectedRole = role === 'CENTER_AGENT' ? 'CENTER_AGENT' : 'DONOR';
  const isDonor = selectedRole === 'DONOR';

  document.getElementById('roleBtnDonor').className = isDonor
    ? 'p-3 rounded-lg border text-left cursor-pointer border-primary bg-primary-container/40'
    : 'p-3 rounded-lg border text-left cursor-pointer border-outline-variant bg-surface';
  document.getElementById('roleBtnCenter').className = !isDonor
    ? 'p-3 rounded-lg border text-left cursor-pointer border-primary bg-primary-container/40'
    : 'p-3 rounded-lg border text-left cursor-pointer border-outline-variant bg-surface';

  document.getElementById('donorStepIndicator').classList.toggle('hidden', !isDonor);
  document.getElementById('centerFields').classList.toggle('hidden', isDonor);
  document.getElementById('regNextBtn').classList.toggle('hidden', !isDonor);
  document.getElementById('regCenterSubmitBtn').classList.toggle('hidden', isDonor);
  backToStep1();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function goToStep2() {
  clearAuthAlert();
  const nom = document.getElementById('regNom').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const password = document.getElementById('regPassword').value;
  const cndp = document.getElementById('regCndp').checked;

  if (!nom || !email || !password) return showAuthAlert('Full name, email, and password are required.', 'error');
  if (!isValidEmail(email)) return showAuthAlert('Please enter a valid email address.', 'error');
  if (password.length < 8) return showAuthAlert('Password must be at least 8 characters.', 'error');
  if (!cndp) return showAuthAlert('Please accept the privacy policy (Morocco Law 09-08, CNDP).', 'error');

  document.getElementById('regStep1').classList.add('hidden');
  document.getElementById('regStep2').classList.remove('hidden');
}

function backToStep1() {
  document.getElementById('regStep2').classList.add('hidden');
  document.getElementById('regStep1').classList.remove('hidden');
}

async function handleLogin(e) {
  e.preventDefault();
  clearAuthAlert();

  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const rememberMe = document.getElementById('loginRemember').checked;

  if (!email || !password) {
    return showAuthAlert('Please enter your email address and password.', 'error');
  }
  if (!isValidEmail(email)) {
    return showAuthAlert('Please enter a valid email address.', 'error');
  }

  const btn = document.getElementById('loginBtn');
  btn.disabled = true;
  btn.textContent = 'Signing in...';

  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, rememberMe })
    });
    storageSet('bloodlink_token', data.token);
    closeAuth();
    await restoreSession();
  } catch (err) {
    showAuthAlert(err.message || 'Invalid credentials.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
}

async function handleRegister(e) {
  e.preventDefault();
  clearAuthAlert();

  const nom = document.getElementById('regNom').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const telephone = document.getElementById('regTel').value.trim();
  const password = document.getElementById('regPassword').value;
  const cndp_accepted = document.getElementById('regCndp').checked;

  if (!nom || !email || !password) {
    return showAuthAlert('Full name, email, and password are required.', 'error');
  }
  if (!isValidEmail(email)) {
    return showAuthAlert('Please enter a valid email address.', 'error');
  }
  if (password.length < 8) {
    return showAuthAlert('Password must be at least 8 characters.', 'error');
  }
  if (!cndp_accepted) {
    return showAuthAlert('Please accept the privacy policy (Morocco Law 09-08, CNDP).', 'error');
  }

  let payload = {
    nom,
    email,
    telephone,
    password,
    role: selectedRole,
    cndp_accepted
  };

  let submitBtn = null;
  let originalBtnText = '';

  if (selectedRole === 'CENTER_AGENT') {
    const center_name = document.getElementById('regCenterName').value.trim();
    const ville = document.getElementById('regCenterVille').value.trim();
    const adresse = document.getElementById('regCenterAdresse').value.trim();
    if (!center_name || !ville) return showAuthAlert('Center name and city are required.', 'error');
    payload = { ...payload, center_name, ville, adresse };
    submitBtn = document.getElementById('regCenterSubmitBtn');
    originalBtnText = 'Submit Center Registration';
  } else {
    const ville = document.getElementById('regVille').value.trim();
    if (!ville) return showAuthAlert('City is required.', 'error');
    payload = {
      ...payload,
      groupe_sanguin: document.querySelector('input[name="regBlood"]:checked')?.value,
      date_naissance: document.getElementById('regBirth').value || null,
      sexe: document.getElementById('regSexe').value,
      poids: document.getElementById('regPoids').value || null,
      dernier_don: document.getElementById('regDernierDon').value || null,
      ville,
      adresse: document.getElementById('regAdresse').value.trim(),
      rayon_alerte_km: Number(document.querySelector('input[name="regRadius"]:checked')?.value || 10),
      latitude: geoCoords.latitude,
      longitude: geoCoords.longitude
    };
    submitBtn = document.getElementById('regSubmitBtn');
    originalBtnText = 'Complete Registration';
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account...';
  }

  try {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    storageSet('bloodlink_token', data.token);
    closeAuth();
    await restoreSession();
  } catch (err) {
    if (err.code === 'EMAIL_EXISTS') {
      showAuthAlert(`${err.message} `, 'error', () => switchAuthTab('login'), 'Sign In');
    } else {
      showAuthAlert(err.message || 'Registration failed.', 'error');
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  }
}

async function handleForgot(e) {
  e.preventDefault();
  forgotTargetEmail = document.getElementById('forgotEmail').value.trim();
  try {
    const data = await apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: forgotTargetEmail })
    });
    showAuthAlert(`${data.message}${data.demoResetCode ? ` (Test code: ${data.demoResetCode})` : ''}`, 'success');
    document.getElementById('forgotStep1').classList.add('hidden');
    document.getElementById('forgotStep2').classList.remove('hidden');
  } catch (err) {
    showAuthAlert(err.message, 'error');
  }
}

async function handleResetPassword(e) {
  e.preventDefault();
  try {
    const data = await apiFetch('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: forgotTargetEmail,
        code: document.getElementById('resetCode').value.trim(),
        newPassword: document.getElementById('resetNewPwd').value
      })
    });
    switchAuthTab('login');
    document.getElementById('loginEmail').value = forgotTargetEmail;
    showAuthAlert(data.message, 'success');
  } catch (err) {
    showAuthAlert(err.message, 'error');
  }
}

async function handleLogout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch (e) {}
  storageRemove('bloodlink_token');
  currentUser = null;
  ['authModal', 'createReqModal', 'confirmDrawer', 'rejectCenterModal', 'donorSettingsModal'].forEach(closeModal);
  const pop = document.getElementById('notifPopover');
  if (pop) pop.classList.add('hidden');
  showLandingView();
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

// =========================================================================
// Helpers
// =========================================================================

function detectLocation() {
  const status = document.getElementById('geoStatus');
  if (!navigator.geolocation) {
    status.textContent = 'Geolocation not supported. Enter address manually.';
    return;
  }
  status.textContent = 'Detecting location...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      geoCoords.latitude = pos.coords.latitude;
      geoCoords.longitude = pos.coords.longitude;
      status.textContent = 'Location saved (only distance is shared with centers).';
    },
    () => { status.textContent = 'Location declined: enter address manually (UC1 4a).'; },
    { timeout: 6000 }
  );
}

function togglePassword(inputId, btn) {
  const input = document.getElementById(inputId);
  const isPwd = input.type === 'password';
  input.type = isPwd ? 'text' : 'password';
  btn.textContent = isPwd ? 'Hide' : 'Show';
}

function updateStrength(pwd) {
  const fill = document.getElementById('strengthFill');
  const text = document.getElementById('strengthText');
  if (!pwd) { fill.style.width = '0%'; text.textContent = ''; return; }
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  if (score <= 1) { fill.style.width = '30%'; fill.className = 'h-full bg-primary transition-all'; text.textContent = 'Weak'; }
  else if (score <= 2) { fill.style.width = '65%'; fill.className = 'h-full bg-warning transition-all'; text.textContent = 'Fair'; }
  else { fill.style.width = '100%'; fill.className = 'h-full bg-success transition-all'; text.textContent = 'Strong'; }
}

function fillDemo(email, password) {
  document.getElementById('loginEmail').value = email;
  document.getElementById('loginPassword').value = password;
}

function showAuthAlert(message, type, actionFn = null, actionLabel = '') {
  const el = document.getElementById('authAlert');
  el.className = type === 'success'
    ? 'mb-4 p-3 rounded-lg border bg-success-container border-outline-variant text-on-success-container text-sm'
    : 'mb-4 p-3 rounded-lg border bg-error-container border-outline-variant text-on-error-container text-sm';
  el.textContent = message;
  if (actionFn && actionLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'font-semibold underline ml-1 cursor-pointer';
    btn.textContent = actionLabel;
    btn.onclick = actionFn;
    el.appendChild(btn);
  }
}

function clearAuthAlert() {
  const el = document.getElementById('authAlert');
  el.className = 'hidden';
  el.textContent = '';
}

function showWorkspaceToast(message, type = 'success') {
  const el = document.getElementById('workspaceToast');
  el.className = type === 'error'
    ? 'p-3.5 rounded-lg border bg-error-container border-outline-variant text-on-error-container text-sm font-medium'
    : type === 'warn'
    ? 'p-3.5 rounded-lg border bg-warning-container border-outline-variant text-on-warning-container text-sm font-medium'
    : 'p-3.5 rounded-lg border bg-success-container border-outline-variant text-on-success-container text-sm font-medium';
  el.textContent = message;
  setTimeout(() => { el.className = 'hidden'; }, 5000);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

window.openAuth = openAuth;
window.closeAuth = closeAuth;
window.closeModal = closeModal;
window.switchAuthTab = switchAuthTab;
window.selectRole = selectRole;
window.handleLogout = handleLogout;

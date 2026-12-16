let currentUser = null;
let selectedRole = 'DONOR';
let geoCoords = { latitude: null, longitude: null };
let forgotTargetEmail = '';
let centerRequestsCache = [];
let pendingRejectCenterId = null;
let publicOverviewCache = null;
let communityMineCache = [];
let communityFeedScope = 'all';
let roleNotifsCache = [];
let communityNotifsCache = [];
let serverNotifsCache = [];
let serverUnread = 0;
let donorDataCache = null;
let centersCache = [];
let centersMap = null;
let appConfig = null;
let checkinDonorCache = null;

document.addEventListener('DOMContentLoaded', () => {
  setupModalDismiss();
  loadPublicOverview();
  loadAppConfig();
  registerServiceWorker();
  restoreSession();
  const ref = new URLSearchParams(window.location.search).get('ref');
  if (ref) {
    storageSet('bloodlink_ref', ref.toUpperCase());
    setTimeout(() => { if (!currentUser) openAuth('register', 'DONOR'); }, 600);
  }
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
  roleNotifsCache = [];
  communityNotifsCache = [];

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

  // Community requests: same level for every role (anyone can ask, anyone compatible can answer)
  appendCommunityNav();
  document.getElementById('communityWorkspace').classList.remove('hidden');
  await loadCommunityWorkspace();
  await loadServerNotifications();
  refreshPushUI();
}

async function refreshActiveWorkspace() {
  if (!currentUser) return;
  if (currentUser.role === 'CENTER_AGENT') await loadCenterWorkspace();
  else if (currentUser.role === 'ADMIN') await loadAdminWorkspace();
  else await loadDonorWorkspace();
  await loadCommunityWorkspace();
  await loadServerNotifications();
  refreshPushUI();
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
            ${forecastLine(s.forecast)}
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

    renderCenterAppointments(data.appointments || []);
    renderCenterCommunity(data.communityRequests || []);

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
  let dispatched_to = '';
  if (delta < 0) {
    const answer = window.prompt(`Removing 1 ${groupe_sanguin} bag. Sent to which hospital? (optional: donors will be told their blood was used)`, '');
    if (answer === null) return;
    dispatched_to = answer.trim();
  }
  try {
    const data = await apiFetch('/api/platform/center/stock/adjust', {
      method: 'POST',
      body: JSON.stringify({ groupe_sanguin, delta, dispatched_to })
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
                  <span class="font-mono font-semibold text-on-surface">${a.distance_km !== null && a.distance_km !== undefined ? `${a.distance_km} km away` : a.nearby ? 'In your city' : escapeHtml(a.center_ville)}</span>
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
              <div class="text-xs text-outline font-mono">${escapeHtml(h.date_don)} · Whole blood (${h.volume_ml} ml)${h.community_patient ? ` · for ${escapeHtml(h.community_patient)}` : ''}</div>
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

    donorDataCache = data;
    renderDonorExtras(data);

    const notifs = (data.alerts || []).filter(a => !a.my_response).map(a => ({
      title: `${a.groupe_sanguin} Needed at ${a.center_name}`,
      desc: `${a.center_ville} · Deadline: ${a.date_limite}`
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
    const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
    document.getElementById('adminKpiDonorsNote').textContent = `${data.kpis.newDonors30d.toLocaleString()} new in the last 30 days`;
    document.getElementById('adminKpiCentersNote').textContent =
      `In ${plural(data.kpis.coveredCities, 'city', 'cities')} · ${data.kpis.pendingCenters} pending`;
    document.getElementById('adminKpiFulfilledNote').textContent = plural(data.kpis.confirmedDonations, 'confirmed donation', 'confirmed donations');
    document.getElementById('adminKpiHealthNote').textContent = `About ${data.kpis.stockDays} days of the 7-day target`;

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

    await loadModerationQueue();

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
  roleNotifsCache = items || [];
  repaintNotifications();
}

function repaintNotifications() {
  const server = serverNotifsCache.map(n => ({ title: n.title, desc: n.body, unread: !n.read_at }));
  paintNotifications([...server, ...roleNotifsCache, ...communityNotifsCache]);
  document.getElementById('notifDot').classList.toggle('hidden', serverUnread === 0 && roleNotifsCache.length + communityNotifsCache.length === 0);
}

function paintNotifications(items) {
  const dot = document.getElementById('notifDot');
  const list = document.getElementById('notifList');
  dot.classList.toggle('hidden', !items || items.length === 0);

  if (!items || items.length === 0) {
    list.innerHTML = `<div class="p-4 text-center text-outline">No new notifications.</div>`;
    return;
  }
  list.innerHTML = items.map(i => `
    <div class="p-3 hover:bg-surface-container-low ${i.unread ? 'bg-primary-container/30' : ''}">
      <div class="font-semibold text-on-surface">${escapeHtml(i.title)}</div>
      <div class="text-outline mt-0.5">${escapeHtml(i.desc)}</div>
    </div>
  `).join('');
}

function toggleNotifications() {
  const pop = document.getElementById('notifPopover');
  pop.classList.toggle('hidden');
  if (!pop.classList.contains('hidden') && serverUnread > 0) {
    apiFetch('/api/platform/notifications/read', { method: 'POST' })
      .then(() => { serverUnread = 0; })
      .catch(() => {});
  }
}

async function loadServerNotifications() {
  try {
    const data = await apiFetch('/api/platform/notifications');
    serverNotifsCache = data.items || [];
    serverUnread = data.unread || 0;
    repaintNotifications();
  } catch {
    // notifications are best-effort
  }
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
  ['authModal', 'createReqModal', 'confirmDrawer', 'rejectCenterModal', 'donorSettingsModal', 'communityReqModal', 'communityDonorsDrawer', 'precheckModal'].forEach(id => {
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
      ['authModal', 'createReqModal', 'confirmDrawer', 'rejectCenterModal', 'donorSettingsModal', 'communityReqModal', 'communityDonorsDrawer', 'precheckModal'].forEach(closeModal);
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
    cndp_accepted,
    ref_code: storageGet('bloodlink_ref') || ''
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
  await disablePushOnLogout();
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch (e) {}
  storageRemove('bloodlink_token');
  currentUser = null;
  document.getElementById('communityWorkspace').classList.add('hidden');
  ['authModal', 'createReqModal', 'confirmDrawer', 'rejectCenterModal', 'donorSettingsModal', 'communityReqModal', 'communityDonorsDrawer', 'precheckModal'].forEach(closeModal);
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

// =========================================================================
// 4. Community Blood Requests (peer-to-peer, same level for every role)
// =========================================================================

const RELATION_LABELS = { SELF: 'Myself', FAMILY: 'Family member', FRIEND: 'Friend', OTHER: 'Other' };

const COMMUNITY_STATUS = {
  OUVERTE: ['Open', 'bg-warning-container text-on-warning-container'],
  COUVERTE: ['Covered', 'bg-success-container text-on-success-container'],
  ANNULEE: ['Cancelled', 'bg-surface-container text-outline'],
  EXPIREE: ['Expired', 'bg-surface-container text-outline'],
  SUSPENDUE: ['Suspended', 'bg-error-container text-on-error-container']
};

function appendCommunityNav() {
  const nav = document.getElementById('sidebarNav');
  if (!nav || nav.querySelector('[data-community-nav]')) return;
  nav.insertAdjacentHTML('beforeend', `
    <div data-community-nav class="pt-3 mt-3 border-t border-outline-variant">
      <div class="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-outline">Community</div>
      <a href="#communityFeedList" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
        <span class="material-symbols-outlined text-[19px]">diversity_1</span><span>Community Requests</span>
      </a>
      <button type="button" onclick="openCommunityRequestModal()" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium cursor-pointer">
        <span class="material-symbols-outlined text-[19px]">volunteer_activism</span><span>I Need Blood</span>
      </button>
      <a href="#communityMineList" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low text-sm font-medium">
        <span class="material-symbols-outlined text-[19px]">assignment_ind</span><span>My Requests</span>
      </a>
    </div>
  `);
}

function formatDeadline(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString([], { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function urgencyBadgeCls(urgence) {
  return urgence === 'Critical'
    ? 'bg-error-container text-on-error-container'
    : urgence === 'High'
    ? 'bg-warning-container text-on-warning-container'
    : 'bg-surface-container text-on-surface-variant';
}

async function loadCommunityWorkspace() {
  if (!currentUser) return;
  try {
    const [feedData, mineData] = await Promise.all([
      apiFetch(`/api/community/feed?scope=${communityFeedScope}`),
      apiFetch('/api/community/mine')
    ]);
    renderCommunityFeed(feedData.feed || []);
    communityMineCache = mineData.requests || [];
    renderCommunityMine(communityMineCache);

    communityNotifsCache = (feedData.feed || [])
      .filter(r => r.compatible && r.nearby && !r.my_response)
      .map(r => ({
        title: `Community: ${r.groupe_sanguin} needed for ${r.patient_name}`,
        desc: `${r.hospital_name}, ${r.ville} · Deadline: ${formatDeadline(r.date_limite)}`
      }));
    repaintNotifications();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

function setCommunityScope(scope) {
  communityFeedScope = scope;
  document.querySelectorAll('.community-scope-pill').forEach(btn => {
    const active = btn.dataset.scope === scope;
    btn.className = active
      ? 'community-scope-pill px-3 py-1 rounded text-xs font-semibold cursor-pointer bg-surface text-on-surface shadow-xs'
      : 'community-scope-pill px-3 py-1 rounded text-xs font-semibold cursor-pointer text-on-surface-variant';
  });
  loadCommunityWorkspace();
}

function renderCommunityFeed(feed) {
  document.getElementById('communityFeedCount').textContent = `${feed.length} open`;
  const wrap = document.getElementById('communityFeedList');
  if (feed.length === 0) {
    wrap.innerHTML = `<div class="bg-surface border border-outline-variant rounded-xl p-6 text-center text-sm text-outline">No open community requests${communityFeedScope === 'compatible' ? ' matching your blood type' : ''} right now.</div>`;
    return;
  }

  wrap.innerHTML = feed.map(r => {
    const progressPct = Math.min(100, Math.round((r.donatedCount / Math.max(1, r.unites_demandees)) * 100));
    const where = r.distance_km !== null && r.distance_km !== undefined
      ? `${r.distance_km} km away`
      : r.nearby ? `In your city` : escapeHtml(r.ville);

    let actionArea;
    if (r.my_response === 'ACCEPTED') {
      actionArea = `<div class="text-right">
          <span class="px-3 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Accepted · Go to ${escapeHtml(r.center_name || '')} · Family: ${escapeHtml(r.contact_phone)}</span>
          <button type="button" onclick="respondCommunity(${r.id}, 'DECLINED')" class="block ml-auto mt-1.5 text-[11px] text-outline hover:underline cursor-pointer">I can no longer come</button>
        </div>`;
    } else if (r.my_response === 'ARRIVED') {
      actionArea = `<span class="px-3 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Arrived · waiting for the center</span>`;
    } else if (r.my_response === 'DONATED') {
      actionArea = `<span class="px-3 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Donation recorded — thank you!</span>`;
    } else if (r.my_response === 'DECLINED') {
      actionArea = `<button type="button" onclick="respondCommunity(${r.id}, 'ACCEPTED')" class="px-3 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-on-surface-variant hover:bg-surface-container-low cursor-pointer">Declined · Change answer</button>`;
    } else if (r.compatible) {
      actionArea = `<div class="flex items-center gap-2 shrink-0">
          <button type="button" onclick="respondCommunity(${r.id}, 'DECLINED')" class="px-4 py-2 rounded-lg border border-outline-variant bg-surface text-on-surface text-xs font-semibold hover:bg-surface-container-low cursor-pointer">Decline</button>
          <button type="button" onclick="respondCommunity(${r.id}, 'ACCEPTED')" class="px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:opacity-90 cursor-pointer">I Can Donate</button>
        </div>`;
    } else {
      actionArea = `<button type="button" onclick="shareCommunityRequest(${r.id}, '${escapeHtml(r.groupe_sanguin)}', '${escapeHtml(r.ville)}')" class="px-4 py-2 rounded-lg border border-outline-variant bg-surface text-on-surface text-xs font-semibold hover:bg-surface-container-low cursor-pointer inline-flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[16px]">share</span> Not compatible · Share
        </button>`;
    }

    return `
      <div class="bg-surface border border-outline-variant rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="flex items-start gap-4 min-w-0">
          <div class="w-12 h-12 rounded-xl ${r.compatible ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant'} font-mono text-lg font-bold flex items-center justify-center shrink-0">${escapeHtml(r.groupe_sanguin)}</div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-bold text-on-surface">${escapeHtml(r.patient_name)}</h3>
              <span class="px-2 py-0.5 rounded-full ${urgencyBadgeCls(r.urgence)} text-[11px] font-semibold">${escapeHtml(r.urgence)}</span>
              ${verifiedBadge(r)}
              ${r.compatible ? `<span class="px-2 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-semibold">Compatible with you</span>` : ''}
            </div>
            <div class="text-xs text-on-surface-variant mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
              <span>Patient at <span class="font-semibold text-on-surface">${escapeHtml(r.hospital_name)}</span></span>
              <span>· Donate at <span class="font-semibold text-on-surface">${escapeHtml(r.center_name || r.ville)}</span></span>
              <span class="font-mono">· ${where}</span>
              <span>· Deadline: ${escapeHtml(formatDeadline(r.date_limite))}</span>
              <span>· Posted by ${escapeHtml(r.requester_name)}</span>
            </div>
            ${r.notes ? `<p class="text-xs text-outline mt-1.5">${escapeHtml(r.notes)}</p>` : ''}
            <div class="flex items-center gap-2 mt-2 max-w-xs">
              <div class="h-1.5 flex-1 bg-surface-container rounded-full overflow-hidden">
                <div class="h-full bg-success rounded-full" style="width: ${progressPct}%;"></div>
              </div>
              <span class="text-[11px] text-outline tabular-nums whitespace-nowrap">${r.donatedCount}/${r.unites_demandees} confirmed by center · ${r.acceptedCount} coming</span>
            </div>
            <div class="mt-1.5 flex gap-3 text-[11px] text-outline">
              <button type="button" onclick="reportCommunityRequest(${r.id}, 'FAKE')" class="hover:text-primary hover:underline cursor-pointer">Report as fake</button>
              <button type="button" onclick="reportCommunityRequest(${r.id}, 'MONEY')" class="hover:text-primary hover:underline cursor-pointer">Asks for money</button>
            </div>
          </div>
        </div>
        ${actionArea}
      </div>
    `;
  }).join('');
}

function renderCommunityMine(list) {
  document.getElementById('communityMineCount').textContent = `${list.filter(r => r.statut === 'OUVERTE').length} open`;
  const wrap = document.getElementById('communityMineList');
  if (list.length === 0) {
    wrap.innerHTML = `<div class="py-6 text-center text-sm text-outline">You have not published any request. Need blood for yourself or a relative? Click <strong>I Need Blood</strong>.</div>`;
    return;
  }

  wrap.innerHTML = list.map(r => {
    const [label, cls] = COMMUNITY_STATUS[r.statut] || [r.statut, 'bg-surface-container text-outline'];
    const isOpen = r.statut === 'OUVERTE';
    const actions = isOpen
      ? `${r.verified_at ? `<div class="mt-2">${verifiedBadge(r)}</div>` : `<div class="text-[11px] text-outline mt-2">Not verified yet: the center can confirm your patient to add a "Verified" badge (donors trust it more).</div>`}
         <div class="flex flex-wrap gap-2 mt-3">
           <button type="button" onclick="openCommunityDonorsDrawer(${r.id})" class="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary text-xs font-semibold hover:opacity-90 cursor-pointer">Donors (${r.acceptedCount + r.donatedCount})</button>
           <button type="button" onclick="closeCommunityRequest(${r.id}, 'FULFILLED')" class="px-3 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container-low cursor-pointer">Mark Covered</button>
           <button type="button" onclick="closeCommunityRequest(${r.id}, 'CANCELLED')" class="px-3 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-outline hover:bg-surface-container-low cursor-pointer">Cancel</button>
         </div>`
      : r.closed_reason ? `<div class="text-[11px] text-outline mt-2">${escapeHtml(r.closed_reason)}</div>` : '';

    return `
      <div class="py-3.5">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-3">
            <span class="px-2 py-0.5 rounded bg-primary-container text-on-primary-container font-mono text-xs font-bold">${escapeHtml(r.groupe_sanguin)}</span>
            <div>
              <div class="text-sm font-semibold text-on-surface">${escapeHtml(r.patient_name)} <span class="text-xs font-normal text-outline">(${escapeHtml(RELATION_LABELS[r.relation] || r.relation)})</span></div>
              <div class="text-xs text-outline font-mono">${escapeHtml(r.hospital_name)} · ${escapeHtml(formatDeadline(r.date_limite))}</div>
              <div class="text-xs text-outline">Donors go to ${escapeHtml(r.center_name || r.ville)}</div>
              <div class="text-xs text-on-surface-variant mt-0.5 tabular-nums">${r.notified_count} donors alerted · ${r.acceptedCount} coming · ${r.donatedCount}/${r.unites_demandees} confirmed by center</div>
            </div>
          </div>
          <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 ${cls}">${label}</span>
        </div>
        ${actions}
      </div>
    `;
  }).join('');
}

function openCommunityRequestModal() {
  if (!currentUser) return;
  const alertEl = document.getElementById('communityReqAlert');
  alertEl.className = 'hidden';
  document.getElementById('commPatient').value = '';
  document.getElementById('commRelation').value = 'FAMILY';
  document.getElementById('commBloodGroup').value = 'O-';
  document.getElementById('commUnits').value = 2;
  document.getElementById('commUrgency').value = 'High';
  document.getElementById('commHospital').value = '';
  fillCenterSelect('commCenter', currentUser.ville);
  document.getElementById('commPhone').value = currentUser.telephone || '';
  document.getElementById('commNotes').value = '';
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  const pad = n => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const deadline = document.getElementById('commDeadline');
  deadline.value = local;
  deadline.min = local.slice(0, 11) + '00:00';
  showModalEl('communityReqModal');
}

function onCommunityRelationChange(value) {
  if (value === 'SELF' && currentUser) {
    if (currentUser.role !== 'DONOR') return;
    document.getElementById('commPatient').value = currentUser.nom || '';
    if (currentUser.groupe_sanguin) document.getElementById('commBloodGroup').value = currentUser.groupe_sanguin;
  }
}

async function submitCommunityRequest(e) {
  e.preventDefault();
  const alertEl = document.getElementById('communityReqAlert');
  try {
    const data = await apiFetch('/api/community', {
      method: 'POST',
      body: JSON.stringify({
        patient_name: document.getElementById('commPatient').value.trim(),
        relation: document.getElementById('commRelation').value,
        groupe_sanguin: document.getElementById('commBloodGroup').value,
        unites_demandees: document.getElementById('commUnits').value,
        urgence: document.getElementById('commUrgency').value,
        hospital_name: document.getElementById('commHospital').value.trim(),
        center_id: document.getElementById('commCenter').value,
        contact_phone: document.getElementById('commPhone').value.trim(),
        date_limite: document.getElementById('commDeadline').value,
        notes: document.getElementById('commNotes').value.trim()
      })
    });
    closeModal('communityReqModal');
    showWorkspaceToast(data.message, 'success');
    await loadCommunityWorkspace();
    document.getElementById('communityMineList').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (err) {
    alertEl.className = 'mb-4 p-3 rounded-lg border bg-error-container border-outline-variant text-on-error-container text-xs';
    alertEl.textContent = err.message;
  }
}

async function respondCommunity(requestId, action) {
  try {
    const data = await apiFetch(`/api/community/${requestId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action })
    });
    showWorkspaceToast(data.message, action === 'ACCEPTED' ? 'success' : 'warn');
    await loadCommunityWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function closeCommunityRequest(requestId, reason) {
  const question = reason === 'FULFILLED'
    ? 'Mark this request as covered? Donors will stop seeing it.'
    : 'Cancel this request? Donors will stop seeing it.';
  if (!window.confirm(question)) return;
  try {
    const data = await apiFetch(`/api/community/${requestId}/close`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    showWorkspaceToast(data.message, 'success');
    await loadCommunityWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function reportCommunityRequest(requestId, reason = 'FAKE') {
  const question = reason === 'MONEY'
    ? 'Report this request for asking money? Blood donation is free (Law 03-94): it will be suspended immediately for review.'
    : 'Report this request as fake? After several reports it is suspended.';
  if (!window.confirm(question)) return;
  try {
    const data = await apiFetch(`/api/community/${requestId}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    showWorkspaceToast(data.message, 'warn');
    await loadCommunityWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function shareCommunityRequest(requestId, bloodType, ville) {
  const text = `Urgent: ${bloodType} blood needed in ${ville}. Compatible donors, please help via BloodLink.`;
  const url = `${window.location.origin}/?community=${requestId}`;
  try {
    if (navigator.share) {
      await navigator.share({ title: 'BloodLink — blood needed', text, url });
    } else {
      await navigator.clipboard.writeText(`${text} ${url}`);
      showWorkspaceToast('Share message copied to clipboard.', 'success');
    }
  } catch {
    // user cancelled the share sheet
  }
}

function openCommunityDonorsDrawer(requestId) {
  const reqItem = communityMineCache.find(r => r.id === requestId);
  if (!reqItem) return;

  document.getElementById('communityDrawerSubtitle').textContent =
    `${reqItem.groupe_sanguin} for ${reqItem.patient_name} · ${reqItem.donatedCount}/${reqItem.unites_demandees} donated`;
  const list = document.getElementById('communityDrawerList');

  if (!reqItem.donors || reqItem.donors.length === 0) {
    list.innerHTML = `<div class="p-6 text-center text-sm text-outline bg-surface-container-low rounded-xl border border-outline-variant">No donor has accepted yet. ${reqItem.notified_count} compatible donors were alerted — share the request to reach more people.</div>`;
  } else {
    list.innerHTML = reqItem.donors.map(d => `
      <div class="p-4 rounded-xl border border-outline-variant bg-surface-container-low">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-sm font-bold text-on-surface">${escapeHtml(d.nom)}</div>
            <div class="text-xs text-outline font-mono">${escapeHtml(d.ville || '')} · ${escapeHtml(d.telephone || 'no phone')}</div>
          </div>
          <span class="px-2 py-0.5 rounded bg-primary-container text-on-primary-container font-mono text-xs font-bold">${escapeHtml(d.groupe_sanguin)}</span>
        </div>
        ${d.statut === 'DONATED'
          ? `<div class="mt-2"><span class="px-2.5 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Donation confirmed by the center</span></div>`
          : d.statut === 'ARRIVED'
          ? `<div class="mt-2"><span class="px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container text-xs font-semibold">Arrived · medical check at the center</span></div>`
          : d.statut === 'INELIGIBLE'
          ? `<div class="mt-2"><span class="px-2.5 py-1 rounded-full bg-surface-container text-outline text-xs font-semibold">Could not donate today (medical decision)</span></div>`
          : `<button type="button" onclick="markCommunityArrived(${reqItem.id}, ${d.response_id})" class="w-full mt-3 py-2 rounded-lg bg-secondary text-on-secondary text-xs font-semibold hover:opacity-90 cursor-pointer">This donor arrived at the center</button>`}
      </div>
    `).join('');
  }

  showModalEl('communityDonorsDrawer');
}

async function markCommunityArrived(requestId, responseId) {
  try {
    const data = await apiFetch(`/api/community/${requestId}/responses/${responseId}/arrived`, { method: 'POST' });
    showWorkspaceToast(data.message, 'success');
    await loadCommunityWorkspace();
    if (communityMineCache.find(r => r.id === requestId && r.statut === 'OUVERTE')) {
      openCommunityDonorsDrawer(requestId);
    } else {
      closeModal('communityDonorsDrawer');
    }
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

// =========================================================================
// 5. v2 features — medical compliance, appointments, sharing, check-in, moderation
// =========================================================================

async function loadAppConfig() {
  try {
    appConfig = await apiFetch('/api/platform/public/config');
    const footer = document.getElementById('appLegalFooter');
    if (footer && appConfig.legalNotices) {
      footer.innerHTML = appConfig.legalNotices.map(n => `<div>• ${escapeHtml(n)}</div>`).join('') +
        `<div class="mt-1">Data protected under Law 09-08 (CNDP). Eligibility rules: ${appConfig.rules.intervalDays.M} days between donations for men, ${appConfig.rules.intervalDays.F} for women; max ${appConfig.rules.maxPerYear.M}/${appConfig.rules.maxPerYear.F} per year.</div>`;
    }
  } catch {
    // footer stays empty offline
  }
}

async function loadCenters() {
  if (centersCache.length) return centersCache;
  try {
    const data = await apiFetch('/api/community/centers');
    centersCache = data.centers || [];
  } catch {
    centersCache = [];
  }
  return centersCache;
}

async function fillCenterSelect(selectId, preferredCity = '') {
  const centers = await loadCenters();
  const select = document.getElementById(selectId);
  if (!select) return;
  const keep = select.value;
  select.innerHTML = centers.map(c => `<option value="${c.id}">${escapeHtml(c.name)} — ${escapeHtml(c.ville)}</option>`).join('');
  const pref = centers.find(c => String(c.id) === keep)
    || centers.find(c => preferredCity && c.ville.toLowerCase() === preferredCity.toLowerCase());
  if (pref) select.value = pref.id;
}

function localDateInput(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---------------- Donor extras ----------------

function renderDonorExtras(data) {
  if (data.legalNotices && data.legalNotices.length) {
    document.getElementById('donorLegalNotice').textContent = data.legalNotices.slice(0, 2).join(' ');
  }

  // Eligibility card: sex-specific rule + yearly count (M-01)
  const e = data.eligibility;
  if (e && e.intervalDays) {
    const extra = ` · Rule: ${e.intervalDays} days between donations, max ${e.maxPerYear}/year (${e.donationsLast12Months ?? 0} in the last 12 months).`;
    const desc = document.getElementById('donorEligDesc');
    if (!desc.textContent.includes('Rule:')) desc.textContent += extra;
  }

  // Pre-check (F-03)
  const pc = data.precheck || {};
  const pcEl = document.getElementById('donorPrecheckStatus');
  if (!pc.done) {
    pcEl.innerHTML = `<span class="text-outline">Not answered yet.</span>`;
  } else if (!pc.valid) {
    pcEl.innerHTML = `<span class="text-outline">Last answered ${escapeHtml(new Date(pc.at).toLocaleDateString())} — please answer again before your next donation.</span>`;
  } else if (pc.result === 'GO') {
    pcEl.innerHTML = `<span class="px-2.5 py-1 rounded-full bg-success-container text-on-success-container text-xs font-semibold">Ready to go</span><div class="text-xs text-outline mt-2">No contra-indication declared. Final decision by the physician.</div>`;
  } else {
    pcEl.innerHTML = `<span class="px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container text-xs font-semibold">Call the center first</span>
      <ul class="text-xs text-on-surface-variant mt-2 list-disc pl-4">${pc.flags.map(f => `<li>${escapeHtml(f.label)} <span class="text-outline">(${escapeHtml(f.delay)})</span></li>`).join('')}</ul>`;
  }

  // Appointments (F-02)
  document.getElementById('donorNextEligible').textContent = e && e.nextEligibleDate && e.daysRemaining > 0
    ? `Bookable from ${e.nextEligibleDate}`
    : 'You can book now';
  const current = (data.appointments || [])[0];
  document.getElementById('donorAppointmentCurrent').innerHTML = current
    ? `<div class="p-3 rounded-lg bg-success-container text-on-success-container text-xs flex flex-wrap items-center justify-between gap-2">
         <span><strong>${escapeHtml(current.slot_date)} at ${escapeHtml(current.slot_time)}</strong> · ${escapeHtml(current.center_name)}, ${escapeHtml(current.center_address)}</span>
         <button type="button" onclick="cancelAppointment(${current.id})" class="px-2.5 py-1 rounded border border-outline-variant bg-surface text-on-surface font-semibold cursor-pointer">Cancel</button>
       </div>`
    : '';
  const dateInput = document.getElementById('apptDate');
  const today = localDateInput();
  const minDate = e && e.daysRemaining > 0 && e.nextEligibleDate > today ? e.nextEligibleDate : today;
  dateInput.min = minDate;
  dateInput.max = localDateInput(30);
  if (!dateInput.value || dateInput.value < minDate) dateInput.value = minDate <= localDateInput(30) ? minDate : '';
  fillCenterSelect('apptCenter', currentUser.ville).then(() => { loadSlots(); renderCentersMap(); });

  // Impact stats (S-01)
  const st = data.stats || {};
  const tiles = [
    ['Donations', st.totalDonations ?? 0, 'water_drop'],
    ['Litres given', `${st.totalLiters ?? 0} L`, 'science'],
    ['Lives helped (up to)', st.livesHelped ?? 0, 'favorite'],
    ['On-time streak', st.onTimeStreak ?? 0, 'local_fire_department']
  ];
  document.getElementById('donorImpactStats').innerHTML = tiles.map(([label, value, icon]) => `
    <div class="p-3 rounded-xl border border-outline-variant bg-surface-container-low">
      <div class="flex items-center gap-1.5 text-[11px] text-outline"><span class="material-symbols-outlined text-[15px]">${icon}</span>${label}</div>
      <div class="font-display text-xl font-extrabold text-on-surface tabular-nums mt-0.5">${escapeHtml(value)}</div>
    </div>`).join('');

  // Share prefs (S-03): hidden by default
  const prefs = (data.user && data.user.share_prefs) || {};
  document.getElementById('shareShowName').checked = Boolean(prefs.showName);
  document.getElementById('shareShowBloodType').checked = Boolean(prefs.showBloodType);
  document.getElementById('shareShowCity').checked = Boolean(prefs.showCity);
  document.getElementById('shareShowCenter').checked = Boolean(prefs.showCenter);

  // Donor card + referral (F-05, S-04)
  const ref = data.referral || {};
  document.getElementById('donorCode').textContent = ref.code || '—';
  drawQrInto(document.getElementById('donorQr'), ref.code || '', 80);
  document.getElementById('donorReferralStats').innerHTML =
    `<strong>${ref.invited || 0}</strong> friend(s) joined with your link · <strong>${ref.donated || 0}</strong> already donated`;

  // Blood journey (F-01)
  const journey = data.journey || [];
  document.getElementById('donorJourneyList').innerHTML = journey.length === 0
    ? `<div class="text-outline">When a bag from your donation leaves the center for a hospital, you will see it here.</div>`
    : journey.map(j => `
        <div class="p-2.5 rounded-lg border border-outline-variant bg-surface flex items-start gap-2">
          <span class="material-symbols-outlined text-[16px] text-primary">local_shipping</span>
          <div><div class="font-semibold text-on-surface">${escapeHtml(j.dispatched_to)}</div>
          <div class="text-outline font-mono">Donated ${escapeHtml(j.date_don)} · sent ${escapeHtml(j.dispatched_at || '')}</div></div>
        </div>`).join('');

  generateShareCard(lastShareMode, true);
}

// ---------------- Pre-check modal ----------------

function openPrecheckModal() {
  const qs = (donorDataCache && donorDataCache.precheckQuestions) || [];
  document.getElementById('precheckQuestions').innerHTML = qs
    .filter(q => !(q.id === 'pregnancy' && currentUser && currentUser.sexe === 'M'))
    .map(q => `
      <label class="flex items-start gap-2.5 p-2.5 rounded-lg border border-outline-variant text-sm cursor-pointer hover:bg-surface-container-low">
        <input type="checkbox" data-q="${q.id}" class="mt-0.5 rounded border-outline-variant text-primary">
        <span>${escapeHtml(q.label)}</span>
      </label>`).join('');
  showModalEl('precheckModal');
}

async function submitPrecheck(e) {
  e.preventDefault();
  const answers = {};
  document.querySelectorAll('#precheckQuestions input[data-q]').forEach(i => { answers[i.dataset.q] = i.checked; });
  try {
    const data = await apiFetch('/api/platform/donor/precheck', { method: 'POST', body: JSON.stringify({ answers }) });
    closeModal('precheckModal');
    showWorkspaceToast(data.message, data.result === 'GO' ? 'success' : 'warn');
    await loadDonorWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

// ---------------- Appointments + map ----------------

async function loadSlots() {
  const centerId = document.getElementById('apptCenter').value;
  const date = document.getElementById('apptDate').value;
  const wrap = document.getElementById('apptSlots');
  if (!centerId || !date) {
    const next = donorDataCache && donorDataCache.eligibility && donorDataCache.eligibility.nextEligibleDate;
    wrap.innerHTML = `<div class="col-span-4 text-xs text-outline">${next ? `Booking opens 30 days before ${escapeHtml(next)}, when your recovery period ends.` : 'Choose a center and a date.'}</div>`;
    return;
  }
  try {
    const data = await apiFetch(`/api/platform/donor/centers/${centerId}/slots?date=${encodeURIComponent(date)}`);
    wrap.innerHTML = data.slots.map(sl => sl.available
      ? `<button type="button" onclick="bookSlot('${sl.time}')" title="${sl.left} place(s) left" class="py-1.5 rounded border border-outline-variant bg-surface text-xs font-mono font-semibold hover:bg-primary hover:text-on-primary cursor-pointer">${sl.time}</button>`
      : `<span class="py-1.5 rounded border border-dashed border-outline-variant text-xs font-mono text-outline text-center line-through">${sl.time}</span>`
    ).join('');
  } catch (err) {
    wrap.innerHTML = `<div class="col-span-4 text-xs text-outline">${escapeHtml(err.message)}</div>`;
  }
}

async function bookSlot(time) {
  const center_id = document.getElementById('apptCenter').value;
  const slot_date = document.getElementById('apptDate').value;
  if (!window.confirm(`Book ${slot_date} at ${time}?`)) return;
  try {
    const data = await apiFetch('/api/platform/donor/appointments', {
      method: 'POST',
      body: JSON.stringify({ center_id, slot_date, slot_time: time })
    });
    showWorkspaceToast(data.message, 'success');
    await loadDonorWorkspace();
    await loadServerNotifications();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function cancelAppointment(id) {
  if (!window.confirm('Cancel this appointment?')) return;
  try {
    const data = await apiFetch(`/api/platform/donor/appointments/${id}/cancel`, { method: 'POST' });
    showWorkspaceToast(data.message, 'warn');
    await loadDonorWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

function renderCentersMap() {
  const el = document.getElementById('centersMap');
  if (!el) return;
  const withGps = centersCache.filter(c => c.latitude && c.longitude);
  if (!window.L) {
    el.innerHTML = `<div class="p-3 space-y-1 w-full">${centersCache.map(c => `<div><strong>${escapeHtml(c.name)}</strong> · ${escapeHtml(c.address)}</div>`).join('')}</div>`;
    return;
  }
  if (!centersMap) {
    el.innerHTML = '';
    centersMap = window.L.map(el, { scrollWheelZoom: false }).setView([33.0, -6.8], 5);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap'
    }).addTo(centersMap);
    withGps.forEach(c => {
      window.L.marker([c.latitude, c.longitude]).addTo(centersMap)
        .bindPopup(`<strong>${escapeHtml(c.name)}</strong><br>${escapeHtml(c.address)}<br>${escapeHtml(c.opening_hours || '')}`)
        .on('click', () => { document.getElementById('apptCenter').value = c.id; loadSlots(); });
    });
    if (withGps.length) centersMap.fitBounds(withGps.map(c => [c.latitude, c.longitude]), { padding: [30, 30], maxZoom: 8 });
  }
  setTimeout(() => centersMap && centersMap.invalidateSize(), 200);
}

// ---------------- Share card (Strava-style) ----------------

let lastShareMode = 'story';

async function saveSharePrefs() {
  const body = {
    showName: document.getElementById('shareShowName').checked,
    showBloodType: document.getElementById('shareShowBloodType').checked,
    showCity: document.getElementById('shareShowCity').checked,
    showCenter: document.getElementById('shareShowCenter').checked
  };
  try {
    await apiFetch('/api/platform/donor/share-prefs', { method: 'PUT', body: JSON.stringify(body) });
    if (donorDataCache) donorDataCache.user.share_prefs = body;
    generateShareCard(lastShareMode, true);
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

function inviteUrl() {
  const code = donorDataCache && donorDataCache.referral ? donorDataCache.referral.code : '';
  return `${window.location.origin}/?ref=${encodeURIComponent(code)}`;
}

function drawQrInto(container, text, size) {
  if (!container) return;
  if (!text || !window.qrcode) { container.textContent = text ? 'QR' : ''; return; }
  const canvas = document.createElement('canvas');
  canvas.width = size * 2; canvas.height = size * 2;
  canvas.style.width = `${size}px`; canvas.style.height = `${size}px`;
  drawQr(canvas.getContext('2d'), text, 0, 0, size * 2, '#1b1b1f', '#ffffff');
  container.innerHTML = '';
  container.appendChild(canvas);
}

function drawQr(ctx, text, x, y, size, dark, light) {
  if (!window.qrcode) return false;
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = size / (n + 2);
  if (light) { ctx.fillStyle = light; ctx.fillRect(x, y, size, size); }
  ctx.fillStyle = dark;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect(x + (c + 1) * cell, y + (r + 1) * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
  return true;
}

function generateShareCard(mode = 'story', silent = false) {
  lastShareMode = mode;
  const data = donorDataCache;
  const canvas = document.getElementById('shareCanvas');
  if (!data || !canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const st = data.stats || {};
  const prefs = (data.user && data.user.share_prefs) || {};
  const sticker = mode === 'sticker';
  ctx.clearRect(0, 0, W, H);

  if (!sticker) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#b3261e');
    g.addColorStop(1, '#5c0f0b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(W * 0.85, H * 0.12, 120 + i * 90, 0, Math.PI * 2); ctx.fill(); }
  }

  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = sticker ? 'rgba(0,0,0,0.55)' : 'transparent';
  ctx.shadowBlur = sticker ? 18 : 0;
  const font = (w, px) => `${w} ${px}px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif`;
  let y = 190;
  const line = (txt, w, px, gap) => { ctx.font = font(w, px); ctx.fillText(txt, 90, y); y += gap; };

  line('BloodLink', 800, 64, 210);
  const firstName = prefs.showName && data.user.nom ? data.user.nom.split(' ')[0] : null;
  const hasDonated = (st.totalDonations || 0) > 0;
  line(hasDonated ? (firstName ? `${firstName} gave blood` : 'I gave blood') : (firstName ? `${firstName} is a blood donor` : 'I am a blood donor'), 700, 54, 120);
  line(hasDonated ? `DONATION #${st.totalDonations}` : 'READY TO HELP', 800, 120, 110);
  const last = data.history && data.history[0];
  const bag = (appConfig && appConfig.rules.bagVolumeMl) || 450;
  const when = st.lastDonation
    ? ` · ${new Date(st.lastDonation).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : '';
  line(hasDonated ? `${bag} ml${when}` : 'Alerted only when my blood type is needed nearby', 600, hasDonated ? 46 : 38, 160);

  const stat = (big, small) => {
    ctx.font = font(800, 92); ctx.fillText(big, 90, y);
    ctx.font = font(500, 40); ctx.fillText(small, 90, y + 58);
    y += 175;
  };
  stat(`≈ ${st.livesHelped || 0}`, 'lives helped (up to 3 per donation)');
  stat(`${st.totalLiters || 0} L`, 'donated in total');
  stat(`${st.onTimeStreak || 0}`, 'donations on time — regularity streak');

  const earned = (data.badges || []).filter(b => b.earned).map(b => b.title);
  if (earned.length) line(`Badge: ${earned[earned.length - 1]}`, 700, 50, 75);

  const details = [];
  if (prefs.showBloodType && data.user.groupe_sanguin) details.push(`Type ${data.user.groupe_sanguin}`);
  if (prefs.showCity && data.user.ville) details.push(data.user.ville);
  if (prefs.showCenter && last && last.center_name) details.push(last.center_name);
  if (details.length) line(details.join(' · '), 500, 40, 65);
  const el = data.eligibility || {};
  line(el.daysRemaining > 0 && el.nextEligibleDate ? `Next donation: ${el.nextEligibleDate}` : 'Eligible to donate again', 500, 40, 65);

  // Invite QR (referral)
  ctx.shadowBlur = 0;
  const qrSize = 220;
  const qrY = Math.max(y + 10, H - qrSize - 110);
  const drew = drawQr(ctx, inviteUrl(), 90, qrY, qrSize, sticker ? '#ffffff' : '#1b1b1f', sticker ? null : '#ffffff');
  const tx = drew ? 350 : 90;
  ctx.fillStyle = '#ffffff';
  ctx.shadowBlur = sticker ? 18 : 0;
  ctx.font = font(700, 44);
  ctx.fillText('Join me. Donating is free', tx, qrY + 70);
  ctx.fillText('and takes about 45 minutes.', tx, qrY + 125);
  ctx.font = font(500, 32);
  ctx.fillText(inviteUrl().replace(/^https?:\/\//, ''), tx, qrY + 185);
  ctx.shadowBlur = 0;

  if (!silent) {
    showWorkspaceToast(sticker
      ? 'Transparent sticker ready: place it over your own photo in Instagram.'
      : 'Story card ready to share.', 'success');
  }
}

function canvasBlob() {
  return new Promise(resolve => document.getElementById('shareCanvas').toBlob(resolve, 'image/png'));
}

async function shareCardImage() {
  const blob = await canvasBlob();
  const file = new File([blob], 'bloodlink-donation.png', { type: 'image/png' });
  const text = `I donated blood with BloodLink. Join me: ${inviteUrl()}`;
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text });
    } else {
      await downloadCardImage();
      showWorkspaceToast('Image downloaded: post it as a story and add your invite link.', 'success');
    }
  } catch {
    // share sheet cancelled
  }
}

async function downloadCardImage() {
  const blob = await canvasBlob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bloodlink-${lastShareMode}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function shareInviteLink() {
  const url = inviteUrl();
  const text = 'Join me on BloodLink: we get alerted only when our blood type is needed nearby. Donating is free.';
  try {
    if (navigator.share) await navigator.share({ title: 'BloodLink', text, url });
    else {
      await navigator.clipboard.writeText(`${text} ${url}`);
      showWorkspaceToast('Invite link copied.', 'success');
    }
  } catch {
    // cancelled
  }
}

// ---------------- Center: appointments, check-in, community ----------------

function precheckBadge(result, at) {
  if (!result) return `<span class="text-[11px] text-outline">No pre-check</span>`;
  const fresh = at && (Date.now() - new Date(at).getTime()) / 86400000 <= 3;
  if (!fresh) return `<span class="text-[11px] text-outline">Pre-check outdated</span>`;
  return result === 'GO'
    ? `<span class="px-2 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-semibold">Pre-check OK</span>`
    : `<span class="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-semibold">Pre-check: to review</span>`;
}

function renderCenterAppointments(list) {
  document.getElementById('centerApptCount').textContent = `${list.length} booked`;
  document.getElementById('centerApptBody').innerHTML = list.length === 0
    ? `<div class="px-5 py-6 text-center text-xs text-outline">No upcoming appointments.</div>`
    : list.map(a => `
        <div class="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex flex-wrap items-center gap-3">
            <span class="font-mono font-bold text-on-surface">${escapeHtml(a.slot_date)} ${escapeHtml(a.slot_time)}</span>
            <span class="px-2 py-0.5 rounded bg-primary-container text-on-primary-container font-mono font-bold">${escapeHtml(a.groupe_sanguin)}</span>
            <span class="font-semibold text-on-surface">${escapeHtml(a.donor_name)}</span>
            <span class="font-mono text-outline">${escapeHtml(a.referral_code || '')}</span>
            ${precheckBadge(a.precheck_result, a.precheck_at)}
          </div>
          <div class="flex gap-2">
            <button type="button" onclick="checkinDonor(${a.donor_id}, '${escapeHtml(a.donor_name)}')" class="px-2.5 py-1 rounded-lg bg-success text-on-success font-semibold cursor-pointer">Donated</button>
            <button type="button" onclick="markNoShow(${a.id})" class="px-2.5 py-1 rounded-lg border border-outline-variant font-semibold cursor-pointer">No-show</button>
          </div>
        </div>`).join('');
}

function renderCenterCommunity(list) {
  const body = document.getElementById('centerCommunityBody');
  body.innerHTML = list.length === 0
    ? `<div class="px-5 py-6 text-center text-xs text-outline">No community request routed to your center.</div>`
    : list.map(c => `
        <div class="px-5 py-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-3">
              <span class="px-2.5 py-1 rounded bg-primary text-on-primary font-mono text-sm font-bold">${escapeHtml(c.groupe_sanguin)}</span>
              <div>
                <div class="text-sm font-bold text-on-surface">${escapeHtml(c.patient_name)} <span class="text-xs font-normal text-outline">· ${escapeHtml(c.hospital_name)}</span></div>
                <div class="text-xs text-outline">Requested by ${escapeHtml(c.requester_name)} · ${escapeHtml(formatDeadline(c.date_limite))} · ${c.donatedCount}/${c.unites_demandees} confirmed</div>
              </div>
            </div>
            <div class="flex items-center gap-2">
              ${c.verified_at
                ? verifiedBadge(c)
                : `<button type="button" onclick="verifyCommunityAtCenter(${c.id})" title="Confirm that this patient is really expected / treated" class="px-2.5 py-1 rounded-lg border border-success text-success text-[11px] font-semibold cursor-pointer hover:bg-success-container">Verify patient</button>`}
              <span class="px-2 py-0.5 rounded-full ${urgencyBadgeCls(c.urgence)} text-[11px] font-semibold">${escapeHtml(c.urgence)}</span>
            </div>
          </div>
          <div class="mt-3 space-y-2">
            ${c.donors.length === 0 ? `<div class="text-xs text-outline">No donor has accepted yet.</div>` : c.donors.map(d => `
              <div class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-outline-variant bg-surface-container-low text-xs">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-semibold text-on-surface">${escapeHtml(d.nom)}</span>
                  <span class="font-mono">${escapeHtml(d.groupe_sanguin)}</span>
                  <span class="font-mono text-outline">${escapeHtml(d.referral_code || '')}</span>
                  ${precheckBadge(d.precheck_result, d.precheck_at)}
                  <span class="text-outline">${d.statut === 'ARRIVED' ? '· arrived' : d.statut === 'ACCEPTED' ? '· on the way' : ''}</span>
                </div>
                ${['ACCEPTED', 'ARRIVED'].includes(d.statut)
                  ? `<div class="flex gap-2">
                       <button type="button" onclick="confirmCommunityAtCenter(${d.response_id})" class="px-2.5 py-1 rounded-lg bg-success text-on-success font-semibold cursor-pointer">Confirm donation</button>
                       <button type="button" onclick="communityIneligibleAtCenter(${d.response_id})" class="px-2.5 py-1 rounded-lg border border-outline-variant font-semibold cursor-pointer">Not eligible</button>
                     </div>`
                  : `<span class="font-semibold ${d.statut === 'DONATED' ? 'text-success' : 'text-outline'}">${d.statut === 'DONATED' ? 'Donated' : 'Not eligible on site'}</span>`}
              </div>`).join('')}
          </div>
        </div>`).join('');
}

// Shortage forecast line on each stock card ("O− empty in ~4 days")
function forecastLine(f) {
  if (!f) return '';
  if (f.daysLeft === null) {
    return `<div class="text-[11px] text-outline mt-1 flex items-center gap-1"><span class="material-symbols-outlined text-[13px]">trending_flat</span>Stable: collections cover use</div>`;
  }
  const cls = f.status === 'SHORTAGE_SOON' ? 'text-primary font-semibold' : f.status === 'WATCH' ? 'text-on-warning-container font-semibold' : 'text-outline';
  const icon = f.status === 'OK' ? 'schedule' : 'trending_down';
  return `<div class="text-[11px] ${cls} mt-1 flex items-center gap-1" title="Net use ≈ ${f.dailyNeed} bag(s)/day (weighted average of the last 7 and 28 days)">
    <span class="material-symbols-outlined text-[13px]">${icon}</span>Empty in ~${f.daysLeft} day(s) · ${escapeHtml(f.emptyOn)}
  </div>`;
}

function verifiedBadge(r) {
  if (!r.verified_at) return '';
  return `<span title="Confirmed by ${escapeHtml(r.verified_by || 'the center')}" class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-semibold"><span class="material-symbols-outlined text-[13px]">verified</span>Verified by center</span>`;
}

async function verifyCommunityAtCenter(requestId) {
  if (!window.confirm('Confirm that this patient is really expected or treated (you checked with the hospital service)?')) return;
  try {
    const data = await apiFetch(`/api/platform/center/community/${requestId}/verify`, { method: 'POST' });
    showWorkspaceToast(data.message, 'success');
    await loadCenterWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function confirmCommunityAtCenter(responseId) {
  try {
    const data = await apiFetch(`/api/platform/center/community-responses/${responseId}/confirm`, { method: 'POST' });
    showWorkspaceToast(data.message, 'success');
    await loadCenterWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function communityIneligibleAtCenter(responseId) {
  try {
    const data = await apiFetch(`/api/platform/center/community-responses/${responseId}/ineligible`, { method: 'POST' });
    showWorkspaceToast(data.message, 'warn');
    await loadCenterWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function lookupDonorCode(e) {
  e.preventDefault();
  const code = document.getElementById('checkinCode').value.trim();
  const out = document.getElementById('checkinResult');
  try {
    const data = await apiFetch(`/api/platform/center/donors/lookup?code=${encodeURIComponent(code)}`);
    checkinDonorCache = data;
    const d = data.donor;
    const el = data.eligibility;
    out.innerHTML = `
      <div class="p-3 rounded-xl border border-outline-variant bg-surface-container-low text-xs space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="text-sm font-bold text-on-surface">${escapeHtml(d.nom)}</span>
          <span class="px-2 py-0.5 rounded bg-primary-container text-on-primary-container font-mono font-bold">${escapeHtml(d.groupe_sanguin)}</span>
        </div>
        <div class="text-outline">${d.sexe === 'F' ? 'Female' : d.sexe === 'M' ? 'Male' : '—'} · ${el.age ?? '—'} y · ${escapeHtml(d.poids ?? '—')} kg · last donation ${escapeHtml(d.dernier_don || 'never')}</div>
        <div>${el.eligible ? '<span class="text-success font-semibold">Pre-screening OK</span>' : `<span class="text-primary font-semibold">${escapeHtml(el.reasons.join(' '))}</span>`}</div>
        <div>${precheckBadge(d.precheck_result, d.precheck_at)} ${(d.precheck_flags || []).map(f => `<div class="text-on-surface-variant">• ${escapeHtml(f.label)}</div>`).join('')}</div>
        ${data.appointment ? `<div class="text-outline">Appointment: ${escapeHtml(data.appointment.slot_date)} ${escapeHtml(data.appointment.slot_time)}</div>` : ''}
        ${el.eligible ? `<button type="button" onclick="checkinDonor(${d.id}, '${escapeHtml(d.nom)}')" class="w-full mt-1 py-2 rounded-lg bg-success text-on-success font-semibold cursor-pointer">Confirm donation after medical interview</button>` : ''}
      </div>`;
  } catch (err) {
    out.innerHTML = `<div class="text-xs text-primary">${escapeHtml(err.message)}</div>`;
  }
}

async function checkinDonor(donorId, name) {
  if (!window.confirm(`Confirm that ${name} donated today (after the medical interview)?`)) return;
  try {
    const data = await apiFetch(`/api/platform/center/donors/${donorId}/donate`, { method: 'POST' });
    showWorkspaceToast(data.message, 'success');
    document.getElementById('checkinResult').innerHTML = '';
    await loadCenterWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function markNoShow(id) {
  try {
    const data = await apiFetch(`/api/platform/center/appointments/${id}/no-show`, { method: 'POST' });
    showWorkspaceToast(data.message, 'warn');
    await loadCenterWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

// ---------------- Admin: moderation + audit export ----------------

async function loadModerationQueue() {
  try {
    const data = await apiFetch('/api/platform/admin/moderation');
    const items = data.items || [];
    document.getElementById('adminModerationCount').textContent = `${items.length}`;
    document.getElementById('adminModerationBody').innerHTML = items.length === 0
      ? `<div class="px-5 py-6 text-center text-xs text-outline">Nothing to review.</div>`
      : items.map(i => `
          <div class="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div class="font-semibold text-on-surface">#${i.id} · ${escapeHtml(i.groupe_sanguin)} for ${escapeHtml(i.patient_name)} — ${escapeHtml(i.hospital_name)}</div>
              <div class="text-outline">By ${escapeHtml(i.requester_name)} (${escapeHtml(i.requester_email)}) · ${i.report_count} report(s): ${escapeHtml(i.reasons || '')} · ${escapeHtml(i.statut)}</div>
              ${i.notes ? `<div class="text-on-surface-variant mt-0.5">“${escapeHtml(i.notes)}”</div>` : ''}
            </div>
            <div class="flex gap-2">
              <button type="button" onclick="moderateRequest(${i.id}, 'RESTORE')" class="px-2.5 py-1 rounded-lg border border-outline-variant font-semibold cursor-pointer">Restore</button>
              <button type="button" onclick="moderateRequest(${i.id}, 'REMOVE')" class="px-2.5 py-1 rounded-lg bg-primary text-on-primary font-semibold cursor-pointer">Remove</button>
            </div>
          </div>`).join('');
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function moderateRequest(id, action) {
  try {
    const data = await apiFetch(`/api/platform/admin/moderation/${id}`, { method: 'POST', body: JSON.stringify({ action }) });
    showWorkspaceToast(data.message, 'success');
    await loadAdminWorkspace();
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

async function exportAuditCsv() {
  try {
    const token = storageGet('bloodlink_token');
    const res = await fetch(`${API_BASE}/api/platform/admin/audit.csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include'
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bloodlink-audit-${localDateInput()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (err) {
    showWorkspaceToast(err.message, 'error');
  }
}

// =========================================================================
// 6. Installable web app (PWA) + free web push (VAPID, no Firebase, no SMS)
// =========================================================================

let swRegistration = null;
let deferredInstallPrompt = null;

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || window.location.protocol === 'file:') return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    refreshPushUI();
  } catch (err) {
    console.warn('Service worker not registered:', err.message);
  }
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.getElementById('installAppBtn').classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  document.getElementById('installAppBtn').classList.add('hidden');
});

async function installApp() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice.catch(() => null);
  deferredInstallPrompt = null;
  document.getElementById('installAppBtn').classList.add('hidden');
}

function pushSupported() {
  return Boolean(swRegistration && 'PushManager' in window && 'Notification' in window);
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

async function refreshPushUI() {
  const status = document.getElementById('pushStatus');
  const btn = document.getElementById('pushToggleBtn');
  if (!status || !btn) return;
  if (!pushSupported()) {
    status.textContent = 'Push alerts are not supported by this browser';
    btn.classList.add('hidden');
    return;
  }
  if (!currentUser) {
    status.textContent = 'Alerts on this device: sign in first';
    btn.classList.add('hidden');
    return;
  }
  if (Notification.permission === 'denied') {
    status.textContent = 'Alerts blocked in browser settings';
    btn.classList.add('hidden');
    return;
  }
  const sub = await swRegistration.pushManager.getSubscription();
  status.textContent = sub ? 'Alerts on this device: on' : 'Alerts on this device: off';
  btn.textContent = sub ? 'Disable' : 'Enable';
  btn.classList.remove('hidden');
}

async function togglePush() {
  if (!pushSupported()) return;
  try {
    const existing = await swRegistration.pushManager.getSubscription();
    if (existing) {
      await apiFetch('/api/platform/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: existing.endpoint }) });
      await existing.unsubscribe();
      showWorkspaceToast('Alerts disabled on this device.', 'warn');
    } else {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showWorkspaceToast('Notifications were not allowed. You will still see alerts in the bell.', 'warn');
        return refreshPushUI();
      }
      const { publicKey } = await apiFetch('/api/platform/push/key');
      const sub = await swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
      const data = await apiFetch('/api/platform/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ subscription: sub.toJSON() })
      });
      showWorkspaceToast(data.message, 'success');
    }
  } catch (err) {
    showWorkspaceToast(err.message || 'Could not change alert settings.', 'error');
  }
  refreshPushUI();
}

// A shared computer must not keep receiving the previous user's alerts
async function disablePushOnLogout() {
  if (!pushSupported() || !currentUser) return;
  try {
    const sub = await swRegistration.pushManager.getSubscription();
    if (!sub) return;
    await apiFetch('/api/platform/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  } catch {
    // best effort
  }
}

window.openAuth = openAuth;
window.closeAuth = closeAuth;
window.closeModal = closeModal;
window.switchAuthTab = switchAuthTab;
window.selectRole = selectRole;
window.handleLogout = handleLogout;

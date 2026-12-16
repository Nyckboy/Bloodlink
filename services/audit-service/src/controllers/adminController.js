const { clients, withFallback, localDateStr } = require('@bloodlink/shared');

module.exports = function adminController(ctx) {
  // GET /api/platform/admin/overview — national dashboard (API composition over 3 services + the audit trail)
  async function getOverview(req, res) {
    const opts = { correlationId: req.correlationId };
    const [inventory, donors, requests] = await Promise.all([
      withFallback(clients.inventory.get('/internal/national', opts),
        { verifiedCenters: 0, nationalStockHealth: '0.0', nationalByBloodType: [], regionalHealth: [], centers: [], degraded: true }, 'national stocks'),
      withFallback(clients.donor.get('/internal/stats', opts), { donors: 0, newDonors30d: 0, donations: 0, degraded: true }, 'donor stats'),
      withFallback(clients.request.get('/internal/stats', opts), { fulfilledUrgent: 0, fulfilledCommunity: 0, degraded: true }, 'request stats')
    ]);
    const auditLogs = await ctx.all(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12`);
    return res.json({
      success: true,
      kpis: {
        activeDonors: donors.donors,
        verifiedCenters: inventory.verifiedCenters,
        fulfilledRequests: (requests.fulfilledUrgent || 0) + (requests.fulfilledCommunity || 0),
        newDonors30d: donors.newDonors30d || 0,
        confirmedDonations: donors.donations || 0,
        coveredCities: new Set(inventory.regionalHealth.map(r => r.ville).filter(Boolean)).size,
        pendingCenters: inventory.centers.filter(c => c.status === 'PENDING').length,
        stockDays: ((Number(inventory.nationalStockHealth) * 7) / 100).toFixed(1),
        nationalStockHealth: `${inventory.nationalStockHealth}%`
      },
      nationalByBloodType: inventory.nationalByBloodType,
      regionalHealth: inventory.regionalHealth,
      centers: inventory.centers,
      auditLogs,
      degraded: [inventory.degraded && 'inventory', donors.degraded && 'donors', requests.degraded && 'requests'].filter(Boolean)
    });
  }

  // GET /api/platform/admin/audit.csv — CNDP export
  async function exportCsv(req, res) {
    const rows = await ctx.all(`SELECT id, created_at, actor_name, actor_role, action, details, service FROM audit_logs ORDER BY id ASC`);
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['id,created_at,actor_name,actor_role,action,details,service']
      .concat(rows.map(r => [r.id, r.created_at, r.actor_name, r.actor_role, r.action, r.details, r.service].map(esc).join(',')))
      .join('\n');
    await ctx.run(`INSERT INTO audit_logs (actor_name, actor_role, action, details, service) VALUES (?, ?, 'AUDIT_EXPORTED', ?, 'audit-service')`,
      [req.user.nom, req.user.role, `Exported ${rows.length} audit entries (CNDP)`]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bloodlink-audit-${localDateStr()}.csv"`);
    return res.send('﻿' + csv);
  }

  return { getOverview, exportCsv };
};

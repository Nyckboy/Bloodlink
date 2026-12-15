const { clients, withFallback, BLOOD_TYPES, CAN_RECEIVE_FROM } = require('@bloodlink/shared');

function computeStockStatus(unites, seuil_min) {
  if (unites <= Math.floor(seuil_min * 0.6)) return 'Critical';
  if (unites <= seuil_min) return 'Low';
  return 'Healthy';
}

module.exports = function inventoryController(ctx, forecast) {
  const centerOf = req => req.user.center_id || 1;

  // GET /api/community/centers — verified collection centers to choose from (M-02)
  async function listCenters(req, res) {
    const centers = await ctx.all(
      `SELECT id, name, ville, address, phone, opening_hours, latitude, longitude
         FROM blood_centers WHERE status = 'VERIFIED' ORDER BY ville, name`
    );
    return res.json({ success: true, centers });
  }

  // GET /api/platform/center/overview — API composition for the center workspace
  async function getCenterOverview(req, res) {
    const centerId = centerOf(req);
    const center = await ctx.get('SELECT * FROM blood_centers WHERE id = ?', [centerId]);
    const stocksRaw = await ctx.all('SELECT * FROM blood_stocks WHERE center_id = ? ORDER BY id ASC', [centerId]);
    const fc = await forecast.forecastCenter(centerId);
    const byType = Object.fromEntries(fc.map(f => [f.groupe_sanguin, f]));
    const stocks = stocksRaw.map(s => ({
      ...s,
      status: computeStockStatus(s.unites, s.seuil_min),
      forecast: byType[s.groupe_sanguin] || null
    }));

    const opts = { correlationId: req.correlationId, user: req.user };
    const [requestPart, donorPart] = await Promise.all([
      withFallback(clients.request.get(`/internal/centers/${centerId}/workspace`, opts),
        { requests: [], notifications: [], communityRequests: [], degraded: true }, 'center requests'),
      withFallback(clients.donor.get(`/internal/centers/${centerId}/workspace`, opts),
        { recentDonations: [], appointments: [], degraded: true }, 'center donations')
    ]);

    return res.json({
      success: true,
      center,
      stocks,
      requests: requestPart.requests || [],
      communityRequests: requestPart.communityRequests || [],
      appointments: donorPart.appointments || [],
      recentDonations: donorPart.recentDonations || [],
      notifications: requestPart.notifications || [],
      degraded: [requestPart.degraded && 'requests', donorPart.degraded && 'donations'].filter(Boolean)
    });
  }

  // POST /api/platform/center/stock/adjust (UC2)
  async function adjustStock(req, res) {
    const centerId = centerOf(req);
    const { groupe_sanguin, delta, dispatched_to = '' } = req.body || {};
    const change = parseInt(delta, 10);
    const groupe = String(groupe_sanguin || '').toUpperCase();
    if (!BLOOD_TYPES.includes(groupe) || Number.isNaN(change) || change === 0 || Math.abs(change) > 1000) {
      return res.status(400).json({ success: false, message: 'Valid blood type and non-zero quantity adjustment are required.' });
    }
    const stock = await ctx.get(`SELECT * FROM blood_stocks WHERE center_id = ? AND groupe_sanguin = ?`, [centerId, groupe]);
    if (!stock) return res.status(404).json({ success: false, message: 'Stock record not found for this center.' });

    const newUnits = stock.unites + change;
    if (newUnits < 0) {
      return res.status(400).json({
        success: false,
        message: `Operation refused (UC2 2a): Cannot remove ${Math.abs(change)} bag(s) when only ${stock.unites} are available.`
      });
    }
    await ctx.run(`UPDATE blood_stocks SET unites = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [newUnits, stock.id]);
    await forecast.recordMovement(centerId, groupe, change, change > 0 ? 'IN' : 'OUT');
    const status = computeStockStatus(newUnits, stock.seuil_min);
    const belowThreshold = newUnits <= stock.seuil_min;

    // F-01: bags sent to a hospital are traced back to their donors by donor-service (owner of donations).
    let dispatchedDonors = 0;
    const hospital = String(dispatched_to || '').trim().slice(0, 120);
    if (change < 0 && hospital) {
      const r = await withFallback(
        clients.donor.post('/internal/donations/dispatch', { centerId, groupe_sanguin: groupe, count: Math.abs(change), hospital },
          { correlationId: req.correlationId, retry: 1 }),
        { dispatched: 0 },
        'dispatch trace'
      );
      dispatchedDonors = r.dispatched || 0;
    }
    await ctx.publish('stock.updated', { centerId, groupe_sanguin: groupe, unites: newUnits, delta: change, status }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'STOCK_UPDATED',
      `${groupe} adjusted by ${change > 0 ? '+' + change : change} -> ${newUnits} bags (${status})${hospital && change < 0 ? ` · sent to ${hospital}` : ''}`,
      req.correlationId);

    return res.json({
      success: true,
      groupe_sanguin: groupe,
      unites: newUnits,
      seuil_min: stock.seuil_min,
      status,
      belowThreshold,
      dispatchedDonors,
      message: dispatchedDonors > 0
        ? `Stock updated to ${newUnits} bags. ${dispatchedDonors} donor(s) notified that their blood went to ${hospital}.`
        : belowThreshold
        ? `Stock updated to ${newUnits} bags (${status}). Stock is below threshold—pre-filled urgent request recommended (UC2 3a).`
        : `Stock updated to ${newUnits} bags (${status}).`
    });
  }

  // POST /api/platform/admin/centers/:centerId/approve (UC6)
  async function approveCenter(req, res) {
    const center = await ctx.get('SELECT * FROM blood_centers WHERE id = ?', [req.params.centerId]);
    if (!center) return res.status(404).json({ success: false, message: 'Center not found.' });
    await ctx.run(`UPDATE blood_centers SET status = 'VERIFIED', rejection_reason = NULL WHERE id = ?`, [center.id]);
    const existing = await ctx.get('SELECT COUNT(*) AS n FROM blood_stocks WHERE center_id = ?', [center.id]);
    if (existing.n === 0) {
      for (const grp of BLOOD_TYPES) {
        await ctx.run(`INSERT INTO blood_stocks (center_id, groupe_sanguin, unites, seuil_min, target_7d) VALUES (?, ?, 20, 15, 35)`, [center.id, grp]);
      }
    }
    await ctx.publish('center.approved', { centerId: center.id, name: center.name, ville: center.ville }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'CENTER_APPROVED', `Approved partner center ${center.name} (${center.ville})`, req.correlationId);
    return res.json({ success: true, message: `${center.name} has been verified and activated (UC6).` });
  }

  // POST /api/platform/admin/centers/:centerId/reject
  async function rejectCenter(req, res) {
    const reason = String((req.body && req.body.reason) || 'Incomplete documentation').trim().slice(0, 300);
    const center = await ctx.get('SELECT * FROM blood_centers WHERE id = ?', [req.params.centerId]);
    if (!center) return res.status(404).json({ success: false, message: 'Center not found.' });
    await ctx.run(`UPDATE blood_centers SET status = 'REJECTED', rejection_reason = ? WHERE id = ?`, [reason, center.id]);
    await ctx.publish('center.rejected', { centerId: center.id, reason }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'CENTER_REJECTED', `Rejected ${center.name}: ${reason}`, req.correlationId);
    return res.json({ success: true, message: `${center.name} rejected: ${reason}` });
  }

  // GET /api/platform/public/overview — live landing page (composition with matching & request services)
  async function getPublicOverview(req, res) {
    const mainCenter = await ctx.get(`SELECT id, name, ville FROM blood_centers WHERE status = 'VERIFIED' ORDER BY id ASC LIMIT 1`);
    const stocks = mainCenter
      ? await ctx.all(`SELECT groupe_sanguin, unites, seuil_min, target_7d FROM blood_stocks WHERE center_id = ?`, [mainCenter.id])
      : [];
    const [donorStats, openData] = await Promise.all([
      withFallback(clients.matching.get('/internal/stats', { correlationId: req.correlationId }), { total: 0, availableByType: {} }, 'donor stats'),
      mainCenter
        ? withFallback(clients.request.get(`/internal/centers/${mainCenter.id}/open-urgent`, { correlationId: req.correlationId }), { requests: [] }, 'open requests')
        : { requests: [] }
    ]);
    const available = donorStats.availableByType || {};
    const dispatchByType = {};
    for (const s of stocks) {
      const compatibleDonorsCount = (CAN_RECEIVE_FROM[s.groupe_sanguin] || [s.groupe_sanguin])
        .reduce((sum, t) => sum + (available[t] || 0), 0);
      const reqMatch = (openData.requests || []).find(r => r.groupe_sanguin === s.groupe_sanguin);
      dispatchByType[s.groupe_sanguin] = {
        groupe_sanguin: s.groupe_sanguin,
        unites: s.unites,
        seuil_min: s.seuil_min,
        target_7d: s.target_7d,
        status: computeStockStatus(s.unites, s.seuil_min),
        compatibleDonorsCount,
        notifiedCount: reqMatch ? reqMatch.notified_count : compatibleDonorsCount,
        acceptedUnits: reqMatch ? reqMatch.acceptedCount : 0,
        neededUnits: reqMatch ? reqMatch.unites_demandees : 0
      };
    }
    const verified = await ctx.get(`SELECT COUNT(*) AS n FROM blood_centers WHERE status = 'VERIFIED'`);
    return res.json({
      success: true,
      centerName: mainCenter?.name || 'CRTS Rabat-Salé-Kénitra',
      totalDonors: donorStats.total || 0,
      verifiedCenters: verified.n,
      dispatchByType
    });
  }

  return { listCenters, getCenterOverview, adjustStock, approveCenter, rejectCenter, getPublicOverview, computeStockStatus };
};

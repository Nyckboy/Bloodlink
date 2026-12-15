/** Service-to-service API of inventory-service. */
module.exports = function internalController(ctx, forecast, computeStockStatus) {
  const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);

  // POST /internal/centers — step 1 of the agent registration saga (called by auth-service)
  async function createCenter(req, res) {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 120);
    const ville = String(b.ville || '').trim().slice(0, 80);
    if (!name || !ville) return res.status(400).json({ success: false, message: 'Center name and city are required.' });
    const r = await ctx.run(
      `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, 'PENDING')`,
      [name, ville, String(b.address || ville).slice(0, 200), num(b.latitude, 33.5731), num(b.longitude, -7.5898)]
    );
    const center = await ctx.get('SELECT * FROM blood_centers WHERE id = ?', [r.id]);
    await ctx.publish('center.registered', { centerId: center.id, name, ville }, { correlationId: req.correlationId });
    return res.status(201).json({ success: true, center });
  }

  // DELETE /internal/centers/:id — saga compensation (only a center nobody validated yet)
  async function deleteCenter(req, res) {
    const r = await ctx.run(`DELETE FROM blood_centers WHERE id = ? AND status = 'PENDING'`, [req.params.id]);
    return res.json({ success: true, deleted: r.changes });
  }

  async function getCenter(req, res) {
    const center = await ctx.get('SELECT * FROM blood_centers WHERE id = ?', [req.params.id]);
    if (!center) return res.status(404).json({ success: false, message: 'Center not found.' });
    return res.json({ success: true, center });
  }

  async function listCenters(req, res) {
    const status = req.query.status ? String(req.query.status) : null;
    const centers = await ctx.all(
      `SELECT * FROM blood_centers ${status ? 'WHERE status = ?' : ''} ORDER BY id`,
      status ? [status] : []
    );
    return res.json({ success: true, centers });
  }

  async function centerStocks(req, res) {
    const stocks = await ctx.all(
      'SELECT groupe_sanguin, unites, seuil_min, updated_at FROM blood_stocks WHERE center_id = ? ORDER BY id ASC',
      [req.params.id]
    );
    return res.json({ success: true, stocks });
  }

  // GET /internal/national — inventory part of the national (admin) dashboard
  async function national(req, res) {
    const stocks = await ctx.all(
      `SELECT groupe_sanguin, SUM(unites) AS total_unites, SUM(target_7d) AS total_target FROM blood_stocks GROUP BY groupe_sanguin`
    );
    const nationalByBloodType = stocks.map(s => ({
      groupe_sanguin: s.groupe_sanguin,
      unites: s.total_unites,
      target: s.total_target,
      pct: Math.min(100, Math.round((s.total_unites / Math.max(1, s.total_target)) * 100))
    }));
    const totalUnits = stocks.reduce((a, s) => a + s.total_unites, 0);
    const totalTarget = stocks.reduce((a, s) => a + s.total_target, 0);
    const centers = await ctx.all(
      `SELECT * FROM blood_centers ORDER BY CASE status WHEN 'PENDING' THEN 1 WHEN 'VERIFIED' THEN 2 ELSE 3 END, created_at DESC, id DESC`
    );
    const regionalRows = await ctx.all(`
      SELECT bc.name, bc.ville, COALESCE(SUM(bs.unites), 0) AS unites, COALESCE(SUM(bs.target_7d), 1) AS target
        FROM blood_centers bc LEFT JOIN blood_stocks bs ON bc.id = bs.center_id
       WHERE bc.status = 'VERIFIED' GROUP BY bc.id ORDER BY bc.id ASC`);
    const regionalHealth = regionalRows.map(r => {
      const pct = Math.min(100, Math.round((r.unites / Math.max(1, r.target)) * 100));
      return { region: r.name, ville: r.ville, pct, status: pct < 45 ? 'Critical' : pct < 70 ? 'Low' : 'Healthy' };
    });
    return res.json({
      success: true,
      verifiedCenters: centers.filter(c => c.status === 'VERIFIED').length,
      nationalStockHealth: totalTarget > 0 ? ((totalUnits / totalTarget) * 100).toFixed(1) : '0.0',
      nationalByBloodType,
      regionalHealth,
      centers
    });
  }

  async function centerForecast(req, res) {
    return res.json({ success: true, forecast: await forecast.forecastCenter(Number(req.params.id)) });
  }

  return { createCenter, deleteCenter, getCenter, listCenters, centerStocks, national, centerForecast };
};

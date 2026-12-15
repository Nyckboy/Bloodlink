const { CAN_RECEIVE_FROM, proximity } = require('@bloodlink/shared');

/** Service-to-service API of request-service (data for composed dashboards). */
module.exports = function internalController(ctx, helpers) {
  // POST /internal/alerts { donor } — open urgent requests a donor can answer (donor dashboard)
  async function alerts(req, res) {
    const donor = (req.body && req.body.donor) || {};
    const open = await ctx.all(`SELECT * FROM urgent_requests WHERE statut = 'OUVERTE' ORDER BY created_at DESC, id DESC`);
    const mine = await ctx.all(`SELECT * FROM request_responses WHERE donor_id = ?`, [Number(donor.id) || 0]);
    const respMap = Object.fromEntries(mine.map(r => [r.request_id, r]));
    const list = open
      .filter(r => (CAN_RECEIVE_FROM[r.groupe_sanguin] || []).includes(donor.groupe_sanguin))
      .map(r => {
        const existing = respMap[r.id];
        const { nearby, distance_km } = proximity(donor, { ville: r.center_ville, latitude: r.center_latitude, longitude: r.center_longitude });
        return { ...r, nearby, distance_km: existing?.distance_km ?? distance_km, my_response: existing ? existing.statut : null };
      })
      .sort((a, b) => Number(b.nearby) - Number(a.nearby));
    return res.json({ success: true, alerts: list });
  }

  // GET /internal/centers/:id/workspace — request part of the center dashboard
  async function centerWorkspace(req, res) {
    const centerId = Number(req.params.id);
    const raw = await ctx.all(
      `SELECT * FROM urgent_requests WHERE center_id = ? ORDER BY CASE statut WHEN 'OUVERTE' THEN 1 ELSE 2 END, created_at DESC, id DESC`,
      [centerId]
    );
    const requests = [];
    for (const r of raw) {
      const donors = await ctx.all(
        `SELECT id AS response_id, statut, distance_km, responded_at, donor_id, donor_name AS nom, donor_group AS groupe_sanguin,
                donor_phone AS telephone, donor_city AS ville
           FROM request_responses WHERE request_id = ? AND statut IN ('ACCEPTED', 'CONFIRMED', 'INELIGIBLE')
          ORDER BY responded_at DESC`,
        [r.id]
      );
      requests.push({
        ...r,
        acceptedCount: donors.filter(x => x.statut === 'ACCEPTED' || x.statut === 'CONFIRMED').length,
        confirmedCount: donors.filter(x => x.statut === 'CONFIRMED').length,
        donors
      });
    }
    const notifications = await ctx.all(
      `SELECT rr.id, rr.statut, rr.distance_km, rr.responded_at, rr.donor_name, ur.groupe_sanguin
         FROM request_responses rr JOIN urgent_requests ur ON rr.request_id = ur.id
        WHERE ur.center_id = ? ORDER BY rr.responded_at DESC LIMIT 8`,
      [centerId]
    );
    const communityRaw = await ctx.all(
      `SELECT * FROM community_requests WHERE center_id = ? AND statut = 'OUVERTE' ORDER BY created_at DESC`,
      [centerId]
    );
    const communityRequests = [];
    for (const c of communityRaw) {
      delete c.requester_email;
      const donors = await ctx.all(
        `SELECT id AS response_id, statut, responded_at, donor_id, donor_name AS nom, donor_group AS groupe_sanguin,
                donor_phone AS telephone, donor_code AS referral_code, precheck_result, precheck_at
           FROM community_responses WHERE request_id = ? AND statut IN ('ACCEPTED', 'ARRIVED', 'DONATED', 'INELIGIBLE')
          ORDER BY CASE statut WHEN 'ARRIVED' THEN 1 WHEN 'ACCEPTED' THEN 2 ELSE 3 END`,
        [c.id]
      );
      communityRequests.push({ ...c, donors, ...(await helpers.loadResponseCounts(c.id)) });
    }
    return res.json({ success: true, requests, notifications, communityRequests });
  }

  // GET /internal/centers/:id/open-urgent — landing page live counters
  async function openUrgent(req, res) {
    const rows = await ctx.all(
      `SELECT ur.id, ur.groupe_sanguin, ur.unites_demandees, ur.notified_count,
              (SELECT COUNT(*) FROM request_responses rr WHERE rr.request_id = ur.id AND rr.statut IN ('ACCEPTED', 'CONFIRMED')) AS acceptedCount
         FROM urgent_requests ur WHERE ur.center_id = ? AND ur.statut = 'OUVERTE'`,
      [Number(req.params.id)]
    );
    return res.json({ success: true, requests: rows });
  }

  // GET /internal/stats — national KPIs
  async function stats(req, res) {
    const fulfilled = await ctx.get(`SELECT COUNT(*) AS n FROM urgent_requests WHERE statut = 'COUVERTE'`);
    const community = await ctx.get(`SELECT COUNT(*) AS n FROM community_requests WHERE statut = 'COUVERTE'`);
    const open = await ctx.get(`SELECT COUNT(*) AS n FROM community_requests WHERE statut = 'OUVERTE'`);
    return res.json({ success: true, fulfilledUrgent: fulfilled.n, fulfilledCommunity: community.n, openCommunity: open.n });
  }

  // GET /internal/responders — donors who accepted an alert (reward-service rebuild)
  async function responders(req, res) {
    const rows = await ctx.all(
      `SELECT donor_id FROM request_responses WHERE statut IN ('ACCEPTED', 'CONFIRMED')
       UNION SELECT donor_id FROM community_responses WHERE statut IN ('ACCEPTED', 'ARRIVED', 'DONATED')`
    );
    return res.json({ success: true, donorIds: rows.map(r => r.donor_id) });
  }

  return { alerts, centerWorkspace, openUrgent, stats, responders };
};

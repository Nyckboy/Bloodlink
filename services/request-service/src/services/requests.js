/** Shared helpers of request-service. */
module.exports = function requestsFactory(ctx) {
  // Community requests whose deadline has passed are closed automatically (R-03).
  async function expireOverdue() {
    await ctx.run(
      `UPDATE community_requests SET statut = 'EXPIREE', closed_reason = 'Deadline passed'
        WHERE statut = 'OUVERTE' AND date_limite GLOB '[0-9][0-9][0-9][0-9]-*'
          AND datetime(date_limite) < datetime('now', 'localtime')`
    );
  }

  async function loadResponseCounts(requestId) {
    const row = await ctx.get(
      `SELECT SUM(CASE WHEN statut = 'ACCEPTED' THEN 1 ELSE 0 END) AS accepted,
              SUM(CASE WHEN statut = 'ARRIVED'  THEN 1 ELSE 0 END) AS arrived,
              SUM(CASE WHEN statut = 'DONATED'  THEN 1 ELSE 0 END) AS donated
         FROM community_responses WHERE request_id = ?`,
      [requestId]
    );
    return {
      acceptedCount: (row.accepted || 0) + (row.arrived || 0),
      arrivedCount: row.arrived || 0,
      donatedCount: row.donated || 0
    };
  }

  // Where the donor must go: the collection center (fallback: the hospital city)
  const targetOf = r => ({
    groupe_sanguin: r.groupe_sanguin,
    ville: r.center_ville || r.ville,
    latitude: r.center_latitude ?? r.latitude,
    longitude: r.center_longitude ?? r.longitude
  });

  return { expireOverdue, loadResponseCounts, targetOf };
};

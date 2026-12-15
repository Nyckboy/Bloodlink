const { clients } = require('@bloodlink/shared');

/** Keeps the donor read model in sync (event-driven) and can rebuild it from donor-service. */
module.exports = function projectionFactory(ctx) {
  async function upsert(p) {
    await ctx.run(
      `INSERT INTO donor_projection (user_id, groupe_sanguin, sexe, date_naissance, poids, dernier_don, ville, latitude, longitude,
                                     rayon_alerte_km, disponible, donations_12m, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(user_id) DO UPDATE SET
         groupe_sanguin = excluded.groupe_sanguin, sexe = excluded.sexe, date_naissance = excluded.date_naissance,
         poids = excluded.poids, dernier_don = excluded.dernier_don, ville = excluded.ville,
         latitude = excluded.latitude, longitude = excluded.longitude, rayon_alerte_km = excluded.rayon_alerte_km,
         disponible = excluded.disponible, donations_12m = excluded.donations_12m, updated_at = CURRENT_TIMESTAMP`,
      [p.userId, p.groupe_sanguin, p.sexe, p.date_naissance, p.poids, p.dernier_don, p.ville, p.latitude, p.longitude,
        p.rayon_alerte_km || 10, p.disponible ? 1 : 0, p.donationsLast12Months || 0]
    );
  }

  /** Rebuild when the read model is empty (first start, or matching.db deleted). */
  async function bootstrap({ attempts = 20 } = {}) {
    const row = await ctx.get('SELECT COUNT(*) AS n FROM donor_projection');
    if (row.n > 0) return 0;
    for (let i = 0; i < attempts; i++) {
      try {
        const { donors } = await clients.donor.get('/internal/donors/snapshot');
        for (const d of donors) await upsert(d);
        if (process.env.NODE_ENV !== 'test') console.log(`[matching-service] read model rebuilt from donor-service (${donors.length} donors)`);
        return donors.length;
      } catch {
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    return 0;
  }

  return { upsert, bootstrap };
};

/**
 * matching-service database (matching.db): a READ MODEL of donors (CQRS projection),
 * fed by donor.updated events. It holds only what matching needs: blood type, position,
 * radius, availability and the facts required by the Moroccan eligibility rules.
 */
async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS donor_projection (
      user_id INTEGER PRIMARY KEY,
      groupe_sanguin TEXT NOT NULL,
      sexe TEXT,
      date_naissance TEXT,
      poids REAL,
      dernier_don TEXT,
      ville TEXT,
      latitude REAL,
      longitude REAL,
      rayon_alerte_km INTEGER DEFAULT 10,
      disponible INTEGER DEFAULT 1,
      donations_12m INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_projection_type ON donor_projection(groupe_sanguin, disponible);
  `);
}

module.exports = { schema };

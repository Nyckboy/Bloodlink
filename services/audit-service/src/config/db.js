/** audit-service database (audit.db): the national audit trail (Law 09-08 / CNDP). */
async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      service TEXT,
      event_id TEXT UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function seed(ctx) {
  const n = await ctx.get('SELECT COUNT(*) AS n FROM audit_logs');
  if (n.n > 0) return;
  await ctx.run(`INSERT INTO audit_logs (actor_name, actor_role, action, details, service) VALUES (?, ?, ?, ?, ?)`,
    ['Dr. Nadia Bennani', 'CENTER_AGENT', 'REQUEST_CREATED', 'Published Critical O− request (5 units) for CRTS Rabat-Salé-Kénitra', 'request-service']);
  await ctx.run(`INSERT INTO audit_logs (actor_name, actor_role, action, details, service) VALUES (?, ?, ?, ?, ?)`,
    ['Admin National CNTS', 'ADMIN', 'CENTER_VERIFIED', 'Verified CRTS Rabat-Salé-Kénitra and CRTS Casablanca-Settat', 'inventory-service']);
  await ctx.run(`INSERT INTO audit_logs (actor_name, actor_role, action, details, service) VALUES (?, ?, ?, ?, ?)`,
    ['Salma Benali', 'DONOR', 'COMMUNITY_REQUEST_CREATED', 'Published community A+ request (2 units) at Clinique Agdal, Rabat', 'request-service']);
}

module.exports = { schema, seed };

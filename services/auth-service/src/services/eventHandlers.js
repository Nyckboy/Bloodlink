/** Keeps the copy of the center status that the auth-service puts in the session (center_verified). */
function registerHandlers(bus, ctx) {
  bus.subscribe('center.approved', async ({ centerId }) => {
    await ctx.run(`UPDATE users SET center_verified = 1 WHERE center_id = ?`, [centerId]);
  });
  bus.subscribe('center.rejected', async ({ centerId }) => {
    await ctx.run(`UPDATE users SET center_verified = 0 WHERE center_id = ?`, [centerId]);
  });
}

module.exports = { registerHandlers };

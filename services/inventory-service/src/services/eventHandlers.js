/**
 * donation.confirmed (from donor-service): one more bag of the donor's type in the center stock.
 * Idempotent thanks to the event bus (processed_events): a redelivered event adds nothing.
 */
function registerHandlers(bus, ctx, forecast) {
  bus.subscribe('donation.confirmed', async ({ centerId, groupe_sanguin }) => {
    const r = await ctx.run(
      `UPDATE blood_stocks SET unites = unites + 1, updated_at = CURRENT_TIMESTAMP WHERE center_id = ? AND groupe_sanguin = ?`,
      [centerId, groupe_sanguin]
    );
    if (r.changes > 0) await forecast.recordMovement(centerId, groupe_sanguin, 1, 'DONATION');
  });
}

module.exports = { registerHandlers };

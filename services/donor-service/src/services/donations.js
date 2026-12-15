const { clients, withFallback, RULES, todayStr } = require('@bloodlink/shared');

/**
 * The donation record is owned by donor-service. Recording one:
 *   1. checks the Moroccan rules (interval, yearly cap) on the donor's own history,
 *   2. writes the donation and restarts the recovery period,
 *   3. publishes donation.confirmed -> inventory-service adds the bag to the stock,
 *      notification-service thanks the donor; and donor.updated -> matching & reward read models.
 */
module.exports = function donations(ctx, profiles) {
  class Refusal extends Error {
    constructor(message, status = 400) {
      super(message);
      this.status = status;
    }
  }

  async function centerSnapshot(centerId, correlationId) {
    const data = await withFallback(
      clients.inventory.get(`/internal/centers/${Number(centerId)}`, { correlationId }),
      null,
      'center snapshot'
    );
    return data && data.center ? data.center : { id: Number(centerId), name: 'Transfusion center', ville: null };
  }

  async function record({ donorId, centerId, requestId = null, communityRequestId = null, communityPatient = null, correlationId }) {
    const donor = await profiles.getProfile(donorId);
    if (!donor) throw new Refusal('Donor not found.', 404);
    const elig = await profiles.eligibilityFor(donor);
    if (!elig.eligible) throw new Refusal(`Cannot record donation: ${elig.reasons.join(' ')}`);

    const center = await centerSnapshot(centerId, correlationId);
    const date = todayStr();
    const result = await ctx.run(
      `INSERT INTO donations (donor_id, center_id, center_name, center_ville, request_id, community_request_id, community_patient,
                              date_don, volume_ml, groupe_sanguin, statut)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED')`,
      [donor.user_id, center.id, center.name, center.ville, requestId, communityRequestId, communityPatient,
        date, RULES.BAG_VOLUME_ML, donor.groupe_sanguin]
    );
    await ctx.run(`UPDATE donors SET dernier_don = ? WHERE user_id = ?`, [date, donor.user_id]);

    await ctx.publish('donation.confirmed', {
      donationId: result.id,
      donorId: donor.user_id,
      donorName: donor.nom,
      centerId: center.id,
      groupe_sanguin: donor.groupe_sanguin,
      requestId,
      communityRequestId,
      date
    }, { correlationId });
    await profiles.publishProjection(donor.user_id, correlationId);
    return { donationId: result.id, donor: { id: donor.user_id, nom: donor.nom, groupe_sanguin: donor.groupe_sanguin } };
  }

  /** F-01 "Where did my blood go?": bags leaving a center are traced back FIFO to their donors. */
  async function dispatch({ centerId, groupe, count, hospital, correlationId }) {
    const rows = await ctx.all(
      `SELECT id, donor_id FROM donations
        WHERE center_id = ? AND groupe_sanguin = ? AND dispatched_to IS NULL AND statut = 'CONFIRMED'
        ORDER BY date_don ASC, id ASC LIMIT ?`,
      [centerId, groupe, count]
    );
    const date = todayStr();
    for (const d of rows) {
      await ctx.run(`UPDATE donations SET dispatched_to = ?, dispatched_at = ? WHERE id = ?`, [hospital, date, d.id]);
      await ctx.publish('donation.dispatched', { donationId: d.id, donorId: d.donor_id, hospital }, { correlationId });
    }
    return rows.length;
  }

  return { record, dispatch, Refusal };
};

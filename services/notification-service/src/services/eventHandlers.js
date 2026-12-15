const { clients, withFallback } = require('@bloodlink/shared');

/**
 * notification-service owns HOW people are told. Other services only publish facts;
 * each handler below turns one fact into notifications (in-app + free web push).
 * Dedupe keys make every handler safe to replay.
 */
function registerHandlers(bus, ctx, n) {
  const usersWith = async query => {
    const data = await clients.auth.get('/internal/users', { query });
    return (data.users || []).map(u => u.id);
  };

  // auth-service
  bus.subscribe('user.registered', async p => {
    if (!p.referredBy) return;
    await n.notify(p.referredBy, {
      type: 'REFERRAL',
      title: `${p.nom} joined BloodLink with your invite 🎉`,
      body: 'Thank you for growing the donor community.',
      link: '#donorReferralBox',
      dedupeKey: `referral-${p.userId}`
    });
  });

  // request-service
  bus.subscribe('donors.matched', async p => {
    if (p.kind === 'URGENT') {
      await n.notifyMany(p.donorIds, donorId => ({
        type: 'CENTER_ALERT',
        title: `${p.urgence} need: ${p.groupe_sanguin} at ${p.centerName}`,
        body: `Deadline: ${p.dateLimite}. Open BloodLink to accept and get directions.`,
        link: '#donorAlertsContainer',
        dedupeKey: `center-alert-${p.requestId}-${donorId}`
      }));
    } else {
      await n.notifyMany(p.donorIds, donorId => ({
        type: 'COMMUNITY_ALERT',
        title: `${p.groupe_sanguin} needed for a patient (${p.urgence})`,
        body: `Donate at ${p.centerName}, ${p.centerVille}. Patient at ${p.hospitalName}.`,
        link: '#communityFeedList',
        dedupeKey: `community-alert-${p.requestId}-${donorId}`
      }));
    }
  });

  bus.subscribe('request.response', async p => {
    if (p.kind !== 'COMMUNITY' || p.statut !== 'ACCEPTED') return;
    await n.notify(p.requesterId, {
      type: 'COMMUNITY_RESPONSE',
      title: `${p.donorName} (${p.donorGroup}) is coming to donate`,
      body: `For ${p.patientName} at ${p.centerName}.`,
      link: '#communityMineList',
      dedupeKey: `community-accept-${p.requestId}-${p.donorId}`
    });
  });

  bus.subscribe('request.closed', async p => {
    if (p.kind !== 'COMMUNITY') return;
    await n.notifyMany(p.donorIds, donorId => ({
      type: 'COMMUNITY_CLOSED',
      title: p.fulfilled ? 'Need covered — thank you!' : 'A request you accepted was cancelled',
      body: `${p.groupe_sanguin} request for ${p.patientName} is closed. No need to go.`,
      link: '#communityFeedList',
      dedupeKey: `community-closed-${p.requestId}-${donorId}`
    }));
  });

  bus.subscribe('request.verified', async p => {
    await n.notify(p.requesterId, {
      type: 'COMMUNITY_VERIFIED',
      title: 'Your request was verified by the center ✔',
      body: `${p.verifiedBy} confirmed your request for ${p.patientName}. Donors now see a "Verified" badge.`,
      link: '#communityWorkspace',
      dedupeKey: `community-verified-${p.requestId}`
    });
  });

  bus.subscribe('request.suspended', async p => {
    const admins = await usersWith({ role: 'ADMIN' });
    await n.notifyMany(admins, adminId => ({
      type: 'MODERATION',
      title: `Community request #${p.requestId} suspended`,
      body: `${p.reportCount} report(s), last reason: ${p.reason}. Review it in the moderation queue.`,
      link: '#adminModerationSection',
      dedupeKey: `moderation-${p.requestId}-${adminId}`
    }));
  });

  bus.subscribe('request.removed', async p => {
    await n.notify(p.requesterId, {
      type: 'MODERATION',
      title: 'Your community request was removed',
      body: 'It was reported by several members. Contact support if this is a mistake.',
      dedupeKey: `moderation-removed-${p.requestId}`
    });
  });

  bus.subscribe('community.donated', async p => {
    await n.notify(p.requesterId, {
      type: 'COMMUNITY_DONATED',
      title: `${p.donorName} donated for ${p.patientName}`,
      body: `${p.donatedCount}/${p.needed} donation(s) confirmed by the center.`,
      link: '#communityMineList',
      dedupeKey: `community-donated-${p.responseId}`
    });
  });

  // donor-service
  bus.subscribe('donation.confirmed', async p => {
    await n.notify(p.donorId, {
      type: 'DONATION_CONFIRMED',
      title: 'Donation confirmed — thank you!',
      body: 'Your donation was recorded. Your donor card is ready to share.',
      link: '#donorShareCard',
      dedupeKey: `donation-confirmed-${p.donationId}`
    });
  });

  bus.subscribe('donation.dispatched', async p => {
    await n.notify(p.donorId, {
      type: 'BLOOD_JOURNEY',
      title: 'Your blood is on its way to a patient ❤',
      body: `A bag from your donation left the center for ${p.hospital}. Thank you!`,
      link: '#donorJourneyList',
      dedupeKey: `journey-${p.donationId}`
    });
  });

  bus.subscribe('appointment.booked', async p => {
    await n.notify(p.donorId, {
      type: 'APPOINTMENT',
      title: `Appointment booked: ${p.slotDate} at ${p.slotTime}`,
      body: `${p.centerName}, ${p.centerAddress}. Bring an ID card, eat and drink before you come.`,
      link: '#donorAppointmentsSection',
      dedupeKey: `appt-booked-${p.appointmentId}`
    });
  });

  bus.subscribe('appointment.reminder', async p => {
    await n.notify(p.donorId, {
      type: 'APPOINTMENT_REMINDER',
      title: `Reminder: donation tomorrow at ${p.slotTime}`,
      body: `${p.centerName}, ${p.centerAddress}. Fill in the 2-minute pre-check and bring your ID card.`,
      link: '#donorPrecheckBox',
      dedupeKey: `appt-reminder-${p.appointmentId}`
    });
  });

  bus.subscribe('donor.eligible.again', async p => {
    await n.notify(p.donorId, {
      type: 'ELIGIBLE_AGAIN',
      title: 'You can donate blood again 🩸',
      body: 'Your recovery period is over. Book a slot or answer an alert near you.',
      link: '#donorAppointmentsSection',
      dedupeKey: `eligible-again-${p.donorId}-${p.since}`
    });
  });

  // inventory-service: shortage forecast -> invite eligible donors of the EXACT type + warn the agents
  bus.subscribe('stock.low', async p => {
    const { donors } = await clients.matching.post('/internal/match', {
      groupe_sanguin: p.groupe_sanguin, ville: p.ville, latitude: p.latitude, longitude: p.longitude, exact: true
    });
    await n.notifyMany(donors.map(d => d.id), donorId => ({
      type: 'SHORTAGE_FORECAST',
      title: `${p.groupe_sanguin} will run short in ${p.daysLeft} day(s) at ${p.centerName}`,
      body: 'You are eligible: book a slot this week and help before it becomes an emergency.',
      link: '#donorAppointmentsSection',
      dedupeKey: `forecast-${p.centerId}-${p.groupe_sanguin}-${p.week}-${donorId}`
    }));
    const agents = await withFallback(usersWith({ role: 'CENTER_AGENT', center_id: p.centerId }), [], 'center agents');
    await n.notifyMany(agents, agentId => ({
      type: 'SHORTAGE_FORECAST',
      title: `Forecast: ${p.groupe_sanguin} empty around ${p.emptyOn}`,
      body: `About ${p.dailyNeed} bag(s)/day net use, ${p.unites} in stock. Eligible donors were invited to book.`,
      link: '#centerStockGrid',
      dedupeKey: `forecast-agent-${p.centerId}-${p.groupe_sanguin}-${p.week}-${agentId}`
    }));
  });
}

module.exports = { registerHandlers };

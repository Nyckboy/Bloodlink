const fr = {
  app: { name: 'BloodLink', tagline: 'Le bon donneur, au bon endroit, en quelques minutes.' },
  nav: {
    dashboard: 'Tableau de bord',
    profile: 'Mon profil',
    requests: 'Demandes',
    stock: 'Stock',
    myCenter: 'Mon centre',
    centers: 'Centres',
    community: 'Pour un patient',
    centersMap: 'Centres de don',
    logout: 'Déconnexion',
    language: 'العربية'
  },
  common: {
    loading: 'Chargement…',
    save: 'Enregistrer',
    cancel: 'Annuler',
    retry: 'Réessayer',
    back: 'Retour',
    saved: 'Enregistré',
    yes: 'Oui',
    no: 'Non',
    units: 'poches',
    unitsShort: '{{count}} poche(s)',
    km: 'km',
    none: 'Aucun élément pour le moment.',
    error: 'Une erreur est survenue',
    required: 'Champ obligatoire',
    optional: 'facultatif'
  },
  landing: {
    title: 'Quand un hôpital manque de sang, les bons donneurs sont prévenus en quelques minutes.',
    subtitle:
      'BloodLink alerte uniquement les donneurs compatibles, éligibles et proches, et aide les centres à suivre leurs stocks en temps réel.',
    login: 'Se connecter',
    register: 'Devenir donneur',
    f1: 'Alertes ciblées',
    f1d: 'Groupe sanguin, distance et éligibilité : seuls les bons profils sont prévenus.',
    f2: 'Stocks en temps réel',
    f2d: 'Chaque centre suit ses poches par groupe avec des seuils d’alerte.',
    f3: 'Données protégées',
    f3d: 'Votre position exacte n’est jamais transmise aux centres (loi 09-08).'
  },
  status: {
    CRITICAL: 'Critique',
    LOW: 'Bas',
    HEALTHY: 'Correct',
    HIGH: 'Élevée',
    NORMAL: 'Normale',
    OPEN: 'Ouverte',
    FULFILLED: 'Couverte',
    EXPIRED: 'Expirée',
    CANCELLED: 'Annulée',
    ACCEPTED: 'Accepté',
    DECLINED: 'Refusé',
    ARRIVED: 'Arrivé',
    DONATED: 'Don confirmé',
    NOT_ELIGIBLE: 'Non éligible sur place',
    PENDING: 'En attente de validation',
    VERIFIED: 'Vérifié',
    REJECTED: 'Refusé',
    SUSPENDED: 'Suspendue',
    REMOVED: 'Supprimée',
    SHORTAGE_SOON: 'Rupture < 7 j',
    WATCH: 'À surveiller',
    OK: 'OK',
    STABLE: 'Stable'
  },
  donor: {
    welcome: 'Bonjour {{name}}',
    eligibleTitle: 'Vous pouvez donner votre sang',
    eligibleText: 'Merci ! Vous recevrez une alerte dès qu’un centre proche a besoin de votre groupe.',
    waitTitle: 'Vous pourrez donner à nouveau dans {{count}} jour(s)',
    waitText: 'Prochain don possible le {{date}}.',
    notEligibleTitle: 'Non éligible pour le moment',
    reasons: {
      AGE: 'Âge hors de la tranche 18–65 ans (ou date de naissance manquante).',
      WEIGHT: 'Poids inférieur à 50 kg (ou non renseigné).',
      RECOVERY_PERIOD: 'Délai de récupération depuis votre dernier don.',
      YEARLY_LIMIT: 'Nombre maximum de dons sur 12 mois atteint ({{max}} par an).'
    },
    availability: 'Disponibilité',
    available: 'Je suis disponible pour les alertes',
    paused: 'Alertes en pause',
    radius: 'Rayon d’alerte',
    alerts: 'Demandes urgentes près de chez vous',
    noAlerts: 'Aucune demande urgente pour vous en ce moment.',
    accept: 'Je viens donner',
    decline: 'Je ne peux pas',
    youAccepted: 'Merci ! Rendez-vous au centre :',
    directions: 'Itinéraire',
    history: 'Historique de mes dons',
    noHistory: 'Pas encore de don enregistré.',
    bloodType: 'Groupe',
    needed: '{{count}} poche(s) · avant le {{date}}',
    editProfile: 'Modifier mon profil'
  },
  profile: {
    createTitle: 'Complétez votre profil de donneur',
    createText: 'Ces informations servent uniquement à vérifier votre compatibilité et votre éligibilité.',
    editTitle: 'Mon profil',
    firstName: 'Prénom',
    lastName: 'Nom',
    phone: 'Téléphone',
    bloodType: 'Groupe sanguin',
    unknownType: 'Je ne sais pas',
    birthDate: 'Date de naissance',
    sex: 'Sexe',
    male: 'Homme',
    female: 'Femme',
    weight: 'Poids (kg)',
    city: 'Ville',
    address: 'Quartier / adresse',
    lastDonation: 'Date de votre dernier don',
    location: 'Votre position (pour calculer la distance)',
    locate: 'Utiliser ma position',
    mapHint: 'Cliquez sur la carte pour placer votre position.',
    consent:
      'J’accepte que BloodLink traite mes données de santé pour m’alerter (loi 09-08). Ma position exacte ne sera jamais transmise aux centres.',
    submit: 'Créer mon profil'
  },
  center: {
    registerTitle: 'Enregistrer votre centre',
    registerText:
      'Après validation par un administrateur, vous pourrez gérer le stock et publier des demandes.',
    name: 'Nom du centre',
    city: 'Ville',
    address: 'Adresse',
    phone: 'Téléphone',
    openingHours: 'Horaires',
    location: 'Emplacement du centre',
    submit: 'Envoyer pour validation',
    pendingTitle: 'Centre en attente de validation',
    pendingText: 'Un administrateur doit vérifier « {{name}} » avant que vous puissiez gérer le stock.',
    rejectedTitle: 'Centre refusé',
    rejectedText: 'Motif : {{reason}}',
    stock: 'Stock par groupe sanguin',
    threshold: 'Seuil',
    add: 'Entrée',
    remove: 'Sortie',
    quantity: 'Quantité',
    lowSuggestion: 'Stock {{type}} bas ({{units}}/{{threshold}} poches).',
    publishPrefilled: 'Publier une demande préremplie',
    dismiss: 'Ignorer',
    requests: 'Demandes urgentes',
    newRequest: 'Nouvelle demande',
    noRequests: 'Aucune demande publiée.',
    notified: '{{count}} donneur(s) alerté(s)',
    progress: '{{donated}}/{{needed}} dons',
    lowAlert: 'Le stock vient de passer sous le seuil : une demande préremplie vous est proposée.'
  },
  request: {
    newTitle: 'Nouvelle demande urgente',
    types: 'Groupe(s) recherché(s)',
    unitsNeeded: 'Nombre de poches',
    urgency: 'Urgence',
    deadline: 'Date limite',
    notes: 'Remarques',
    publish: 'Publier la demande',
    published: 'Demande publiée.',
    matchingOff:
      'Demande enregistrée. Le service de matching n’est pas encore actif : aucun donneur n’a été alerté.',
    detail: 'Suivi de la demande',
    responses: 'Réponses des donneurs',
    noResponses: 'Aucune réponse pour le moment.',
    donor: 'Donneur',
    distance: 'Distance',
    status: 'Statut',
    actions: 'Actions',
    arrived: 'Arrivé',
    confirm: 'Confirmer le don',
    notEligible: 'Non éligible',
    cancel: 'Annuler la demande',
    cancelConfirm: 'Annuler cette demande ?',
    counts: { accepted: 'Acceptés', arrived: 'Arrivés', donated: 'Dons', declined: 'Refus' },
    privacy: 'Seule la distance est visible : la position des donneurs reste confidentielle.'
  },
  admin: {
    title: 'Administration',
    centers: 'Centres partenaires',
    verify: 'Valider',
    reject: 'Refuser',
    rejectReason: 'Motif du refus ?',
    tabs: { PENDING: 'À valider', VERIFIED: 'Vérifiés', REJECTED: 'Refusés' },
    national: 'Stock national par groupe',
    belowThreshold: '{{count}} centre(s) sous le seuil',
    perCenter: 'Stock par centre',
    noCenters: 'Aucun centre.'
  },
  notifications: {
    title: 'Notifications',
    open: 'Ouvrir les notifications',
    empty: 'Aucune notification.',
    markAll: 'Tout marquer comme lu',
    enablePush: 'Activer les notifications sur cet appareil',
    pushOn: 'Notifications activées sur cet appareil',
    disablePush: 'Désactiver',
    pushUnsupported: 'Ce navigateur ne gère pas les notifications.',
    pushDenied: 'Notifications refusées dans le navigateur.',
    types: {
      REQUEST_ALERT: {
        title: 'Besoin {{urgency}} : {{types}} à {{centerName}}',
        body: 'À {{distanceKm}} km de chez vous. Répondez depuis votre tableau de bord.'
      },
      REQUEST_CLOSED: {
        title: 'Demande close',
        body: 'La demande que vous aviez acceptée est close : inutile de vous déplacer.'
      },
      DONOR_RESPONSE: {
        title: 'Réponse d’un donneur {{bloodType}} : {{status}}',
        body: 'Ouvrez le suivi de la demande.'
      },
      DONATION_CONFIRMED: { title: 'Don confirmé, merci !', body: 'Il peut aider jusqu’à 3 patients.' },
      STOCK_LOW: {
        title: 'Stock {{bloodType}} bas : {{units}}/{{minThreshold}}',
        body: 'Une demande préremplie vous attend.'
      },
      ELIGIBLE_AGAIN: {
        title: 'Vous pouvez donner à nouveau',
        body: 'Votre délai de récupération est terminé.'
      },
      SHORTAGE_FORECAST: {
        title: '{{bloodType}} bientôt en rupture à {{centerName}}',
        body: 'Rupture prévue vers le {{emptyOn}}. Vous êtes éligible : passez donner cette semaine.'
      },
      STOCK_FORECAST: {
        title: 'Prévision : {{bloodType}} épuisé vers le {{emptyOn}}',
        body: '{{invited}} donneur(s) éligible(s) invité(s) à venir donner.'
      },
      COMMUNITY_ALERT: {
        title: '{{types}} recherché pour un patient',
        body: 'Don au {{centerName}} pour un patient de {{hospitalName}} ({{distanceKm}} km).'
      },
      COMMUNITY_RESPONSE: {
        title: '{{donorFirstName}} ({{bloodType}}) vient donner',
        body: 'Son numéro est dans « Mes demandes ».'
      },
      COMMUNITY_DONATED: { title: 'Un don a été confirmé par le centre', body: 'Merci au donneur !' },
      COMMUNITY_VERIFIED: {
        title: 'Demande vérifiée par {{centerName}}',
        body: 'Les donneurs voient maintenant le badge « Vérifiée ».'
      }
    }
  },
  forecast: {
    title: 'Prévision',
    daysLeft: '≈ {{count}} j',
    perDay: '{{count}}/jour',
    stable: 'Stable',
    hint: 'Calculée sur les 28 derniers jours de mouvements (7 derniers jours pondérés ×2). En dessous de 7 jours, les donneurs éligibles du même groupe sont invités.'
  },
  community: {
    title: 'Demandes pour un patient',
    subtitle:
      'Tout le monde peut demander du sang pour un proche. Le don se fait toujours dans un centre de transfusion vérifié.',
    tabs: { feed: 'À pourvoir', mine: 'Mes demandes', new: 'Nouvelle demande' },
    legal:
      'Le don de sang est volontaire et gratuit (loi 03-94) : ne payez jamais et n’acceptez jamais d’argent.',
    emptyFeed: 'Aucune demande ouverte pour le moment.',
    emptyMine: 'Vous n’avez publié aucune demande.',
    patient: 'Patient',
    hospital: 'Hôpital',
    collectAt: 'Don au',
    verified: 'Vérifiée par le centre',
    alerted: 'Vous avez été alerté',
    compatible: 'Compatible avec votre groupe',
    incompatible: 'Groupe non compatible',
    noProfile: 'Créez votre profil de donneur pour répondre.',
    accept: 'Je viens donner',
    decline: 'Je ne peux pas',
    accepted: 'Merci ! Allez au centre et dites que c’est pour {{patient}}.',
    familyPhone: 'Contact de la famille',
    report: 'Signaler',
    reportTitle: 'Pourquoi signaler cette demande ?',
    reasons: { FAKE: 'Fausse demande', MONEY: 'Demande d’argent', DUPLICATE: 'Doublon', OTHER: 'Autre' },
    reported: 'Merci, la demande a été signalée.',
    progress: '{{donated}}/{{needed}} don(s) · {{accepted}} en route',
    by: 'Publiée par {{name}}',
    relations: { SELF: 'Moi-même', FAMILY: 'Famille', FRIEND: 'Ami(e)', OTHER: 'Autre' },
    form: {
      patientName: 'Nom du patient',
      relation: 'Lien avec le patient',
      bloodType: 'Groupe sanguin du patient',
      units: 'Poches nécessaires',
      hospital: 'Hôpital ou clinique du patient',
      center: 'Centre de transfusion où donner',
      centerHint: 'Le sang est collecté au centre, jamais au chevet du patient.',
      phone: 'Téléphone de contact',
      phoneHint: 'Visible uniquement par les donneurs qui acceptent.',
      publish: 'Publier la demande',
      published: 'Demande publiée : {{count}} donneur(s) compatible(s) alerté(s).',
      maxOpen: 'Maximum 3 demandes ouvertes par personne.'
    },
    donors: 'Donneurs qui viennent',
    noDonors: 'Personne n’a encore répondu.',
    markArrived: 'Il/elle est arrivé(e)',
    covered: 'Besoin couvert',
    cancelRequest: 'Annuler',
    cancelConfirm: 'Annuler cette demande ? Les donneurs en route seront prévenus.',
    centerTitle: 'Demandes de patients à collecter ici',
    centerEmpty: 'Aucune demande de patient liée à votre centre.',
    verify: 'Vérifier la demande',
    verifyHint: 'Confirmez que le patient est bien pris en charge et que le besoin est réel.'
  },
  centers: {
    title: 'Centres de don',
    subtitle: 'Les centres de transfusion vérifiés où vous pouvez donner.',
    hours: 'Horaires',
    empty: 'Aucun centre vérifié pour le moment.'
  },
  moderation: {
    title: 'Modération',
    empty: 'Aucune demande suspendue.',
    reports: '{{count}} signalement(s)',
    restore: 'Rétablir',
    remove: 'Supprimer',
    removeConfirm: 'Supprimer définitivement cette demande ? Les donneurs en route seront prévenus.'
  },
  errors: {
    notFound: 'Page introuvable',
    noRole: 'Votre compte n’a pas encore de rôle. Contactez un administrateur.'
  }
};

export default fr;
export type Messages = typeof fr;

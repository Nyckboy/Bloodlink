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
    language: 'العربية',
    appointments: 'Rendez-vous',
    precheck: 'Pré-questionnaire',
    impact: 'Impact et badges',
    checkin: 'Accueil donneurs',
    centerAppointments: 'Rendez-vous',
    audit: 'Journal d’audit',
    everyone: 'Pour tous',
    portal: 'Espace connecté',
    menu: 'Menu'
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
    optional: 'facultatif',
    close: 'Fermer'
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
  roles: {
    DONOR: 'Donneur',
    CENTER_AGENT: 'Agent de centre',
    ADMIN: 'Administrateur'
  },
  footer: {
    tagline: 'Réseau de don de sang et de stocks en temps réel pour le Maroc',
    privacy: 'Confidentialité et protection des données (loi 09-08, CNDP)',
    legal:
      'BloodLink ne remplace pas l’avis médical : l’aptitude au don est décidée par le médecin du centre. Don volontaire et gratuit (loi 03-94). Données protégées (loi 09-08).'
  },
  home: {
    strip: 'Les réserves nationales de sang couvrent',
    stripDays: '3 à 4 jours',
    stripWho: '(objectif OMS : 7 jours) ·',
    stripDaily: '1 000 donneurs nécessaires chaque jour',
    navWhy: 'Pourquoi BloodLink',
    navPortals: 'Donneurs et centres',
    navPrivacy: 'Confidentialité (CNDP)',
    kicker: 'Maroc · Coordination transfusionnelle en temps réel',
    heroTitle: 'Un message WhatsApp transféré ne devrait pas décider qui reçoit du sang à temps.',
    heroText:
      'Quand un hôpital marocain manque de sang, les familles envoient des appels urgents à des milliers de contacts incompatibles. BloodLink relie le stock des centres de transfusion aux donneurs vérifiés et compatibles ABO/Rh, à 5, 10 ou 20 km, discrètement et en quelques minutes.',
    ctaDonor: 'Devenir donneur — 60 secondes',
    ctaCenter: 'Centre partenaire',
    trust1: '100 % gratuit et volontaire',
    trust2: 'Loi 09-08 (CNDP)',
    trust3: 'Seule la distance est partagée, jamais la position',
    beforeLabel: 'Sans BloodLink · diffusion sans filtre',
    beforeBags: '0 poche confirmée',
    beforeMsg: '« URGENT !! Besoin de sang O− au CHU Ibn Sina, partagez dans tous les groupes !! »',
    beforeReach: '4 200 personnes touchées',
    beforeIncompat: 'La plupart avec un groupe incompatible',
    beforeNoVisibility: 'Le centre ne sait pas qui arrive',
    afterLabel: 'Avec BloodLink · alerte ciblée',
    exampleTag: 'Exemple',
    stockLabel: 'Stock détecté',
    matches: 'Donneurs compatibles',
    radius: 'Rayon d’alerte',
    confirmed: 'En route',
    zeroSpam: 'Aucun message aux donneurs incompatibles',
    tryDemo: 'Essayer la démo',
    critical: 'Seuil critique',
    low: 'Stock bas',
    healthy: 'Réserve correcte',
    alertReady: 'Alerte prête',
    targeted: 'Alerte ciblée',
    reserveOk: 'Réserve suffisante',
    donorsCount: '{{count}} donneurs',
    withinKm: '{{km}} km',
    noDeficit: 'Aucun manque',
    bags: '{{units}} / {{threshold}} poches',
    problemKicker: 'La réalité du terrain',
    problemTitle: 'Le sang se périme en quelques jours. Chaque retard compte.',
    problemText:
      'Seuls 0,92 % des Marocains donnent régulièrement leur sang (339 579 dons en 2022) : les centres travaillent avec des marges de sécurité très faibles.',
    s1v: '400 poches / jour',
    s1: 'Besoin quotidien à Casablanca',
    s2v: '5 jours',
    s2: 'Conservation maximale des plaquettes (42 jours pour les globules rouges)',
    s3v: '3 à 4 jours',
    s3: 'Couverture actuelle des stocks, contre 7 jours recommandés par l’OMS',
    tableTitle: 'BloodLink face aux canaux existants',
    cols: ['Fonction', 'WhatsApp / réseaux sociaux', 'Applications classiques', 'BloodLink'],
    rows: [
      ['Filtre de compatibilité ABO/Rh', 'Aucun', 'Non ciblé', 'Compatibilité ABO/Rh exacte'],
      [
        'Ciblage par distance',
        'Aucun',
        'Centre le plus proche seulement',
        'Rayon choisi par le donneur (5/10/20 km)'
      ],
      ['Lien direct avec le stock du centre', 'Aucun', 'Déconnecté', 'Déclenché sous le seuil'],
      ['Suivi des réponses en temps réel', 'Inconnu', 'Manuel', 'Réponses et dons suivis en direct'],
      [
        'Délai de récupération automatique',
        'Aucun',
        'Questionnaire unique',
        '60 jours (hommes), 90 jours (femmes)'
      ]
    ],
    portalsKicker: 'Pensé pour les deux côtés',
    portalsTitle:
      'Pour les donneurs qui ne veulent pas de bruit, et les centres qui ont besoin de certitude.',
    donorTag: 'Pour les donneurs volontaires',
    donorBadge: 'Suivi de récupération',
    donorTitle: 'Recevez une alerte seulement quand votre groupe est demandé près de chez vous.',
    donorPoints: [
      'Choisissez la distance : 5, 10 ou 20 km.',
      'Éligibilité vérifiée automatiquement (18–65 ans, 50 kg minimum, délai entre deux dons).',
      'Acceptez en un geste, obtenez l’itinéraire et gardez l’historique de vos dons.'
    ],
    donorCreate: 'Créer un compte donneur',
    signIn: 'Se connecter',
    centerTag: 'Pour les CRTS et les hôpitaux',
    centerBadge: 'Stock des 8 groupes en direct',
    centerTitle: 'Transformez un stock bas en donneurs confirmés, en un clic.',
    centerPoints: [
      'Suivez les 8 groupes ABO/Rh face à vos seuils.',
      'Une demande préremplie est proposée dès que le stock passe sous le seuil.',
      'La confirmation du don met à jour le stock et clôt la demande couverte.'
    ],
    centerSpace: 'Espace centre',
    centerNote: 'Le rôle d’agent de centre est attribué par un administrateur.',
    p1k: 'Loi 09-08 · CNDP',
    p1t: 'La position exacte n’est jamais partagée',
    p1d: 'Les centres voient seulement une distance approximative (par exemple « 3,2 km »), jamais votre adresse ni vos coordonnées.',
    p2k: 'Validation par un administrateur',
    p2t: 'Centres médicaux vérifiés uniquement',
    p2d: 'Chaque hôpital ou CRTS est vérifié par un administrateur avant de pouvoir alerter un seul donneur.',
    p3k: 'Sécurité médicale',
    p3t: 'Règles de santé appliquées automatiquement',
    p3d: 'Âge (18–65 ans), poids (50 kg minimum) et délai entre deux dons (60 jours pour les hommes, 90 pour les femmes) sont vérifiés après chaque don confirmé.',
    closingTitle: 'Votre groupe sanguin est peut-être la poche qui manque aujourd’hui à un hôpital.',
    closingText:
      'Créez votre profil de donneur en une minute, ou connectez-vous avec un compte de démonstration.'
  },
  soon: {
    short: 'Bientôt',
    badge: 'En cours de développement',
    intro: 'Cet écran est prévu dans BloodLink. Il sera branché dès que le service correspondant sera prêt.',
    planned: 'Ce qui est prévu',
    back: 'Retour à l’accueil',
    appointments: {
      title: 'Mes rendez-vous',
      text: 'Réserver un créneau de don dans un centre vérifié, au lieu de venir sans prévenir.',
      points: [
        'Choisir un centre et un créneau libre',
        'Recevoir un rappel la veille',
        'Annuler ou déplacer en un clic'
      ]
    },
    precheck: {
      title: 'Pré-questionnaire',
      text: 'Vérifier avant de se déplacer les contre-indications temporaires (voyage, tatouage, traitement…).',
      points: [
        'Questions courtes avant chaque don',
        'Résultat indicatif : le médecin du centre décide',
        'Délais d’attente expliqués'
      ]
    },
    impact: {
      title: 'Mon impact et mes badges',
      text: 'Voir ce que vos dons ont apporté et partager votre engagement.',
      points: [
        'Nombre de dons et de patients aidés',
        'Badges de fidélité',
        'Carte à partager sur les réseaux sociaux'
      ]
    },
    checkin: {
      title: 'Accueil des donneurs',
      text: 'Enregistrer l’arrivée d’un donneur au centre avec son code ou son QR code.',
      points: ['Recherche par code donneur', 'Scan du QR code', 'Lien direct vers la confirmation du don']
    },
    centerAppointments: {
      title: 'Rendez-vous du centre',
      text: 'Voir et gérer les créneaux réservés par les donneurs.',
      points: ['Planning des créneaux de la semaine', 'Capacité par créneau', 'Marquer présent ou absent']
    },
    audit: {
      title: 'Journal d’audit',
      text: 'Tracer les actions sensibles : validations, modérations, changements de stock.',
      points: [
        'Liste filtrable par date et par utilisateur',
        'Export CSV',
        'Conservation pour la traçabilité'
      ]
    }
  },
  ui: {
    legal:
      'Le don de sang au Maroc est volontaire et gratuit (loi 03-94) : ne payez jamais et n’acceptez jamais d’argent. BloodLink fait une présélection : l’aptitude finale est décidée par le médecin du centre.',
    needBlood: {
      title: 'Besoin de sang pour vous ou un proche ?',
      text: 'Tout membre peut publier une demande, sans attendre un centre. Les donneurs compatibles proches sont alertés, et votre numéro n’est montré qu’à ceux qui acceptent. Le don est toujours gratuit : signalez toute demande d’argent.',
      button: 'J’ai besoin de sang'
    },
    donor: {
      lastDonation: 'Dernier don : {{date}}',
      noDonation: 'Aucun don enregistré',
      rule: 'Règle : {{interval}} jours entre deux dons, {{max}} dons maximum sur 12 mois.',
      alertsFor: 'Alertes pour le groupe {{type}} dans un rayon de {{km}} km.',
      availableFor: 'Disponible pour les alertes',
      alertsSubtitle:
        'Seules les demandes compatibles avec votre groupe, dans votre rayon, apparaissent ici.',
      deadline: 'Avant le {{date}}',
      privacy: 'Position exacte confidentielle (loi 09-08)',
      impactTitle: 'Votre impact',
      impactText: 'Chaque don confirmé par un centre est compté ici.',
      statDonations: 'Dons',
      statLitres: 'Litres donnés',
      statLives: 'Patients aidés (jusqu’à)',
      statNext: 'Prochain don',
      now: 'Maintenant',
      badgesLink: 'Badges et carte à partager',
      historySubtitle: '{{count}} don(s) vérifié(s) par un centre',
      verified: 'Vérifié',
      open: 'Ouvrir'
    },
    center: {
      stockTitle: 'Stock ABO/Rh en direct',
      stockSubtitle:
        'Stock en temps réel comparé à votre seuil. Sous le seuil, une demande préremplie vous est proposée.',
      pct: '{{pct}} % du seuil ({{threshold}} poches)',
      above: 'Au-dessus du seuil de {{threshold}}',
      prefill: 'Créer une demande préremplie',
      requestsSubtitle:
        'Suivez les donneurs alertés, les acceptations en direct, et confirmez les dons sur place.',
      cols: {
        types: 'Groupe',
        urgency: 'Urgence',
        deadline: 'Échéance',
        notified: 'Donneurs alertés',
        progress: 'Dons / besoin',
        action: 'Action'
      },
      follow: 'Suivre',
      notified: '{{count}} alerté(s)',
      units: '{{done}} / {{needed}} poches',
      checkinText: 'Saisissez ou scannez le code de la carte donneur (ex. BL00001).',
      find: 'Rechercher',
      codePlaceholder: 'BL00001',
      appointmentsText: 'Les créneaux réservés par les donneurs apparaîtront ici.'
    },
    admin: {
      kpiVerified: 'Centres vérifiés',
      kpiPending: 'Centres à valider',
      kpiHealth: 'Santé du stock national',
      kpiHealthHint: 'Moyenne des 8 groupes, en % du seuil',
      kpiBelow: 'Groupes sous le seuil',
      kpiBelowHint: 'sur 8 groupes sanguins',
      nationalSubtitle: 'Stock de chaque groupe en pourcentage du seuil minimal',
      target: 'Seuil : 100 %',
      regionalTitle: 'Santé des réserves par centre',
      regionalSubtitle: 'Couverture du stock de chaque centre par rapport à ses seuils',
      validationSubtitle:
        'Vérifiez les hôpitaux et les CRTS avant de leur permettre d’alerter des donneurs (UC6).',
      cols: {
        name: 'Centre / hôpital',
        address: 'Adresse',
        gps: 'Coordonnées GPS',
        status: 'Statut',
        actions: 'Actions'
      },
      processed: 'Traité',
      auditText:
        'Journal des inscriptions, mouvements de stock, alertes, dons et validations, exportable en CSV.',
      open: 'Ouvrir'
    }
  },
  errors: {
    notFound: 'Page introuvable',
    noRole: 'Votre compte n’a pas encore de rôle. Contactez un administrateur.'
  }
};

export default fr;
export type Messages = typeof fr;

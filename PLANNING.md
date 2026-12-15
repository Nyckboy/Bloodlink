# BloodLink v2 — Planification & évolution « Demandes communautaires »

> Complément au *Cahier des charges BloodLink v2.0* (décembre 2026).
> Équipe : Mouad Abbassid (Scrum Master + DevOps), Mohamed (Product Owner + Frontend), Amine (Backend).
> Période : 16/11/2026 → 05/02/2027 — 6 sprints de 2 semaines. Mise à jour : 14/12/2026 (début du sprint S2).

---

## 1. Pourquoi cette évolution

Dans la v2.0 du cahier des charges, **seul un agent de centre vérifié** peut publier une demande de sang.
Or, au Maroc, la majorité des appels réels viennent **des familles des patients** (WhatsApp, Facebook) :
c'est précisément le problème que BloodLink veut résoudre (§1 du cahier). Si la plateforme ne leur
donne pas de place, ils continueront à diffuser des messages non ciblés.

**Décision :** tout utilisateur authentifié — Donneur, Agent de centre ou Administrateur — peut
publier une **demande communautaire** pour lui-même ou un proche. **Tous les utilisateurs sont au
même niveau** pour ce module : aucune validation par un centre n'est requise, et chacun peut
répondre s'il est compatible et éligible.

Les **demandes de centre** (inventaire, `stock.low`, confirmation par l'agent) restent inchangées :
les deux circuits coexistent.

| | Demande de centre (existant) | Demande communautaire (nouveau) |
|---|---|---|
| Qui publie | `CENTER_AGENT` d'un centre vérifié | **Tout utilisateur connecté** |
| Validation préalable | Centre vérifié par l'Admin | Aucune |
| Qui répond | Donneurs compatibles | Tout utilisateur compatible et éligible |
| Qui confirme le don | L'agent du centre | L'auteur de la demande |
| Effet sur le stock | Stock du centre +1 | Aucun (don direct à l'hôpital du patient) |
| Garde-fous | Vérification du centre | Limite de 3 demandes ouvertes, signalement communautaire, téléphone masqué |

---

## 2. Nouvel acteur et nouveaux besoins fonctionnels

**Acteur ajouté — Demandeur** : rôle *fonctionnel* (pas un rôle Keycloak) ; tout utilisateur
authentifié qui publie une demande. Il hérite de « S'authentifier » («include»), comme les autres cas.

### 4.8 Community Request (nouveau module)

| ID | Exigence | Prio. | État |
|---|---|---|---|
| C-01 | Tout utilisateur authentifié publie une demande : patient, lien (moi / famille / ami / autre), groupe sanguin, poches (1–10), urgence, hôpital, ville, téléphone, date limite, détails. | P1 | ✅ fait |
| C-02 | Les donneurs **compatibles (ABO/Rh), éligibles, disponibles et proches** (rayon GPS, sinon même ville) sont comptés et alertés. | P1 | ✅ fait (alerte in-app) |
| C-03 | Fil « Demandes communautaires » visible par tous les rôles, filtre « Compatible avec moi ». | P1 | ✅ fait |
| C-04 | Un donneur compatible accepte / refuse ; l'acceptation vérifie l'éligibilité (âge, poids, 56 jours). | P1 | ✅ fait |
| C-05 | Le **téléphone du demandeur n'est révélé qu'aux donneurs ayant accepté** (loi 09-08). | P1 | ✅ fait |
| C-06 | L'auteur voit les donneurs en route, confirme chaque don ; clôture auto quand l'objectif est atteint. | P1 | ✅ fait |
| C-07 | Clôture manuelle (couverte / annulée) et **expiration automatique** à la date limite. | P1 | ✅ fait |
| C-08 | Anti-spam : max 3 demandes ouvertes par utilisateur ; signalement ; suspension après 3 signalements. | P2 | ✅ fait |
| C-09 | Un don confirmé démarre la période de récupération du donneur (`dernier_don`). | P2 | ✅ fait |
| C-10 | Liste publique anonymisée partageable (`/api/community/public`) + bouton « Partager ». | P3 | ✅ fait (API + partage) |
| C-11 | Notification push / email (Firebase, SMTP) via l'événement `community.request.created`. | P2 | ⏳ S3 |
| C-12 | Modération Admin : file des demandes signalées, réactivation / suppression. | P3 | ⏳ S4 |

### Ajouts au modèle de données (§8)

| Entité | Service cible | Attributs principaux |
|---|---|---|
| CommunityRequest | request-service | id, requesterId, patientName, relation, bloodType, unitsNeeded, urgency, hospitalName, city, location, contactPhone, deadline, notifiedCount, status (OUVERTE / COUVERTE / ANNULEE / EXPIREE / SUSPENDUE), reportCount |
| CommunityResponse | request-service | id, requestId, donorId, status (ACCEPTED / DECLINED / DONATED), respondedAt — unique (requestId, donorId) |
| CommunityReport | request-service | id, requestId, reporterId, reason — unique (requestId, reporterId) |

### Ajouts au catalogue d'événements (§7)

| Événement | Producteur | Consommateurs | Rôle |
|---|---|---|---|
| `community.request.created` | request-service | matching-service → notification-service | Alerter les donneurs compatibles proches |
| `community.response` | request-service | notification-service | Prévenir l'auteur en temps réel (WebSocket) |
| `community.donation.confirmed` | request-service | donor-service, reward-service | Historique, éligibilité, badges |
| `community.request.reported` | request-service | notification-service (admin) | Modération |

---

## 3. Ce qui est livré dans `bloodlink-v2` (même structure que le projet)

```
bloodlink-v2/
├── src/
│   ├── config/db.js                      ← + tables community_requests / _responses / _reports + données de démo
│   ├── controllers/
│   │   ├── authController.js             (inchangé)
│   │   ├── platformController.js         (inchangé)
│   │   └── communityController.js        ← NOUVEAU : feed, mine, create, respond, donated, close, report, public
│   ├── routes/
│   │   ├── authRoutes.js / platformRoutes.js (inchangés)
│   │   └── communityRoutes.js            ← NOUVEAU : /api/community/* (authentifié, sans requireRole)
│   ├── utils/
│   │   ├── eligibility.js                (réutilisé : compatibilité ABO/Rh + éligibilité)
│   │   └── geo.js                        ← NOUVEAU : distance Haversine + proximité (rayon / ville)
│   └── server.js                         ← + app.use('/api/community', communityRoutes)
└── public/
    ├── index.html                        ← + section « Community Requests », modale « I Need Blood », tiroir donneurs
    └── js/app.js                         ← + module « 4. Community Blood Requests », menu commun à tous les rôles
```

### API

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/api/community/public` | public | Demandes ouvertes anonymisées (partage) |
| GET | `/api/community/feed?scope=all\|compatible` | connecté | Demandes des autres utilisateurs |
| GET | `/api/community/mine` | connecté | Mes demandes + donneurs ayant répondu |
| POST | `/api/community` | connecté | Publier une demande |
| POST | `/api/community/:id/respond` | connecté | `{ action: "ACCEPTED" \| "DECLINED" }` |
| POST | `/api/community/:id/responses/:responseId/donated` | auteur (ou admin) | Confirmer un don |
| POST | `/api/community/:id/close` | auteur (ou admin) | `{ reason: "FULFILLED" \| "CANCELLED" }` |
| POST | `/api/community/:id/report` | connecté | Signaler une fausse demande |

---

## 4. Planning révisé (6 sprints)

Le module communautaire est intégré au **sprint S2 « Demandes et matching »**, sans décaler la soutenance.
Les nouvelles fonctionnalités issues de la recherche (§7 à §9) sont réparties sur S2 → S4.
Le MVP (P1) passe en premier ; les P3 sont abandonnés en cas de retard (§14).

| Sprint | Période | Contenu | Statut |
|---|---|---|---|
| **S0 · Cadrage et socle** | 16/11 – 27/11/2026 | Analyse, comparaison des méthodes, maquettes Figma, UML, dépôt Git, Docker Compose, Gateway, Keycloak, RabbitMQ. | ✅ terminé |
| **S1 · Donneurs et stocks** | 30/11 – 11/12/2026 | Auth (JWT), profil donneur, éligibilité, stocks par centre, validation des centres, écrans. | ✅ terminé (monolithe Express) |
| **S2 · Demandes, matching & communauté** | 14/12 – 25/12/2026 | request-service + matching-service (PostGIS) ; module communautaire C-01 → C-10 ; **conformité médicale M-01 → M-04** (règles marocaines, don au centre) ; premiers événements RabbitMQ ; carte Leaflet. | 🔄 en cours — communauté livrée dans `bloodlink-v2` |
| **S3 · Notifications & parcours du don** | 28/12/2026 – 08/01/2027 | notification-service (push Firebase, email, WebSocket) ; C-11 ; **F-01 « Où est allé mon sang ? »** ; **F-02 rendez-vous** ; **F-03 pré-questionnaire** ; OpenTelemetry. | ⏳ |
| **S4 · Partage social & fidélisation** | 11/01 – 22/01/2027 | reward-service (rappels, badges) ; **S-01 → S-05 carte de partage « style Strava »**, parrainage, défis d'équipe ; C-12 modération ; Prometheus / Grafana ; serveur de test. | ⏳ |
| **S5 · Stabilisation et soutenance** | 25/01 – 05/02/2027 | Tests de non-régression, FR/AR, déploiement final, rapport, vidéo, répétition de la démo. | ⏳ |

### Backlog détaillé du sprint S2 (14/12 → 25/12)

| # | User story | Points | Responsable | Prio |
|---|---|---|---|---|
| US-20 | En tant qu'utilisateur, je publie une demande de sang pour moi ou un proche. | 5 | Amine (API) + Mohamed (modale) | P1 |
| US-21 | En tant que donneur, je vois les demandes communautaires et je filtre celles compatibles avec moi. | 3 | Mohamed | P1 |
| US-22 | En tant que donneur compatible, j'accepte une demande et j'obtiens le téléphone du demandeur. | 3 | Amine | P1 |
| US-23 | En tant que demandeur, je vois qui vient et je confirme chaque don ; la demande se ferme seule. | 5 | Amine + Mohamed | P1 |
| US-24 | En tant que membre, je signale une fausse demande ; elle est suspendue après 3 signalements. | 2 | Amine | P2 |
| US-25 | En tant qu'agent de centre, je crée une demande urgente et le matching PostGIS trouve les donneurs. | 8 | Amine | P1 |
| US-26 | Découper le monolithe : `request-service` (demandes centre + communauté) derrière la Gateway. | 8 | Mouad | P1 |
| US-27 | Publier `donors.matched` et `community.request.created` dans RabbitMQ (`@bloodlink/events`). | 5 | Mouad | P1 |
| US-28 | Carte Leaflet des demandes ouvertes (distance seulement, jamais la position du donneur). | 3 | Mohamed | P2 |
| US-29 | Tests Jest/Supertest du module communautaire (≥ 60 % de couverture). | 3 | Amine | P1 |

**Vélocité cible :** ~45 points. **Definition of Done :** code revu en PR par un autre membre, tests verts dans Jenkins, endpoint documenté en OpenAPI, démo validée par le PO.

### Jalons

| Date | Jalon |
|---|---|
| 18/12/2026 | Démo interne du module communautaire (fait en avance dans `bloodlink-v2`) |
| 25/12/2026 | Revue de sprint S2 avec l'encadrant |
| 08/01/2027 | Notification push reçue sur téléphone pour une demande communautaire |
| 22/01/2027 | Version complète déployée sur le serveur de test |
| 05/02/2027 | Soutenance |

---

## 5. Risques ajoutés (§14)

| Risque | Impact | Mitigation |
|---|---|---|
| Fausses demandes / arnaques (demande d'argent) | Élevé | Email vérifié, 3 demandes ouvertes max, signalement + suspension auto, avertissement « BloodLink ne demande jamais d'argent », journal d'audit. |
| Exposition des numéros de téléphone | Élevé | Téléphone révélé uniquement aux donneurs ayant accepté ; position exacte jamais transmise. |
| Don confirmé par un particulier (non médical) | Moyen | Le don communautaire ne modifie aucun stock ; il ne fait que démarrer la période de récupération du donneur (protection). |
| Doublons avec les demandes de centre | Faible | Fils séparés ; en S4, un agent pourra rattacher une demande communautaire à son centre. |

---

## 6. Scénario de démonstration (soutenance)

1. **Salma** (donneuse) ouvre « I Need Blood » : son frère a besoin de 2 poches A+ à la Clinique Agdal.
2. Le système compte les donneurs compatibles (O−, O+, A−, A+), éligibles et à Rabat → « 3 donneurs alertés ».
3. **Youssef** (O−) voit la demande marquée « Compatible avec vous », clique « I Can Donate » → il reçoit le téléphone de Salma.
4. **Omar** (B−) voit la même demande en « Not compatible · Share » : il la partage au lieu d'y répondre.
5. Salma ouvre « Donors », confirme le don de Youssef ; à la 2ᵉ confirmation la demande passe **Couverte**.
6. Le tableau de bord Admin affiche l'action dans le journal d'audit.

Comptes de démo (mot de passe `BloodLink2026!`) : `donneur@bloodlink.ma`, `salma@bloodlink.ma`,
`omar@bloodlink.ma`, `centre@bloodlink.ma`, `admin@bloodlink.ma`.

---

## 7. Conformité au système médical marocain (obligatoire)

**Oui, la plateforme doit respecter le système médical.** BloodLink est un outil de **mise en relation et
de coordination** : il ne prélève rien, ne pose aucun diagnostic et ne décide pas à la place du médecin.
Le dernier mot sur l'aptitude d'un donneur revient toujours à l'entretien médical au centre de transfusion.

### Ce que dit le cadre (recherche du 14/12/2026)

| Règle | Source | Impact sur BloodLink |
|---|---|---|
| Don **volontaire, bénévole et gratuit** ; aucune rémunération du donneur (loi n° 03-94). | SNRT News, Le Matin | Interdire toute demande d'argent ; message d'avertissement ; signalement « demande d'argent » prioritaire. |
| Intervalle minimal : **2 mois pour les hommes, 3 mois pour les femmes** ; maximum **5 dons/an (H)** et **3 dons/an (F)** (décret cité par Le360 ; CNTS cité par Hespress). | Le360, SNRT, Hespress | ⚠️ Le code actuel applique **56 jours pour tous** : à corriger (M-01). Chiffres à valider avec le CNTS. |
| Le sang est prélevé dans un **CRTS / banque de sang hospitalière**, pas au chevet du patient. | Pratique CNTS / CRTS | Une demande communautaire doit orienter le donneur vers **le centre de collecte** qui dessert l'hôpital (M-02). |
| Réforme : une future **Agence marocaine du sang et de ses dérivés** doit remplacer CNTS / CRTS (projet 2022, adoption non vérifiée). | Médias24 | Garder le nom de l'organisme configurable. |
| Données de santé = données sensibles (loi 09-08, CNDP). | Cahier §5 | Consentement explicite ; déclaration CNDP ; groupe sanguin jamais publié sans accord. |

### Nouvelles exigences « M » (médical)

| ID | Exigence | Prio. | Sprint |
|---|---|---|---|
| M-01 | Éligibilité selon le sexe : 60 j (H) / 90 j (F) entre deux dons, plafond annuel 5 (H) / 3 (F), âge 18–65, poids ≥ 50 kg. Paramètres dans un fichier de configuration validé par le CNTS. | P1 | S2 |
| M-02 | Une demande communautaire est **rattachée à un centre vérifié** (CRTS ou banque de sang hospitalière) choisi dans une liste ; le donneur reçoit l'adresse du centre, pas seulement l'hôpital. | P1 | S2 |
| M-03 | Le don communautaire n'est **validé officiellement que par l'agent du centre** ; la confirmation du demandeur devient « donneur arrivé » (signal, pas preuve médicale). | P1 | S2 |
| M-04 | Mentions légales visibles : « Le don est gratuit (loi 03-94) », « L'aptitude finale est décidée par le médecin du centre », « BloodLink ne remplace pas un avis médical ». | P1 | S2 |
| M-05 | Le pré-questionnaire (F-03) **prépare** l'entretien mais ne refuse jamais définitivement un donneur : il affiche « à vérifier au centre ». | P1 | S3 |
| M-06 | Journal d'audit immuable de toute action sur des données de santé ; export pour la CNDP. | P2 | S4 |

---

## 8. Fonctionnalités inspirées des autres plateformes

Recherche menée sur les applications Red Cross (États-Unis), NHS Give Blood (Royaume-Uni), Lifeblood
(Australie), Canadian Blood Services, OneBlood, l'outil « Dons de sang » de Facebook, ainsi que sur des
avis d'utilisateurs et des études (JMIR 2024/2025, Transfusion Medicine).

> **Note :** Reddit n'a pas pu être consulté (accès bloqué pour l'outil de recherche et pour le navigateur).
> Les « manques » ci-dessous viennent des avis des stores, de Trustpilot, de la presse et d'études.
> À compléter à la main par l'équipe : r/Blooddonors, r/Morocco, r/RedCross (mots-clés « app », « wish », « annoying »).

### Ce que les utilisateurs reprochent aux autres systèmes → notre réponse

| Problème constaté | Où | Réponse BloodLink |
|---|---|---|
| Le donneur ne sait jamais **à qui** son sang a servi → faible motivation à revenir. | Études ; programmes OneBlood, NHS, Suède, Croix-Rouge autrichienne créés pour ça | **F-01** notification « Votre sang est parti vers l'hôpital X » |
| Longues attentes au centre, rendez-vous ignorés. | Avis App Store Red Cross | **F-02** créneaux de rendez-vous + check-in |
| Refus sur place après le déplacement (traitement, tatouage, voyage…). | Avis BioLife ; JMIR 2024 (donneurs ajournés) | **F-03** pré-questionnaire la veille ; **F-04** parcours « donneur ajourné » |
| Badges « peu convaincants », gamification superficielle. | Avis Red Cross | **S-01 → S-05** partage social réel, défis d'équipe, impact concret |
| Arnaques : « payez et on vous donne du sang » sur les appels publics. | Odisha TV (Inde) ; étude « Pirates of Charity » (arXiv 2024) | Téléphone masqué, signalement, avertissement « don gratuit », M-04 |
| Appels WhatsApp non ciblés (91 % incompatibles). | Cahier §1 | Déjà traité : matching ABO/Rh + rayon |
| Applications uniquement en anglais / connexion obligatoire complexe. | Avis Trustpilot NHS | Interface FR / AR + darija simple ; connexion par téléphone (OTP) |

### Backlog « F » (parcours du don)

| ID | Fonctionnalité | Prio. | Sprint |
|---|---|---|---|
| F-01 | **« Où est allé mon sang ? »** — quand l'agent sort une poche du stock vers un hôpital, le donneur reçoit une notification (hôpital, date, jamais l'identité du patient). Événement `donation.dispatched`. | P2 | S3 |
| F-02 | **Rendez-vous** : le centre publie des créneaux ; le donneur réserve, annule, reçoit un rappel J-1 ; le centre voit la file du jour. | P2 | S3 |
| F-03 | **Pré-questionnaire** (5 min, la veille) : médicaments, tatouage récent, voyage, grossesse… → « vous pouvez venir » ou « à vérifier au centre ». | P2 | S3 |
| F-04 | **Donneur ajourné** : date de retour calculée, rappel, et en attendant il peut aider (partager des demandes, recruter). | P3 | S4 |
| F-05 | **Carte de donneur numérique** avec QR code : l'agent scanne → check-in et confirmation du don en 1 clic. | P2 | S3 |
| F-06 | **Carte Leaflet** des centres + collectes mobiles (campagnes Ramadan, été, universités). | P2 | S2 |
| F-07 | **Mode SMS** pour les donneurs sans smartphone (alerte + réponse « OUI 123 »). | P3 | après PFA |

---

## 9. Partage social « style Strava » (nouvelle idée)

**Idée :** comme Strava génère une carte de son activité à publier en story Instagram, BloodLink génère une
**image à partager après chaque don confirmé**. Le donneur devient ambassadeur : chaque story montre à ses
amis qu'on peut donner et les invite à s'inscrire.

**Ce que dit la recherche :**
- Strava génère un **sticker transparent** (stats + tracé) que l'utilisateur pose sur sa propre photo dans Instagram ; les statistiques masquées n'apparaissent pas (support Strava, BikeRadar 2025).
- Un essai randomisé néerlandais (JMIR 2025) montre que l'engagement sur les réseaux sociaux améliore surtout la **fidélisation** des donneurs ; une étude israélienne (2024, 907 donneurs) montre qu'ils sont prêts à recruter d'autres donneurs. Aucune étude ne mesure directement l'effet d'un « badge à partager » sur le recrutement : **on mesurera nous-mêmes** (lien de parrainage).

### Maquette de la carte (1080 × 1920, format story)

```
┌──────────────────────────────┐
│  🩸 BloodLink                 │
│                              │
│   DON N° 6                   │  ← compteur personnel
│   450 ml · 14 déc. 2026      │
│                              │
│   ≈ 18 vies aidées           │  ← « jusqu'à 3 vies par don » (formule OMS/centres)
│   2,7 L donnés au total      │
│   Série : 3 dons à l'heure   │  ← régularité, comme une « streak »
│                              │
│   🏅 Donneur Urgence          │  ← badge débloqué
│                              │
│   Prochain don : 14 fév.     │
│   ▢ QR → bloodlink.ma/j/YOU6 │  ← lien de parrainage
└──────────────────────────────┘
```

### Backlog « S » (social)

| ID | Fonctionnalité | Prio. | Sprint |
|---|---|---|---|
| S-01 | **Générer la carte** côté navigateur (`<canvas>` → PNG) après chaque don confirmé : fond plein **ou** sticker transparent (comme Strava). | P2 | S4 |
| S-02 | **Partager** via Web Share API (Instagram, WhatsApp, Facebook) ; repli « télécharger l'image ». | P2 | S4 |
| S-03 | **Confidentialité par défaut** : groupe sanguin, ville et centre **masqués** ; le donneur coche ce qu'il veut afficher (loi 09-08). Aucune info patient, jamais. | P1 | S4 |
| S-04 | **Parrainage** : lien / QR personnel ; tableau « 3 amis inscrits grâce à vous, 1 a déjà donné ». Mesure l'effet réel du partage. | P2 | S4 |
| S-05 | **Défis d'équipe** : université (EMSI), entreprise, quartier ; classement mensuel ; défi « Ramadan » et « été » (périodes de pénurie, cahier §1). | P3 | S4 |
| S-06 | **Mur des remerciements** : l'auteur d'une demande communautaire peut laisser un merci public (anonymisé) visible sur la carte du donneur. | P3 | après PFA |

**Règles :** pas de classement par nombre de dons sans plafond médical (on n'encourage jamais à donner plus
souvent que M-01) ; on valorise la **régularité** (« à l'heure à chaque date d'éligibilité »), pas la quantité.

---

## 10. Backlog consolidé et priorités (MVP d'abord)

| Sprint | Points | User stories |
|---|---|---|
| **S2** (en cours) | ~50 | US-20 → US-29 (§4) + M-01, M-02, M-03, M-04, F-06 |
| **S3** | ~45 | notification-service, C-11, F-01, F-02, F-03, F-05, M-05 |
| **S4** | ~45 | reward-service, S-01, S-02, S-03, S-04, F-04, C-12, M-06, S-05 si le temps le permet |
| **S5** | — | Gel des fonctionnalités ; traduction FR/AR ; tests ; soutenance |

**Si l'équipe prend du retard**, on abandonne dans cet ordre : S-05 → F-04 → F-07 → S-06 → C-12.
On ne sacrifie jamais : M-01 → M-04 (sécurité médicale), C-05 (vie privée), S-03 (confidentialité du partage).

---

## 11. Sources de la recherche

**Règles médicales et légales (Maroc)**
- [Le360 — Conditions pour être donneur](https://fr.le360.ma/societe/don-de-sang-quelles-sont-les-conditions-a-remplir-pour-etre-donneur_YTAGKVYLCBCZBKTN77C7WKO6RA/)
- [SNRT News — Le stock national couvre à peine trois jours](https://snrtnews.com/fr/article/le-stock-national-de-sang-couvre-a-peine-trois-jours-61212)
- [Hespress — « 0 donneur » les jours de match](https://fr.hespress.com/292351-don-de-sang-0-donneur-les-jours-de-match-du-maroc-au-mondial.html)
- [Médias24 — Future Agence marocaine du sang](https://medias24.com/2022/12/09/la-future-agence-marocaine-du-sang-et-de-ses-derives-remplacera-le-cnts-et-les-crts/)
- [Le Matin — Les centres de transfusion sanguine](https://lematin.ma/journal/2020/citoyens-se-sang-dencre-centres-transfusion-sanguine/332669.html)
- [Adala (ministère de la Justice) — Loi 03-94, texte arabe](https://adala.justice.gov.ma/api/uploads/2024/02/12/التبرع%20بالدم%20البشري%20وأخذه%20واستخدامه-1707737251786.pdf)

**Autres plateformes et avis d'utilisateurs**
- [Red Cross Blood Donor App](https://www.redcrossblood.org/blood-donor-app.html) · [Avis App Store](https://apps.apple.com/us/app/blood-donor-american-red-cross/id911428916) · [Avis JustUseApp](https://justuseapp.com/en/app/911428916/blood-donor-american-red-cross/reviews)
- [NHS — SMS quand le sang part à l'hôpital](https://www.blood.co.uk/news-and-campaigns/news-and-statements/blood-donors-texted-when-their-blood-goes-to-hospitals/) · [OneBlood Journey](https://www.oneblood.org/journey) · [Suède — SMS quand le sang sauve une vie](https://www.everplans.com/articles/swedish-blood-donors-get-a-text-message-when-their-blood-saves-a-life)
- [Facebook — 100 millions d'inscrits aux alertes de don](https://about.fb.com/news/2021/06/100-million-people-signed-up-for-blood-donation-notifications/)
- [Odisha TV — Arnaque « payez et recevez du sang »](https://odishatv.in/news/crime/-pay-online-and-get-blood-cyber-fraudsters-targetting-people-in-need-amid-covid-pandemic-158694) · [arXiv — Pirates of Charity](https://arxiv.org/abs/2412.15621)

**Gamification et réseaux sociaux**
- [JMIR Human Factors 2024 — App gamifiée pour donneurs ajournés](https://humanfactors.jmir.org/2024/1/e50086)
- [JMIR 2025 — Essai randomisé Facebook et donneurs](https://www.jmir.org/2025/1/e64740)
- [Strava — Partager en sticker transparent](https://support.strava.com/en-us/articles/17718841-how-do-i-share-my-strava-activity-to-instagram-stories-as-a-transparent-sticker) · [BikeRadar — Sticker Stats 2025](https://www.bikeradar.com/news/strava-sticker-stats-spring-2025-updates)

---

## 12. État d'implémentation dans `bloodlink-v2` (14/12/2026)

Le prototype est un monolithe Express (même structure que le projet d'origine) ; les éléments marqués
« cible » relèvent de l'architecture microservices du cahier des charges et restent à faire par l'équipe.

| ID | Statut | Où dans le code |
|---|---|---|
| C-01 → C-10 | ✅ fait | `communityController.js`, `communityRoutes.js`, section « Community » de `app.js` |
| M-01 sexe / plafond annuel | ✅ fait | `config/medicalRules.js`, `utils/eligibility.js`, `services/donorStats.js` |
| M-02 demande rattachée à un centre vérifié | ✅ fait | `createRequest` (champ `center_id` obligatoire) |
| M-03 validation par le centre | ✅ fait | demandeur → « arrivé » ; centre → `confirmCommunityResponse` |
| M-04 mentions légales | ✅ fait | `LEGAL_NOTICES`, pied de page, refus des notes parlant d'argent |
| M-05 pré-questionnaire non bloquant | ✅ fait | `submitPrecheck` (résultat GO / CHECK, jamais de refus) |
| M-06 export d'audit | ✅ fait (CSV) | `GET /api/platform/admin/audit.csv` |
| F-01 « Où est allé mon sang ? » | ✅ fait | sortie de stock avec hôpital → FIFO sur les dons → notification |
| F-02 rendez-vous + rappel J-1 | ✅ fait | créneaux horaires, 4 places, `services/scheduler.js` |
| F-03 pré-questionnaire | ✅ fait | 7 questions, valable 3 jours, visible par l'agent |
| F-04 donneur ajourné | 🟡 partiel | date de retour + notification « éligible à nouveau » ; pas de parcours dédié |
| F-05 carte donneur QR | ✅ fait | code `BL000xx` + QR ; check-in par code côté centre |
| F-06 carte Leaflet | ✅ fait | carte des centres dans « Book a donation » |
| F-07 SMS | ⏳ après PFA | — |
| S-01 carte story / sticker | ✅ fait | `generateShareCard` (canvas 1080×1920) |
| S-02 partage | ✅ fait | Web Share API, repli téléchargement |
| S-03 confidentialité par défaut | ✅ fait | 4 cases, tout masqué par défaut |
| S-04 parrainage | ✅ fait | lien `?ref=CODE`, compteur invités / ayant donné |
| S-05 défis d'équipe, S-06 mur des remerciements | ⏳ S4 / après PFA | — |
| C-11 / C-12, notification-service, RabbitMQ, Keycloak, push Firebase, FR/AR | ⏳ cible | notifications in-app (`services/notify.js`) en attendant |

---

## 13. Sprint « web uniquement, coût zéro » (15/12/2026)

Décision de l'équipe : la plateforme reste **100 % web** (application installable PWA, pas d'application
mobile native) et **ne coûte rien** : aucun service payant (SMS, WhatsApp Business, Firebase payant, carte payante).

| ID | Livré | Remplace / apporte |
|---|---|---|
| Z-01 Sécurité | ✅ helmet + CSP, limites de débit, taille des requêtes, erreurs JSON, secret JWT obligatoire en production | — |
| Z-02 Prévision des pénuries | ✅ moyenne pondérée 7 j / 28 j sur `stock_movements` ; « vide dans ~N jours » ; invitation hebdomadaire des donneurs éligibles du même groupe | « wow » de la soutenance, sans service d'IA payant |
| Z-03 Badge « Vérifié par le centre » | ✅ le centre confirme le patient ; les demandes vérifiées passent en premier | remplace la vérification par SMS (payante) |
| Z-04 PWA | ✅ manifeste, icônes, service worker, coque hors ligne (aucune donnée de santé en cache) | remplace l'application mobile |
| Z-05 Web push | ✅ VAPID (`web-push`), désactivé à la déconnexion | remplace Firebase / SMS |
| Z-06 Tests + CI | ✅ 28 tests Jest/Supertest, GitHub Actions (Node 20 et 22) | qualité, preuve pour le jury |

**Reste à faire (gratuit)** : découper `app.js` en modules puis retirer `'unsafe-inline'` de la CSP ;
interface FR / AR ; défis d'équipe (S-05) ; tableau de bord national pour le ministère.
**Limite connue** : l'audit npm signale `tar` (dépendance d'installation de `sqlite3`, pas utilisée à
l'exécution) ; aucune correction compatible pour l'instant, l'étape CI est donc informative.

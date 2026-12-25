# FILORBE – Personal Workspace · Plan de développement par phases

| | |
|---|---|
| **Version du document** | 1.1 – corbeille (D07), Google différé et facultatif (D10), signature préparée (D15), `propose_task_update` |
| **Date** | 12 novembre 2026 |
| **Statut** | Plan proposé. **Rien ne démarre avant validation explicite**. |
| **Base** | Phasage du §CdC 21 (7 phases), complété d'une **phase 0** et de quelques déplacements justifiés (§1) |
| **Documents liés** | `ARCHITECTURE.md` (D01–D18) · `RISKS.md` · `SECURITY.md` §15 (tests S-xx) · `DATABASE.md` §8 |

> **Estimations** : indicatives (±40 %), exprimées en jours de travail effectif, hors temps de validation et d'attente. Elles servent à comparer les phases, pas à promettre des dates.

---

## 1. Ajustements proposés au phasage du cahier des charges

| # | Constat (cf. `ARCHITECTURE.md` §15) | Ajustement |
|---|---|---|
| A1 | Aucune vérification technique préalable alors que plusieurs choix reposent sur des versions très récentes (R01, R02, R04). | **Phase 0** : décisions + spikes jetables SP1–SP5. |
| A2 | §21 place les **sauvegardes en phase 7**, mais les migrations (phase 1) exigent une sauvegarde préalable et les données réelles arrivent dès la phase 2 (C15, R05, R06). | Le **moteur de sauvegarde** (backup cohérent, vérification, pré-migration, restauration technique) est livré en **phase 1** ; l'interface complète, la planification et la restauration guidée en phase 7. |
| A3 | Le **tableau de bord** (§11), les **archives**, les **raccourcis clavier configurables** (§14.3) et les **paramètres** ne figurent dans aucune phase (C16). | Tableau de bord → fin de phase 3 ; archives → phase 2 (projets) et 3 (tâches) ; raccourcis configurables → phase 4 ; paramètres par accrétion, chaque phase ajoute les siens. |
| A4 | Le schéma de §19 est livré par **migrations par lot** : `0001_init` (cœur) en phase 1, `0002_mcp` en phase 5, `0003_sync` en phase 6. Les tables cœur sont créées d'emblée pour éviter des reconstructions de tables liées par clés étrangères. | Voir `DATABASE.md` §3 et §8. |
| A5 | Le critère « installée et désinstallée proprement » (§22) ne se vérifie qu'à la fin. | Un **installeur minimal** est produit dès la phase 1 et réinstallé à chaque phase (détecte tôt les problèmes de fuses, ASAR, module natif). |
| A6 | **D07 révisée** : suppression par corbeille (suppression logique, restauration, purge confirmée). | Schéma complet dès `0001_init` (colonnes `deleted_at`, table `deletion_batches`, `secure_delete`, `auto_vacuum`) ; `TrashService` et page **Archives → Corbeille** en phase 2 (projets, notes, pièces jointes) puis phase 3 (tâches, événements) ; tests S-31 à S-34. |
| A7 | **D15** : signature ultérieure sans refonte du build. | Phase 1 : point d'extension `sign.cjs` (mode `none`), `verify-signature`, identité d'installeur figée ; SP3 teste la chaîne avec un certificat de test jetable ; phase 7 : revue + guide d'ajout de la signature (`ARCHITECTURE.md` §13.1). |
| A8 | **D10** : Google facultatif. | Aucune dépendance, aucun schéma, aucun canal, aucun `SecretStore` Google avant la phase 6 ; **phase 6 réalisable après la v1.0** (point P1) ; critère §22 sur les conflits conditionnel (C17). |
| A9 | Ajout validé : `propose_task_update`. | Phase 5 (opération `task.update`, outil, revue « Clôture de tâche », tests). |

---

## 2. Règles communes à toutes les phases

**Définition de « terminé »** (§CdC 21 : « aucune phase terminée sans validation des tests ») :

1. Tous les tests de la phase passent (unitaires, intégration, e2e, sécurité S-xx listés).
2. Lint, vérification de types, `dependency-cruiser` (règles de couches) verts ; `npm audit --omit=dev` sans alerte critique.
3. Build **empaqueté** installé puis lancé sur Windows 11 ; parcours de la phase déroulé à la main.
4. Test de **sauvegarde → restauration** rejoué sur les données de la phase (à partir de la phase 1).
5. Migrations testées depuis la version précédente avec données réalistes.
6. Documentation de la phase à jour ; registre des risques et décisions révisé.
   *(à partir de la phase 1)* **Parcours sans Google** : l'application empaquetée, sans réseau, sans réglage ni paquet Google, déroule le parcours de la phase (S-35).
7. **Validation explicite** (démonstration + rapport de tests) avant d'entamer la phase suivante.

**Chantiers transversaux** : revue de sécurité de chaque nouvelle surface (canal IPC, outil MCP, chemin de fichier) ; **toute suppression passe par la corbeille** (jamais de `DELETE` hors `TrashService`) ; journalisation des opérations sensibles ; accessibilité clavier ; textes en français centralisés ; aucune fonctionnalité ne contourne le service métier.

**Environnement de développement** : `git init` ; `.gitignore` (dont `data/`, `backups/`, `exports/`, `logs/`, `.dev-data/`, `node_modules/`, `dist/`) ; `MONESPACE_DATA_DIR=./.dev-data` ; `.npmrc` (`save-exact`, `engine-strict`).

---

## 3. Phase 0 — Validation et spikes techniques *(nouvelle)* · ≈ 2–3 jours

**Objectif** : lever les incertitudes qui pourraient remettre en cause l'architecture, **avant** de bâtir dessus.

| Livrable | Détail |
|---|---|
| Arbitrage des décisions | D01–D18 (`ARCHITECTURE.md` §17) : **D01, D02, D09, D11 validées ; D07, D10, D15 amendées** ; reste D03–D06, D08, D12–D14, D16, D17, H2–H6, H8–H13 et le point P1 (`ARCHITECTURE.md` §17.1). |
| Dépôt initialisé | `git init`, premier commit des 9 documents, `.gitignore`, `.npmrc`. |
| **SP1** | `better-sqlite3` sous Node **et** Electron 45 : chargement, `backup()`, FTS5, `STRICT`, types. |
| **SP2** | `electron-vite` + Vite 8 + plugin React + Tailwind 4 : fenêtre vide, CSP, HMR. |
| **SP3** | Empaquetage NSIS avec fuses (`RunAsNode` off) et `asarUnpack` ; installation/désinstallation ; **chaîne prête pour la signature** : crochet `sign.cjs` en mode `none`, puis essai avec un **certificat de test auto-signé jetable** (ordre fuses → signature → installeur → vérification). |
| **SP4** | Serveur MCP minimal (`mcp-server.cjs`) lancé par Claude Code sous **Node système 24.21** (D02) ; connexion au pipe nommé ; **ACL du pipe**. |
| **SP5** | Aucun port TCP ouvert en fonctionnement normal (OAuth/loopback n'existe qu'en phase 6). |
| Contraintes OAuth Google | Documentées (`SECURITY.md` §8.5) ; aucune démarche Google requise à ce stade (D10). |
| Rapport de spikes | Résultats, versions retenues définitives, écarts → mise à jour des documents. Le code des spikes est **jeté**. |

**Porte de sortie** : SP1–SP5 verts ou décision de repli prise (ex. `node:sqlite`, exécutable SEA). **Les spikes sont la première écriture de code ; ils nécessitent un feu vert.**

---

## 4. Phase 1 — Fondation technique · ≈ 9–13 jours

**Objectif** : une application Electron sécurisée, installable, avec base, migrations, sauvegarde technique, IPC et navigation.

| Chantier | Contenu |
|---|---|
| Projet | Electron + React + TypeScript 6.0.3 + Tailwind 4 ; trois `tsconfig` ; ESLint/Prettier ; `dependency-cruiser` (règles de couches) ; Vitest ; Playwright (Electron). |
| Processus principal | Composition root ; instance unique ; dossier de données (`%APPDATA%\MonEspace`, refus réseau/OneDrive) ; journalisation (`electron-log`) ; protocoles `app://` et `attachment://` ; durcissement de fenêtre et de session (`SECURITY.md` §3). |
| Base | Interface `Db` ; PRAGMA ; **migration `0001_init`** (schéma cœur **dont la corbeille** : colonnes `deleted_at`/`deletion_batch_id`, `deletion_batches`, `secure_delete`, `auto_vacuum = INCREMENTAL` à la création) ; migrateur (checksum, refus de base plus récente) ; repositories de base ; `ActivityService`, `SettingsService`, `CategoriesService` + catégories système. |
| **Moteur de sauvegarde** *(A2)* | `backup()`, vérification d'intégrité, manifeste, sauvegarde **pré-migration**, restauration technique (sans interface finale). |
| IPC | `shared/ipc` : enveloppe `Result`, erreurs, `defineContract`, garde (expéditeur, Zod, débit) ; preload généré ; canaux `app:*` et `settings:*` ; événements `evt:*`. |
| Interface | `AppShell` en trois zones ; navigation latérale (9 rubriques, pages vides) ; panneau contextuel masquable ; thèmes clair/sombre **sans flash**, mémorisés ; réglage de taille de texte ; Paramètres (apparence). |
| Distribution | Installeur NSIS minimal avec fuses ; scripts `verify-fuses` et **`verify-signature`** ; **point d'extension de signature** (`scripts/sign.cjs` en mode `none`, `scripts/build-win.mjs`, `electron-builder.yml` + fusion facultative d'un fichier de signature non versionné) ; **identité de l'installeur figée** (`appId`, éditeur, métadonnées) ; SHA-256 publié (D15). |

**Tests de la phase** : migration (zéro → 0001) **rejouée sur le DDL de `DATABASE.md`**, refus de base future, PRAGMA effectifs (dont `secure_delete`, `auto_vacuum`) ; S-35 (aucun réseau ni Google) ; S-36 (mode `none` ⇒ `NotSigned` signalé) ; sauvegarde → vérification → restauration ; S-01 à S-08, S-26, S-29 ; mémorisation du thème après redémarrage ; arrêt brutal en pleine écriture ; installation/désinstallation propres.

**Critères d'acceptation** : l'application s'installe, démarre en < 2 s, affiche les trois zones, change et mémorise le thème, rejette tout canal IPC non déclaré, sauvegarde et restaure une base de test.

**Risques traités** : R01, R05, R06, R21, R23. **Décisions requises** : D03, D04, D08, D17 *(D15 validée)*.

---

## 5. Phase 2 — Projets et carnet de bord · ≈ 14–20 jours

**Objectif** : l'application sert déjà de carnet de bord utilisable au quotidien.

| Chantier | Contenu |
|---|---|
| Services | `ProjectsService` (cycle de statuts, archivage/désarchivage), **`TrashService`** (mise à la corbeille par lots, restauration y compris « vers À trier », purge en deux temps, blobs, expurgation, statistiques — pour projets, notes, pièces jointes), `NotesService` (observations/notes, résolution, rattachement, révisions), `TagsService`, `AttachmentService` + `PathGuard`, `SearchService` (écriture de l'index). |
| Interface | Liste et fiche projet (onglets Présentation, Carnet, Notes, Documents, Historique, Avancement) ; carnet de bord global et par projet (chronologique, filtres date/catégorie/mot, pagination à clé, virtualisation) ; **capture rapide** (raccourci intra-application) ; rubrique **À trier** ; éditeur Markdown (CodeMirror 6) + aperçu assaini ; pièces jointes (dialogue, glisser-déposer, aperçu d'images) ; page **Archives** (projets) avec l'onglet **Corbeille** (liste des lots, contenu, restauration, purge avec aperçu, « Vider la corbeille », volume occupé). |
| Sécurité | Rendu Markdown assaini, liens via `app:open-external`, protocole `attachment://`, types autorisés, plafonds, GC des blobs. |

**Tests de la phase** : création/modification/archivage de projet, archivage sans perte d'observations ; création/modification de note, **date de création immuable**, révisions ; capture sans projet puis rattachement ; **corbeille** : mise à la corbeille de projet (`with_content` et `detach`), restauration d'un bloc, restauration d'un enfant sous parent en corbeille (`IN_TRASH`, « vers À trier »), purge avec ses garde-fous (S-32, S-33), invisibilité partout (S-31, S-34) ; PathGuard et pièces jointes (S-10 à S-16) ; cohérence de l'index à chaque écriture (R16) ; sauvegarde/restauration avec pièces jointes.

**Critères d'acceptation** (§22) : projets créés et archivés ; chaque projet a un carnet de bord ; notes datées ; pièces jointes accessibles.

**Risques traités** : R15, R16, R22, R25, R26. **Décisions requises** : D06, D12, D16, D18 *(D07 amendée ; H8–H13 à confirmer)*.

---

## 6. Phase 3 — Tâches et agenda · ≈ 13–19 jours

| Chantier | Contenu |
|---|---|
| Services | `TasksService` (vues, transformation observation → tâche avec lien d'origine, clôture), `CalendarService` (CRUD, déplacement, tâche → événement), `ReminderService` + planificateur (rattrapage au démarrage ; rappels **inertes** pour une cible en corbeille), notifications Windows (AUMID) ; **corbeille des tâches et des événements** (`TrashService` étendu, restauration, purge ; liens et événements planifiés conservés). |
| Interface | Page **Mes tâches** (7 vues de §7.4) ; **Agenda** FullCalendar 6.1.22 (jour/semaine/mois, glisser-déposer, liste des tâches non planifiées déposables, filtre par projet, événements passés) ; événements « toute la journée » ; rappels ; **Tableau de bord** *(A3)* ; page Archives (tâches terminées). |
| Zone de notification | Selon D09. |

**Tests de la phase** : création/clôture de tâche ; observation → tâche sans perte de l'observation ; tâche → événement ; vues « aujourd'hui », « en retard »… autour des **changements d'heure** (R19) ; événements « journée entière » (fin exclusive) ; rappels y compris après veille/redémarrage (sur l'application **installée**, R17) ; budget de performance de l'agenda sur 30 000 événements ; tâche/événement en corbeille absents de toutes les vues, de l'agenda et du tableau de bord ; restauration d'une tâche ré-active ses liens ; rappel d'un élément restauré (« manqué »).

**Critères d'acceptation** : tâches indépendantes des observations ; agenda local fonctionnel hors ligne ; tableau de bord alimenté depuis la base locale.

**Risques traités** : R08, R17, R19. **Décisions requises** : D05, D09.

---

## 7. Phase 4 — Recherche et exports · ≈ 8–12 jours

| Chantier | Contenu |
|---|---|
| Recherche | Requête FTS5 sécurisée (assainisseur), classement, extraits sûrs, filtres catégorie/date, palette **Ctrl+K** accessible depuis toutes les pages, ré-indexation, contrôle de cohérence au démarrage. |
| Export (méthode A) | `ExportService` : périmètres (complet, période, sélection, tâches ouvertes), options par bloc, aperçu, génération atomique du dossier `EXPORT_<PROJET>/` (README, PRESENTATION, ETAT_ACTUEL, HISTORIQUE, PROBLEMES, TACHES, DECISIONS, CONTEXTE_CLAUDE, manifest, DOCUMENTS) ; export JSON ; **export complet** portable (§16). |
| Divers | Raccourcis clavier configurables *(A3)* ; budget de performance (R13) sur 100 000 notes. |

**Tests de la phase** : S-17 ; recherche avec accents, préfixes, caractères spéciaux ; filtres combinés ; les 4 périmètres d'export ; titres rétrogradés ; refus d'écraser un dossier étranger ; absence de secrets ; manifeste vérifiable ; **lecture réelle d'un export par Claude Code** sur un projet de démonstration (« Projet Alpha ») ; mesures : FTS p95 < 50 ms.

**Critères d'acceptation** : « la recherche retrouve les informations » ; « les exports sont lisibles par Claude ».

**Risques traités** : R13, R16.

---

## 8. Phase 5 — Intégration MCP · ≈ 9–13 jours

| Chantier | Contenu |
|---|---|
| Base | **Migration `0002_mcp`** : `mcp_clients`, `ai_proposals` (dont l'opération `task.update`), `mcp_call_log`. |
| Application | `McpAdminService`, `McpBridge` (pipe nommé, hello/jeton, portées, `ai_access`, quotas, journal d'appels) ; `AIProposalService` (validation par opération, détection de conflit par champ, application transactionnelle, expiration). |
| Serveur MCP | `mcp-server.cjs` : 10 outils de lecture, outils `propose_*` (dont **`propose_task_update`** : clôture/mise à jour de statut d'une tâche, validation humaine obligatoire) et `cancel_proposal`, ressources, invites, champ `instructions` ; empaquetage esbuild. |
| Interface | Page **Assistant IA** : file de propositions (diff avant/après, édition, acceptation, refus, lot), état MCP, clients, journal d'appels, assistant d'appairage (commande `claude mcp add` générée) ; permission `ai_access` dans la fiche projet. |
| Documentation | Guide de configuration de Claude Code (§MCP 12). |

**Tests de la phase** : tout `MCP_ARCHITECTURE.md` §13 ; S-18 à S-23 ; scénario complet §CdC 10.4 (« Projet Alpha » : observation → export/contexte → travail de Claude → propositions **dont une clôture de tâche** → validation) ; **corbeille invisible pour MCP** (S-31) et propositions sur cible en corbeille/purgée.

**Critères d'acceptation** : « le serveur MCP respecte les permissions » ; « les modifications IA sont contrôlées ».

**Risques traités** : R03, R04, R10, R11, R25. **Décisions validées** : D01, D02, D11.

---

## 9. Phase 6 — Google Calendar *(facultative, isolée, différable : v1.1 recommandée)* · ≈ 12–20 jours

> **D10** : l'application est **entièrement fonctionnelle sans Google**. Cette phase peut être réalisée **après** la v1.0 (point P1). Rien en amont n'en dépend, rien n'y est préinstallé.

| Chantier | Contenu |
|---|---|
| Prérequis (utilisateur) | Compte Google **personnel** ; création de **son** projet Google Cloud, activation de l'API Calendar, écran de consentement, identifiant OAuth « application de bureau » (guide pas à pas livré) ; relecture de `SECURITY.md` §8.5 ; **vérification, dans la documentation Google du moment, des portées exactes et des conditions** (R07). |
| Dépendances | Installation de `google-auth-library` et `@googleapis/calendar` **à l'ouverture de la phase** (`DEPENDENCIES.md` §2.4) ; règle `dependency-cruiser` d'isolement. |
| Base | **Migration `0003_sync`** : `sync_accounts`, `sync_calendars`, `sync_mappings`, `sync_runs`, `sync_conflicts`. |
| Application | Module `integrations/google/` derrière `RemoteCalendarProvider` ; `SecretStore` (DPAPI) **créé ici** ; OAuth (PKCE, loopback éphémère, navigateur système), client Calendar, mapper local ⇄ Google (dont HTML → texte), moteur de sync (jeton incrémental, `410 GONE`, suppressions, pierres tombales, **corbeille** : mapping `local_deleted` à la mise à la corbeille d'un événement, suppression distante → corbeille locale), conflits, mode hors ligne, sync manuelle et automatique configurable, déconnexion + révocation ; canaux `sync:*` ajoutés au contrat. |
| Interface | Paramètres → Google (identifiant client, connexion, options, historique), bandeaux hors-ligne/reconnexion, **écran de conflit** (deux versions côte à côte). |
| Documentation | Guide de création du projet Google Cloud (R07). |

**Tests de la phase** : faux serveur Google déterministe (import, export, modification des deux côtés, suppression et restauration d'un événement synchronisé, événements en lecture seule, récurrences en instances, `410`, 429/5xx, hors ligne) ; S-24, S-25 ; absence de réseau ⇒ application intacte ; **désactivation de Google sans perte** et **non-régression S-35** (l'application sans Google reste identique) ; un essai **manuel** avec un vrai compte de test.

**Critères d'acceptation** : « Google Calendar peut être désactivé » ; « les conflits de synchronisation sont détectés » ; aucune écriture silencieuse.

**Risques traités** : R07, R09, R19, R24. **Décisions requises** : D10 *(amendée)* + vérification des portées exactes.

---

## 10. Phase 7 — Finalisation · ≈ 8–12 jours

| Chantier | Contenu |
|---|---|
| Sauvegardes | Interface complète : planification quotidienne configurable, rétention D13, vérification, **restauration guidée en deux temps** avec retour arrière automatique ; vérification explicite des interactions **sauvegarde ↔ corbeille** (une sauvegarde restaurée ramène la corbeille de l'époque ; les données purgées restent dans les anciennes sauvegardes, R26). *(La restauration d'éléments supprimés est assurée par la corbeille, livrée en phases 2–3.)* |
| Sécurité | Audit complet : matrice S-01 à S-30, `electronegativity`, `npm audit`/signatures, revue des fuses, revue des journaux (aucun secret). |
| Qualité | Tests de robustesse (§CdC 20) : arrêt brutal, disque plein, fichier joint manquant, sauvegarde interrompue, base volumineuse, absence de réseau, conflits ; accessibilité clavier ; ergonomie. |
| Distribution | Installeur final (NSIS par utilisateur), désinstallation propre (données conservées ou supprimées au choix), SHA-256 publié, notes de version ; **`verify-fuses` + `verify-signature`** (état « non signé » assumé et signalé) ; revue de la chaîne de signature (S-36). |
| Documentation | Guide utilisateur (dont corbeille et purge), guide de sauvegarde/restauration, guide MCP, guide Google (si la phase 6 est livrée), **guide « Ajouter la signature numérique »** (étapes sur `scripts/sign.cjs`, secrets, éditeur, horodatage), procédure de mise à jour d'Electron. |

**Critères d'acceptation** : l'intégralité de la liste du §22 (« critères de validation ») est cochée et démontrée — **les deux critères Google sous réserve de la livraison de la phase 6** (C17).

**Risques traités** : R05, R06, R14, R20, R22, R26.

---

## 11. Synthèse et chemin critique

| Phase | Effort indicatif | Livre à l'utilisateur |
|---|---|---|
| 0 — Validation & spikes | 2–3 j | Certitudes techniques, décisions figées |
| 1 — Fondation | 9–13 j | Application sécurisée, installable, thèmes, base + sauvegarde technique |
| 2 — Projets & carnet | 14–20 j | **Carnet de bord utilisable au quotidien** |
| 3 — Tâches & agenda | 13–19 j | Pilotage complet local, tableau de bord |
| 4 — Recherche & exports | 8–12 j | Recherche globale, contexte pour Claude (méthode A) |
| 5 — MCP | 9–13 j | Claude Code lit et **propose**, vous validez (méthode B) |
| 6 — Google (**facultative, différable**) | 12–20 j | Synchronisation bidirectionnelle |
| 7 — Finalisation | 8–12 j | Version livrable, auditée, documentée |
| **Total** | **≈ 75–112 j** (dont ≈ 12–20 j pour la phase 6, hors v1.0 si P1 est retenu : **v1.0 ≈ 63–92 j**) | |

**Chemin critique** : 0 → 1 → 2 → 3 → 4 → 5 → 7 = **v1.0 sans Google**. La phase 6 peut être **reportée sans bloquer** les autres (le MCP, les exports et la corbeille n'en dépendent pas) et livrée ensuite en **v1.1** ; elle est la plus incertaine (R07, R09).

**Jalons de valeur** : fin de phase 2 = premier usage réel (vous consignez vos observations dans l'application) ; fin de phase 4 = Claude Code reçoit déjà le contexte de vos projets par export ; fin de phase 5 = boucle complète du §CdC 10.4.

---

## 12. Traçabilité des critères de validation (§CdC 22)

| Critère | Phase(s) |
|---|---|
| Fonctionne sous Windows 11 ; installable/désinstallable proprement | 1 (installeur minimal), 7 |
| Fonctionne sans Internet pour les fonctions locales | 1–5 (aucune dépendance réseau), 7 (test) |
| Projets créés et archivés | 2 |
| Carnet de bord par projet ; notes datées | 2 |
| Tâches indépendantes des observations | 3 |
| Agenda local fonctionnel | 3 |
| Recherche | 4 |
| Pièces jointes accessibles | 2 |
| Suppression confirmée (§4.4, §8.3, §10.2) | 2 (projets, notes, pièces jointes), 3 (tâches, événements) — corbeille + purge confirmée (D07) |
| Thèmes mémorisés | 1 |
| Sauvegardes restaurables | 1 (moteur), 7 (interface et validation) |
| Exports lisibles par Claude | 4 |
| Serveur MCP respecte les permissions ; modifications IA contrôlées | 5 |
| Google désactivable (trivial sans phase 6) ; conflits détectés | 6 — **conditionnel à la livraison de la phase 6** (C17) |

---

## 13. Maintenance après livraison

- **Mensuel** : veille et montée de version d'Electron (R12), `npm audit`, rejeu de la suite complète.
- **À chaque montée majeure** : lecture des notes de version, tests Playwright sur build empaqueté, spike ciblé si une API Electron change (R23).
- **Semestriel** : test de restauration « à froid » sur une machine vierge ; revue du registre de risques ; révision de la décision de chiffrement (D14).

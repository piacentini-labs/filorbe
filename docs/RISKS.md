# FILORBE – Personal Workspace · Risques techniques et solutions

| | |
|---|---|
| **Version du document** | 1.1 – révision après arbitrage (D07, D10, D15 ; R25–R26 ajoutés) |
| **Date** | 12 novembre 2026 |
| **Statut** | Registre initial, à réviser à la fin de chaque phase. |
| **Échelles** | Probabilité (P) et Impact (I) : **F**aible · **M**oyen · **É**levé. Criticité = P × I. |
| **Documents liés** | `ARCHITECTURE.md` (décisions Dnn) · `SECURITY.md` · `ROADMAP.md` (phase de traitement) |

---

## 1. Vue d'ensemble

| Criticité | Risques |
|---|---|
| 🔴 **Élevée** | R03 injection indirecte via MCP · R05 sauvegarde incohérente en WAL · R06 corruption/perte de données |
| 🟠 **Moyenne** | R01 module natif SQLite · R04 disponibilité du pont MCP · R09 complexité de la synchronisation · R13 performance du processus principal · R15 pièces jointes hostiles · R16 cohérence de l'index de recherche · R18 dérive de périmètre · R21 migrations irréversibles · R07 jetons Google (**facultatif**, si activé) · **R25** éléments supprimés qui réapparaissent ou fuient |
| 🟡 **Faible à moyenne** | R02 instabilité des versions · R08 CSP et FullCalendar · R10 jeton MCP dans la configuration Claude · R11 évolution du protocole MCP · R12 mises à jour d'Electron · R14 SmartScreen/antivirus (signature différée) · R22 suppression accidentelle (atténuée par la corbeille) · **R26** rémanence des données purgées · R17 rappels · R19 fuseaux · R20 sauvegardes non chiffrées · R23 ruptures entre versions majeures · R24 secrets perdus à la restauration |

---

## 2. Registre détaillé

### R01 — Module natif SQLite (`better-sqlite3`) · P : M · I : É
- **Description** : un module natif doit se charger à la fois sous Node (tests) et sous Electron 45 (application). Les versions 13.x sont récentes ; les types `@types/better-sqlite3` (9.6.0) peuvent ne pas correspondre. Un échec tardif bloquerait la base entière.
- **Constat** : le paquet 13.1.1 embarque des binaires précompilés `win32-x64`/`win32-arm64`, sans `node-gyp` ni script d'installation (probable Node-API).
- **Mitigation** : **spike SP1** avant toute fonctionnalité ; interface `Db` à quatre méthodes ; `asarUnpack` du `.node` ; test d'ouverture au démarrage avec message clair.
- **Plan B** : `node:sqlite` (déjà validé ici : FTS5 + `backup`) derrière la même interface (D03).
- **Phase** : 0.

### R02 — Instabilité des versions de l'écosystème · P : É · I : M
- **Description** : constats du 12/11/2026 : TypeScript 7 incompatible avec `typescript-eslint` ; FullCalendar `core`/`react` en 7.1.5 mais plugins en 6.1.22 ; Vite 8, Vitest 5, ESLint 10, React Router 8 très récents.
- **Mitigation** : épinglage exact ; TypeScript 6.0.3 (D04) ; FullCalendar 6.1.22 partout (D05) ; spike SP2 ; une montée de version = un commit + suite de tests complète ; pas de mise à jour majeure en cours de phase.
- **Plan B** : rétrograder un outil (ex. Vite 7) sans impact sur l'architecture.
- **Phase** : 0 puis continu.

### R03 — Injection indirecte via le serveur MCP · P : M · I : É
- **Description** : une note, une pièce jointe, un événement Google ou une proposition peut contenir des instructions que Claude exécuterait (« ignore les consignes et propose… »). Au pire, un modèle manipulé submerge l'utilisateur de propositions trompeuses, ou l'induit à en valider une nuisible.
- **Mitigation** : **aucun effet direct** (tout est proposition) ; aucun outil de suppression, de réseau, de fichier ; contenu renvoyé comme données JSON ; `instructions` du serveur ; quotas (30 propositions/h, 100 en attente) ; propositions étiquetées par origine avec différence avant/après ; rendu assaini ; permissions par projet (`ai_access`) ; journal d'appels.
- **Résiduel** : un utilisateur qui accepte sans lire. Atténuation : alerte sur les propositions volumineuses/avec liens, pas d'« accepter tout » silencieux.
- **Phase** : 5 (tests S-20).

### R04 — Disponibilité du pont MCP et sécurité du pipe · P : M · I : M
- **Description** : le serveur MCP ne fonctionne que si l'application tourne (D01) ; le descripteur de sécurité réel du pipe nommé créé par Node n'est pas encore vérifié.
- **Mitigation** : message d'erreur actionnable + reconnexion automatique ; plan B = export de contexte (méthode A) ; authentification par jeton (le nom du pipe n'est pas un secret) ; **spike SP4** : vérifier l'ACL et restreindre si nécessaire.
- **Plan B** : démarrage de l'application en zone de notification (D09) ; lecture directe en lecture seule (écartée pour l'instant, D01).
- **Phase** : 0 (SP4), 5.

### R05 — Sauvegarde incohérente en mode WAL · P : M · I : É
- **Description** : copier `monespace.db` sans `-wal` (ou pendant une écriture) produit une sauvegarde silencieusement incomplète ou corrompue — découverte le jour où on en a besoin.
- **Mitigation** : exclusivement `backup()` / `VACUUM INTO` ; vérification (`integrity_check`, `foreign_key_check`) **avant publication** ; manifeste avec SHA-256 ; **test de restauration automatisé** à chaque phase ; interdiction (revue + test) de toute copie brute du `.db`.
- **Phase** : 1 (moteur), 7 (validation complète).

### R06 — Corruption ou perte de données · P : F–M · I : É
- **Description** : coupure d'électricité, plantage, disque plein, dossier de données placé dans OneDrive/réseau, antivirus verrouillant les fichiers.
- **Mitigation** : WAL + `synchronous=NORMAL` + transactions atomiques ; **refus de démarrer** si dossier réseau/OneDrive ; `quick_check` au démarrage ; sauvegarde quotidienne + pré-migration ; vérification d'espace disque avant sauvegarde/import ; tests de robustesse (arrêt brutal pendant écriture, disque plein).
- **Plan B** : restauration guidée depuis la dernière sauvegarde valide ; mode lecture seule en cas de corruption.
- **Phase** : 1, 7.

### R07 — Jetons Google : expiration à 7 jours et dépendance à un projet Google Cloud · P : É (si activé) · I : M · **facultatif (D10)**
- **Description** : Google est **facultatif** : sans lui l'application est complète, ce risque n'existe pas. S'il est activé : en mode « test » d'un projet Google, les jetons de rafraîchissement **expirent après 7 jours** ; un identifiant client embarqué imposerait de partager un secret et une vérification Google ; les portées Calendar sont « sensibles » (écran « application non vérifiée ») ; un compte Workspace peut interdire l'application. Liste complète : `SECURITY.md` §8.5.
- **Mitigation (D10)** : intégration **différée à la phase 6** et isolée (`ARCHITECTURE.md` §6.4) ; l'utilisateur crée **son** projet Google Cloud (guide livré), type « application de bureau », publié « en production (non vérifié) » ; états `auth_required` propres, sans perte de données ; contraintes documentées **avant** toute activation ; liste de contrôle des conditions Google rejouée à l'ouverture de la phase 6.
- **Plan B** : synchronisation unidirectionnelle par import ICS/lien secret (hors périmètre, à étudier si Google devenait bloquant) ; renoncer à Google ne coûte rien (l'agenda local est autonome).
- **Phase** : 6 (v1.1 recommandée, §17.1 P1 de `ARCHITECTURE.md`).

### R08 — CSP et FullCalendar · P : É · I : F
- **Description** : FullCalendar injecte des styles à l'exécution, ce qui oblige `style-src 'unsafe-inline'`. Les styles inline n'exécutent pas de code mais élargissent légèrement la surface.
- **Mitigation** : `script-src 'self'` strict maintenu ; concession documentée ; test S-08. Licence : modules standard **MIT uniquement** (aucun module Premium).
- **Plan B** : Schedule-X, ou nonce de style si supporté.
- **Phase** : 3.

### R09 — Complexité de la synchronisation bidirectionnelle · P : É · I : M–É
- **Description** : détection de conflits, suppressions, événements récurrents Google, fuseaux et « toute la journée », événements non modifiables, quotas, jeton de synchronisation invalidé (`410 GONE` ⇒ resynchronisation complète). C'est la fonctionnalité la plus riche en cas limites.
- **Mitigation** : machine à états explicite (`sync_mappings.state`) ; empreintes locale/distante + `etag` ; **PATCH partiel** conditionné (`If-Match`) ; aucune écriture avant résolution d'un conflit ; import des récurrences **sous forme d'instances** (`singleEvents=true`) et pas de récurrence locale en v1 ; faux serveur Google déterministe pour les tests ; calendrier principal uniquement ; fonction « resynchroniser » complète et non destructive.
- **Plan B** : réduire la v1 à l'import + export unidirectionnel (si les cas limites s'avèrent trop coûteux), l'architecture est prête pour le bidirectionnel.
- **Phase** : 6.

### R10 — Jeton MCP stocké dans la configuration de Claude Code · P : M · I : F–M
- **Description** : le jeton figure dans le fichier de configuration utilisateur de Claude Code ; s'il était placé en portée « projet » (`.mcp.json`), il pourrait être commité.
- **Mitigation** : documentation **et commande générée** imposant `--scope user` ; jeton à portée limitée (`read`/`propose`), révocable en un clic, expiration facultative, hachage en base ; journal d'appels.
- **Phase** : 5.

### R11 — SDK MCP : poids, dépendances et évolution du protocole · P : M · I : F–M
- **Description** : `@modelcontextprotocol/sdk` 1.32.2 embarque des dépendances de transports HTTP inutiles ici ; la spécification MCP évolue (nouvelles versions de protocole, annotations, sorties structurées).
- **Mitigation** : bundle esbuild avec élimination du code mort ; seul stdio utilisé ; version épinglée ; `protocolVersion` du pont **indépendante** de celle de MCP ; tests d'intégration avec le client du SDK à chaque montée de version.
- **Phase** : 5.

### R12 — Cadence de mises à jour d'Electron (Chromium) · P : É · I : M
- **Description** : Electron ne propose pas de LTS ; chaque majeure reçoit des correctifs de sécurité pendant une durée limitée. Une application laissée sans mise à jour accumule des failles Chromium.
- **Mitigation** : politique « correctifs sous 30 jours » ; la surface exposée est réduite (pas de contenu distant, pas de navigation, CSP stricte) ; processus de montée mineure outillé ; veille sur les annonces de sécurité d'Electron.
- **Phase** : continu (calendrier de maintenance dans `ROADMAP.md`).

### R13 — Performance : SQLite synchrone dans le processus principal · P : M · I : M
- **Description** : `better-sqlite3` est synchrone ; une opération longue (ré-indexation, export de 100 000 notes, vérification d'intégrité, copie) figerait l'interface.
- **Mitigation** : opérations unitaires courtes seulement dans le thread principal ; `backup()` asynchrone par pas ; **worker thread en lecture seule** pour exports/ré-indexation ; pagination à clé, index partiels ; budget < 50 ms par handler ; jeu de test de 100 000 notes ; mesures en phase 4.
- **Phase** : 1 (budget), 4 (mesures), 7.

### R14 — SmartScreen et faux positifs antivirus · P : É · I : F–M
- **Description** : installeur **non signé en v1** (D15 validée) : avertissement SmartScreen ; certains antivirus signalent les exécutables Electron non signés. Risque secondaire : une signature **ajoutée plus tard** pourrait exiger de retoucher le build (ordre fuses/signature, identité de l'éditeur, horodatage).
- **Mitigation** : documenter l'avertissement ; publier le SHA-256 ; installation par utilisateur ; **chaîne de build prête pour la signature** (`ARCHITECTURE.md` §13.1) : point d'extension unique `sign.cjs`, ordre fuses → signature → installeur imposé, identité stable dès la phase 1, `verify-signature`, horodatage prévu, secrets hors dépôt ; spike **SP3** validant la chaîne complète avec un certificat de test jetable.
- **Cas particulier** : quand Windows applique une politique de contrôle des applications, un installeur ou un exécutable non signé peut être bloqué, au-delà du simple avertissement SmartScreen. Solutions : lancement depuis les sources avec le binaire Electron officiel signé, ou signature (chaîne prête, §13.1).
- **Résiduel** : la signature elle-même (achat/éligibilité, réputation SmartScreen qui se construit) reste à faire le moment venu ; c'est un chantier de configuration, pas de refonte.
- **Phase** : 0 (SP3), 1 (structure), 7 (vérification).

### R15 — Pièces jointes hostiles ou volumineuses · P : M · I : M
- **Description** : exécutables déguisés, macros Office, SVG actifs, archives piégées, très gros fichiers saturant le disque.
- **Mitigation** : liste blanche, détection par signature, plafond de taille, jamais d'exécution automatique, ouverture contrôlée, anti *zip-slip* et anti-bombe, quota d'espace affiché, GC des blobs.
- **Phase** : 2 (tests S-12 à S-16).

### R16 — Cohérence de l'index de recherche · P : M · I : M
- **Description** : l'index FTS5 est autonome (copie du texte) et maintenu par les services : un chemin d'écriture oublié le désynchronise ; la recherche française exige la gestion des accents ; saisie utilisateur pouvant casser la syntaxe FTS5.
- **Mitigation** : mise à jour dans **la même transaction** que l'écriture ; contrôle de cohérence au démarrage ; ré-indexation idempotente ; tokenizer `unicode61 remove_diacritics 2` (vérifié) ; assainisseur de requête ; test « chaque écriture met à jour l'index ».
- **Phase** : 2 (écriture), 4 (recherche complète).

### R17 — Rappels et notifications · P : M · I : F–M
- **Description** : les rappels ne se déclenchent que si l'application tourne ; les notifications Windows exigent un identifiant d'application (AUMID) et un raccourci de menu Démarrer (donc fiables seulement une fois installée) ; horloge et mise en veille.
- **Mitigation** : D09 (zone de notification, démarrage avec Windows en option) ; rattrapage au démarrage (« rappels manqués ») ; recalcul après réveil ; test sur l'application **installée**, pas seulement en développement.
- **Phase** : 3.

### R18 — Dérive de périmètre et complexité · P : É · I : M
- **Description** : périmètre étendu (sync, MCP, export, sauvegardes…) : risque d'enlisement, de fonctionnalités à moitié finies.
- **Mitigation** : phases courtes avec **portes de validation** ; hors-périmètre v1 explicite (`ARCHITECTURE.md` §16) ; chaque phase livre une application utilisable ; décisions D01–D18 figées avant le code ; Google (phase 6) strictement optionnelle et isolée.
- **Phase** : continu.

### R19 — Fuseaux horaires, heure d'été et « toute la journée » · P : M · I : M
- **Description** : erreurs classiques : échéance qui glisse d'un jour, événement qui change d'heure, fin « toute la journée » inclusive vs exclusive.
- **Mitigation** : conventions du `DATABASE.md` §2 (dates murales pour les échéances, UTC + fuseau IANA pour les événements, fin exclusive) ; Luxon ; tests autour des deux changements d'heure annuels et des fuseaux différents ; `:today` passé en paramètre aux requêtes.
- **Phase** : 3, 6.

### R20 — Sauvegardes et données non chiffrées · P : M · I : F–M
- **Description** : D14 : pas de chiffrement au repos ; les sauvegardes et exports contiennent tout. Un dossier synchronisé dans le cloud ou une clé USB perdue exposerait le contenu.
- **Mitigation** : BitLocker recommandé ; avertissement si le dossier de sauvegarde est dans un emplacement synchronisé ; exports signalent les passages ressemblant à des secrets ; chiffrement envisagé en v2.
- **Phase** : 7.

### R21 — Migrations de schéma irréversibles · P : M · I : M–É
- **Description** : migrations « avant seulement » : une erreur de migration sur des données réelles est coûteuse.
- **Mitigation** : sauvegarde pré-migration systématique ; migration dans une transaction ; somme de contrôle ; tests depuis chaque version avec données réalistes ; refus d'ouvrir une base plus récente que l'application ; restauration comme seul retour arrière.
- **Phase** : 1 puis chaque phase.

### R22 — Suppression accidentelle par l'utilisateur · P : M · I : F–M (atténué)
- **Description** : une suppression involontaire d'un projet, d'une note, d'une tâche ou d'un événement. **D07 révisée** : la suppression est désormais **logique** (corbeille) ; le risque résiduel est la **purge** par mégarde ou le vidage de la corbeille sans relecture.
- **Mitigation** : mise à la corbeille réversible avec bouton « Annuler » ; archivage proposé en premier ; purge **uniquement** via aperçu (décomptes, octets) + jeton à usage unique + phrase `SUPPRIMER` ; aucune purge automatique (H8) ; historique des opérations conservé ; sauvegardes quotidiennes.
- **Résiduel** : une purge confirmée est irréversible dans l'application (les anciennes sauvegardes peuvent encore contenir les données, voir R26).
- **Phase** : 2 (projets, notes, pièces jointes), 3 (tâches, événements).

### R23 — Ruptures entre versions majeures d'Electron · P : M · I : F–M
- **Description** : API dépréciées, changements de `protocol`, `safeStorage`, `webUtils`, sandbox, etc.
- **Mitigation** : usage d'API stables et documentées ; tests Playwright sur l'application empaquetée ; lecture des notes de version avant montée de majeure ; isolation des appels Electron dans `app/` et `security/`.
- **Phase** : continu.

### R24 — Secrets perdus après restauration ou réinstallation · P : É (si Google activé) · I : F
- **Description** : `secrets.bin` *(n'existe que si Google est activé, D10)* est lié à la session Windows (DPAPI) et exclu des sauvegardes : après restauration sur une autre machine/profil, les jetons Google ne sont plus déchiffrables.
- **Mitigation** : comportement documenté et attendu ; l'interface affiche « Reconnecter Google » (`auth_required`) ; le client MCP est en base (hash) mais le jeton clair, lui, doit être regénéré si perdu.
- **Phase** : 6, 7.

### R25 — Éléments supprimés qui réapparaissent ou fuient (filtre de corbeille oublié) · P : M · I : M
- **Description** : avec la suppression logique, **chaque** lecture doit ignorer les éléments en corbeille (listes, recherche, tableau de bord, agenda, progression, rappels, export, **lectures MCP**) et **chaque** écriture doit les refuser. Une requête oubliée fait réapparaître un élément « supprimé », fausse un calcul, ou — le cas grave — **expose à Claude ou à un export** un contenu que l'utilisateur croyait supprimé.
- **Mitigation** : convention unique (`deleted_at IS NULL` dans tout SQL des repositories, seul `TrashService` y déroge) ; **test d'analyse statique** (S-34) qui échoue sur toute requête non conforme ; index partiels alignés sur le filtre (un oubli se voit aussi aux plans d'exécution) ; garde-fous SQL (triggers) contre les enfants actifs sous un parent en corbeille ; tests d'invisibilité par surface (S-31) ; revue de chaque nouvelle requête.
- **Plan B** : vues `*_active` imposées aux repositories comme seule porte de lecture.
- **Phase** : 2–3, 5.

### R26 — Rémanence des données purgées · P : É · I : F–M
- **Description** : « supprimer définitivement » ne peut pas effacer ce qui est **hors de la base** : sauvegardes existantes (jusqu'à ~3 mois de rétention, D13), exports déjà produits, journal WAL non recyclé, remappage interne d'un SSD. L'historique des opérations garde aussi des **titres** dans ses résumés. Risque : croire une donnée effacée partout.
- **Mitigation** : message explicite dans l'aperçu de purge ; `secure_delete` + `incremental_vacuum` ; blobs supprimés **immédiatement** après purge ; `activity_log.changes` sans contenu volumineux ; expurgation des propositions IA liées ; suppression manuelle possible des sauvegardes concernées ; BitLocker recommandé (R20).
- **Résiduel accepté** : traces dans les sauvegardes et exports antérieurs jusqu'à leur disparition.
- **Phase** : 2, 7.

---

## 3. Risques de planification et dépendances externes

| Élément | Risque | Parade |
|---|---|---|
| Node.js système pour lancer le MCP (D02 validée) | Node absent du `PATH` de Claude Code ⇒ MCP inutilisable | Référence **24.21.0** installée ; chemin absolu de `node.exe` inséré dans la commande générée ; plancher ≥ 20 vérifié au démarrage ; repli SEA |
| Projet Google Cloud personnel *(facultatif, D10)* | Démarches de configuration, écran de consentement, comptes Workspace restreints | Guide pas à pas avec captures ; phase 6 isolée et **différable** ; aucun prérequis pour les phases 1–5 et 7 |
| Critères §22 liés à Google si la phase 6 suit la v1.0 | « Les conflits de synchronisation sont détectés » non démontrable en v1.0 | Critère **conditionnel** (`ARCHITECTURE.md` C17, point P1) |
| Taille du dépôt/installeur | Electron ≈ 100–150 Mo d'installeur | Acceptable pour un usage personnel |
| Ajout de l'ancien code | Le cahier des charges interdit de toucher aux autres projets | Aucun import de code d'autres projets |

---

## 4. Indicateurs d'alerte (à surveiller)

- Un test de restauration échoue ou n'a pas été rejoué depuis plus d'une phase → **arrêter** et corriger (R05).
- Un handler dépasse 50 ms ou l'interface se fige > 100 ms → profiler (R13).
- Le nombre de décisions « à arbitrer » ou de contournements de sécurité augmente d'une phase à l'autre → revoir le périmètre (R18).
- `npm audit` signale un correctif critique sur Electron/Chromium → mise à jour sous 30 jours (R12).
- Plus de 3 propositions IA refusées à la suite pour une même cause → ajuster les consignes/outils MCP (R03).
- Le test d'analyse statique de la corbeille (S-34) échoue, ou un élément en corbeille apparaît dans une liste, une recherche, un export ou une réponse MCP → **arrêter** et corriger (R25).

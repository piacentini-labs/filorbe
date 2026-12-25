# FILORBE – Personal Workspace · Architecture technique

| | |
|---|---|
| **Version du document** | 1.1 – intégration de l'arbitrage utilisateur (voir §19) |
| **Date** | 12 novembre 2026 |
| **Référence** | `CAHIER_DES_CHARGES.md` v1.0 (23 sections) |
| **Statut** | Arbitrage partiel intégré : D01, D02, D09, D11, D15 validées ; D07, D10, D15 amendées ; H1 et `propose_task_update` validés. Reste à arbitrer : §17.1. **Aucun code n'a été écrit.** |
| **Documents liés** | `DEPENDENCIES.md` · `DATABASE.md` · `IPC_CONTRACTS.md` · `MCP_ARCHITECTURE.md` · `SECURITY.md` · `RISKS.md` · `ROADMAP.md` |

Convention de références : **§CdC x.y** = section du cahier des charges · **Dnn** = décision à arbitrer (registre §17) · **Rnn** = risque (`RISKS.md`) · **Cn / Hn** = contradiction / hypothèse (§15).

---

## 1. Synthèse et principes directeurs

FILORBE est une application Windows 11 **mono-utilisateur, locale, hors-ligne par défaut**. Elle gère des projets, un carnet de bord, des tâches et un agenda, et s'ouvre à Claude Code de deux façons : export de fichiers (méthode A) et serveur MCP (méthode B).

Sept principes structurent toute l'architecture :

1. **Le processus principal Electron est l'unique propriétaire des données.** Une seule connexion SQLite en écriture, une seule couche de services métier, un seul point d'application des règles. Le renderer et le serveur MCP sont des *clients* de cette couche, jamais des accès parallèles à la base.
2. **Un seul chemin d'écriture, toujours audité.** Toute mutation passe par un service, dans une transaction, avec un `ActorContext` (`user` / `ai` / `sync` / `system`) et une ligne `activity_log`.
3. **Contrats typés et validés aux frontières.** Les schémas Zod sont définis une fois dans `src/shared/` et servent au renderer (formulaires), au preload (forme), au processus principal (validation de confiance) et au serveur MCP (schémas d'outils).
4. **Moindre privilège à chaque frontière** : renderer sandboxé sans Node, preload minimal, MCP en lecture + propositions uniquement, OAuth aux portées minimales.
5. **Rien n'est écrasé ni supprimé silencieusement** : propositions IA validées par l'humain, conflits Google présentés, restauration de sauvegarde confirmée, archivage non destructif, **suppression en deux temps** (corbeille réversible, puis purge définitive sur confirmation explicite, D07).
6. **Dégradation gracieuse** : sans Internet, **sans compte Google ni configuration Google Cloud (D10)**, sans MCP, sans pièce jointe, l'application reste entièrement utilisable ; chaque intégration externe est facultative et isolée (§6.4).
7. **Simplicité d'abord** : pas de framework d'injection de dépendances, pas de microservices, pas de système de plugins en v1 ; une abstraction n'est introduite que si elle protège un risque identifié (ex. interface de pilote SQLite, §6.3).

---

## 2. Examen des choix techniques du §CdC 2

Le cahier des charges demande à l'architecte de signaler toute incompatibilité ou alternative préférable. Les versions ci-dessous ont été **vérifiées sur le registre npm et sur releases.electronjs.org le 12/11/2026** (elles seront re-vérifiées à l'initialisation, §CdC 2).

| Composant (§CdC 2) | Verdict | Choix retenu / remarque |
|---|---|---|
| Electron | ✅ Confirmé | **Electron 45.3.1** (Chromium 156, **Node 24.22.2 embarqué**). Les versions 43, 44 et 45 embarquent toutes Node 24.22.x : l'exigence « Node.js 24 » est donc satisfaite *par le runtime d'Electron*, pas par un Node installé. Voir D17. |
| TypeScript | ⚠️ **Ajustement** | La dernière version est 7.0.2, mais `typescript-eslint` 8.72 déclare `typescript <6.1.0` en peer. **Épingler TypeScript 6.0.3** et réévaluer la v7 plus tard (D04). |
| Node.js 24 | ✅ Confirmé | Node **24.21.0** (validé en D02 comme Node système pour lancer le serveur MCP) ; runtime applicatif = Node 24.22.2 d'Electron. |
| React | ✅ Confirmé | React 19.3.1. |
| Tailwind CSS | ✅ Confirmé | Tailwind 4.3.5 (configuration CSS-first, plugin Vite). |
| SQLite | ✅ Confirmé | Via **better-sqlite3 13.1.1** (D03). `node:sqlite` fonctionne aussi (FTS5 et `backup` vérifiés sur Node 24.21) et sert de **solution de repli**. |
| Agenda « FullCalendar ou équivalent » | ⚠️ **Ajustement** | `@fullcalendar/core` et `react` sont publiés en 7.1.5 mais les plugins (`daygrid`, `timegrid`, `interaction`) n'existent qu'en 6.1.22 (la 7 est en RC). **Tout épingler en 6.1.22** (D05). Licence MIT. |
| Markdown | ✅ Précision | Stockage en Markdown brut ; édition CodeMirror 6 + aperçu ; rendu `react-markdown` sans HTML brut (D06). |
| MCP | ✅ Confirmé | `@modelcontextprotocol/sdk` **1.32.2**, transport stdio (`MCP_ARCHITECTURE.md` §3). |
| Google Calendar API | ✅ Confirmé, **facultatif et différé (D10)** | `google-auth-library` + `@googleapis/calendar` (client ciblé, pas le monolithe `googleapis`), **installés seulement à l'ouverture de la phase 6** ; aucune dépendance Google avant. |
| Electron Builder | ✅ Confirmé | electron-builder 26.18.0, NSIS par utilisateur (D15). Les *fuses* sont posés dans le hook `afterPack` ; la chaîne est **prête pour une signature ultérieure** (§13.1). |

**Aucune incompatibilité bloquante.** Deux ajustements de version (TypeScript, FullCalendar) et plusieurs précisions d'interprétation (§15).

---

## 3. Topologie des processus

```
┌──────────────────────────── Windows 11 · session utilisateur ────────────────────────────┐
│                                                                                          │
│  ┌──────────── Électron (un seul exemplaire : requestSingleInstanceLock) ─────────────┐  │
│  │                                                                                    │  │
│  │  ┌─────────────── Processus PRINCIPAL (Node 24.22, tous les droits) ───────────┐  │  │
│  │  │  IPC handlers ─▶ Services métier ─▶ Repositories ─▶ SQLite (WAL, 1 écrivain) │  │  │
│  │  │       ▲               ▲  ▲                                                   │  │  │
│  │  │       │               │  └── Jobs : sauvegarde · rappels · sync · GC         │  │  │
│  │  │  Security : sender-guard · path-guard · policy · secret-store (DPAPI)        │  │  │
│  │  │  McpBridge (serveur de pipe nommé) ─ ─ Google (facultatif, phase 6, HTTPS)   │  │  │
│  │  └──────────▲──────────────────────────────────────────────▲───────────────────┘  │  │
│  │             │ ipcMain.handle (Zod, enveloppe Result)        │                      │  │
│  │  ┌──────────┴───────────┐                                    │                      │  │
│  │  │ PRELOAD (isolé)      │  window.monEspace (API typée figée)│                      │  │
│  │  └──────────▲───────────┘                                    │                      │  │
│  │  ┌──────────┴───────────────────────────┐                    │                      │  │
│  │  │ RENDERER React (sandbox, sans Node,   │                    │                      │  │
│  │  │ CSP stricte, protocole app://)        │                    │                      │  │
│  │  └───────────────────────────────────────┘                    │                      │  │
│  └───────────────────────────────────────────────────────────────┼──────────────────────┘  │
│                                                                  │ pipe nommé \\.\pipe\…   │
│  ┌───────────────────────────────────────────────────────────────┴──────────────────────┐  │
│  │ Claude Code ──stdio──▶ mcp-server.cjs (Node, processus séparé, AUCUN accès SQLite,   │  │
│  │                         client mince : schémas d'outils + limites de sortie)         │  │
│  └──────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                          │
│  %APPDATA%\MonEspace\  database\ attachments\ backups\ exports\ logs\ config\            │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

Points structurants :

- **Le serveur MCP n'ouvre pas la base.** Il parle JSON-RPC au processus principal par un pipe nommé Windows, authentifié par jeton (D01). Cela réalise littéralement §CdC 10.2 (« pas d'accès SQL libre ») et §CdC 18.5 (« ne doit pas contourner les validations »), supprime tout problème d'ABI native côté MCP, et garantit un seul écrivain SQLite.
- **Aucun port TCP n'est ouvert en fonctionnement normal** (§CdC 17). Seule exception transitoire, **uniquement si l'utilisateur active Google** (facultatif, D10) : la redirection OAuth `127.0.0.1:<port éphémère>` pendant la connexion, fermée dès le retour du code (`SECURITY.md` §8). En développement uniquement, le serveur Vite écoute sur localhost.
- **Contrepartie assumée** : les outils MCP ne fonctionnent que si l'application est lancée. Le serveur MCP renvoie alors une erreur explicite et actionnable ; la méthode A (export) reste le plan B.

---

## 4. Structure du dépôt

Le squelette existant (`src/main/{database,ipc,security,services,utils}`, `src/mcp/{resources,security,tools}`, `src/preload`, `src/renderer/…`, `tests/{unit,integration,e2e}`) est **conservé** et complété. Ajouts proposés (marqués ➕) :

```
MON-ESPACE/
├─ package.json · electron.vite.config.ts ➕ · electron-builder.yml ➕
├─ tsconfig.base.json ➕ · tsconfig.node.json ➕ · tsconfig.web.json ➕ · tsconfig.mcp.json ➕
├─ eslint.config.js ➕ · .dependency-cruiser.cjs ➕ · vitest.config.ts ➕ · playwright.config.ts ➕
├─ docs/                      (ces 9 documents)
├─ resources/{icons,images}   (+ build/ ➕ : icône NSIS, etc.)
├─ scripts/                   (build-mcp, verify-fuses, check-licenses, seed-dev-data)
├─ src/
│  ├─ shared/ ➕               contrats Zod, types, constantes, utilitaires purs.
│  │                          INTERDIT : import d'electron, node:*, react, DOM.
│  ├─ main/
│  │  ├─ index.ts              composition root (câblage manuel, pas de conteneur DI)
│  │  ├─ app/ ➕               cycle de vie, fenêtres, tray, menu, protocoles app:// et attachment://
│  │  ├─ database/             connexion, PRAGMA, migrations/*.sql, transaction, moteur de sauvegarde
│  │  ├─ repositories/ ➕      SQL préparé uniquement ; aucune règle métier
│  │  ├─ services/             règles métier (§6)
│  │  ├─ ipc/                  registre typé, handlers/*.ts minces, garde d'expéditeur
│  │  ├─ security/             path-guard, sender-guard, policy (ActorContext), secret-store, CSP, permissions
│  │  ├─ jobs/ ➕              planificateur, tâches de fond
│  │  ├─ mcp-bridge/ ➕        serveur de pipe, authentification, dispatch RPC
│  │  ├─ integrations/google/ ➕  OAuth, client Calendar, mapper, moteur de sync
│  │  └─ utils/
│  ├─ preload/                 index.ts : API figée générée depuis le contrat
│  ├─ renderer/
│  │  ├─ app/ ➕ (router, providers) · layouts/ · pages/ · components/ · hooks/
│  │  └─ services/ (client IPC, clés de requête) · stores/ ➕ (UI uniquement) · styles/ · types/ · assets/
│  └─ mcp/                     client mince empaqueté en un fichier mcp-server.cjs
│     ├─ server.ts · pipe-client.ts ➕ · tools/ · resources/
│     └─ security/             plafonds d'entrée/sortie, bornage de pagination
└─ tests/{unit,integration,e2e} (+ fixtures/ ➕)
```

**Règle d'hygiène** : les dossiers racine `data/`, `backups/`, `exports/`, `logs/` du squelette sont des *artefacts de développement*. Ils doivent être listés dans `.gitignore` et **jamais utilisés à l'exécution** : en production tout vit sous `%APPDATA%\MonEspace\` (§CdC 15). En développement, la variable `MONESPACE_DATA_DIR` redirige vers `./.dev-data/` pour ne jamais toucher aux vraies données.

> Le dossier n'est pas encore un dépôt Git. Recommandation : `git init` avant la phase 1, avec ces documents comme premier commit.

---

## 5. Couches et règles de dépendance

```
renderer ─▶ preload ─▶ ipc/handlers ─▶ services ─▶ repositories ─▶ database
                              mcp-bridge ─▶ services (via policy)
shared  ◀── importable par tous les niveaux (aucune dépendance sortante)
```

| Règle | Application |
|---|---|
| Le renderer n'importe rien de `main/`. | `dependency-cruiser` en CI. |
| Les handlers IPC et le bridge MCP ne contiennent **aucune règle métier** : parse Zod → appel service → mapping d'erreur. | Revue + test d'architecture. |
| Les services ne connaissent ni Electron ni `ipcMain`. | Testables sous Vitest en Node pur. |
| Seuls les repositories exécutent du SQL. | `eslint no-restricted-imports` sur le module de base. |
| `shared/` est pur. | Règle d'import + tsconfig sans `lib: dom` ni `types: node`. |

---

## 6. Processus principal

### 6.1 Composition root

`main/index.ts` crée dans l'ordre : verrou d'instance unique → résolution du dossier de données → `Database` (ouverture, migrations avec sauvegarde préalable, contrôle d'intégrité rapide) → repositories → services → `JobScheduler` → `McpBridge` (si activé) → intégrations facultatives enregistrées et activées (§6.4 ; le `SecretStore` n'existe qu'avec Google, phase 6) → handlers IPC → protocoles → fenêtre. L'arrêt inverse cet ordre (§12).

### 6.2 Services métier

Les dix services de §CdC 18.4 sont conservés. Sept services transverses sont ajoutés car le cahier des charges les suppose sans les nommer.

| Service | Responsabilités | Dépend de |
|---|---|---|
| **ProjectsService** | CRUD, cycle de statuts (`previous_status` pour la restauration), archivage non destructif, progression calculée, `ai_access` ; la suppression est déléguée à `TrashService` (D07) | Activity, Search, Settings, Trash |
| **NotesService** | Observations et notes, catégories, résolution d'un problème, rattachement ultérieur à un projet (« À trier »), révisions de contenu, tags | Activity, Search, Tags |
| **TasksService** | CRUD, vues (aujourd'hui, semaine, retard, attente, sans échéance, terminées), transformation observation → tâche (lien `origin`), clôture | Activity, Search, Notes |
| **CalendarService** | CRUD d'événements, déplacement, tâche → événement planifié, requêtes par plage, tâches non planifiées, événements en lecture seule (Google) | Activity, Search, Tasks |
| **SearchService** | Index FTS5 (`search_index`), assainissement des requêtes, filtres catégorie/date, ré-indexation, contrôle de cohérence | — |
| **AttachmentService** | Import (copie), vérification du type réel, empreinte SHA-256, stockage adressé par contenu, ouverture contrôlée, GC des orphelins, détection de fichier manquant | PathGuard, Activity |
| **BackupService** | `backup()` SQLite cohérent WAL, manifeste, rétention, vérification d'intégrité, restauration en deux temps, export complet (zip portable) | Database, AttachmentService |
| **ExportService** | Méthode A : dossier structuré pour Claude (`MCP_ARCHITECTURE.md` §11), sélection par période / observations / tâches ouvertes, export JSON | Projects, Notes, Tasks |
| **SyncService** *(facultatif, phase 6)* | Machine à états Google derrière l'interface `RemoteCalendarProvider` (§6.4) : OAuth, pull/push, mappings, détection et résolution de conflits, historique | CalendarService, SecretStore |
| **AIProposalService** | File de propositions, validation Zod par opération, édition avant acceptation, application transactionnelle, détection de concurrence | tous les services d'écriture |
| ➕ **ActivityService** | Journal d'activité append-only ; historique des opérations de corbeille (mise à la corbeille, restauration, purge) ; ne copie jamais les contenus volumineux | — |
| ➕ **TrashService** (D07) | Mise à la corbeille par lots (`deletion_batches`), restauration (dont « vers À trier »), purge définitive en deux temps avec jeton de confirmation, statistiques, purge des blobs et expurgation des propositions IA liées ; **seul service autorisé à émettre des `DELETE` physiques** sur les entités métier | Projects, Notes, Tasks, Calendar, Attachment, Search, Reminder, Activity |
| ➕ **SettingsService** | Paramètres typés (thème, taille de texte, raccourcis, sauvegardes, notifications, MCP, sync) | — |
| ➕ **ReminderService** | Rappels des tâches/événements, planification, notifications Windows | Settings |
| ➕ **TagsService / CategoriesService** | Étiquettes normalisées, catégories (système + utilisateur) | — |
| ➕ **DashboardService** | Agrégats du tableau de bord (§CdC 11) en lecture seule | repositories |
| ➕ **McpAdminService** | Clients MCP (jetons hachés, portées), journal d'appels, interrupteur général | Settings |

**Contexte d'exécution.** Toute méthode d'écriture reçoit `ctx: ActorContext = { actor: 'user'|'ai'|'sync'|'system', actorId?, scopes?, requestId }`. La `Policy` (module `security/policy`) y vérifie l'autorisation (ex. un acteur `ai` ne peut qu'appeler `AIProposalService.propose*`). Cela matérialise la règle « le MCP ne contourne pas les validations ».

### 6.3 Accès aux données

- **Pilote** : better-sqlite3 (synchrone, transactions fiables, API `backup()`, FTS5 inclus). Il est encapsulé derrière une interface `Db` de quatre méthodes (`prepare`, `tx`, `backupTo`, `close`) afin de pouvoir basculer vers `node:sqlite` sans toucher aux repositories (D03).
- **Connexion** : une connexion en écriture dans le processus principal ; PRAGMA : `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `journal_size_limit`, `temp_store=MEMORY`, `secure_delete=FAST` (purge effective) ; `auto_vacuum=INCREMENTAL` fixé **à la création** de la base (impossible à changer ensuite sans `VACUUM`) pour rendre l'espace après une purge (`DATABASE.md` §1.1).
- **Charges lourdes** (export volumineux, ré-indexation, vérification d'intégrité, copie de sauvegarde) : exécutées par `backup()` (asynchrone par pas) ou dans un `worker_threads` avec **connexion en lecture seule**, pour ne pas geler l'interface. Les opérations unitaires de l'UI (millisecondes) restent synchrones dans le processus principal.
- **Transactions** : `db.tx(fn)` ; une action métier = une transaction = données + index de recherche + `activity_log`.
- **Identifiants** : UUID v7 en `TEXT` (triables par date, sûrs pour la synchronisation, non devinables séquentiellement).
- **Suppression logique** : `deleted_at` + `deletion_batch_id` sur `projects`, `notes`, `tasks`, `events`, `attachments`. Toute lecture/écriture des repositories ajoute `deleted_at IS NULL` ; seul `TrashService` touche aux lignes en corbeille (`DATABASE.md` §1.2, §5).
- **Concurrence optimiste** : colonne `version` incrémentée par trigger ; les mises à jour du renderer et les propositions IA transportent la `version` attendue.
- **Temps** : instants en UTC ISO-8601 (`…Z`), dates calendaires « murales » en `YYYY-MM-DD`, événements avec fuseau IANA (`DATABASE.md` §2).

### 6.4 Intégrations facultatives et isolées (D10)

Google Calendar est la seule intégration externe de la v1. Elle est conçue comme un **module débrayable**, pour que l'application soit **entièrement fonctionnelle sans compte Google ni configuration Google Cloud** et que l'intégration puisse être ajoutée plus tard sans toucher au cœur :

| Règle | Mise en œuvre |
|---|---|
| Aucune dépendance Google avant la phase 6 | `google-auth-library` et `@googleapis/calendar` ne figurent **pas** dans `package.json` tant que la phase 6 n'est pas ouverte (`DEPENDENCIES.md` §2.4). |
| Aucun schéma Google avant la phase 6 | Tables `sync_*` livrées par la migration `0003_sync` (phase 6) ; absentes des bases créées avant. `EventDto.externalId` n'apparaît qu'avec elle. |
| Isolement du code | Tout le code Google vit dans `main/integrations/google/` ; la règle `dependency-cruiser` interdit tout import de ce dossier hors du registre `integrations/index.ts` ; les bibliothèques Google sont chargées par `import()` dynamique, donc **jamais exécutées** si le module est désactivé. |
| Contrat stable | `SyncService` ne dépend que de l'interface `RemoteCalendarProvider` (`listChanges(syncToken)`, `getEvent`, `patchEvent`, `deleteEvent`, `revoke`) ; Google en est la première implémentation, un autre fournisseur (ex. import ICS) pourrait en être une autre. |
| Activation explicite | `settings sync.google.enabled = false` par défaut ; les canaux `sync:*` et `evt:sync-progress` n'entrent dans le contrat qu'en phase 6 ; l'interface affiche une section « Google Calendar : non configuré » avec un lien vers le guide. |
| Données locales indépendantes | L'agenda local (§CdC 8) n'importe rien de `integrations/`. Les colonnes neutres (`events.is_read_only`, `events.origin = 'google'`) sont inertes tant que Google n'est pas activé. |
| Contraintes OAuth documentées | `SECURITY.md` §8.5 (mode test à 7 jours, projet Google Cloud personnel, avertissement « non vérifié », portées sensibles) ; guide pas à pas livré en phase 6. |
| Preuve de non-dépendance | Test d'acceptation : l'application empaquetée, **sans réseau et sans réglage Google**, passe tout le parcours des phases 1 à 5 (`ROADMAP.md` §2). |

---

## 7. Preload

- Expose **un seul objet** `window.monEspace`, gelé (`Object.freeze`), construit à partir d'une **liste figée de canaux** importée de `shared/ipc/contract.ts` — jamais depuis une chaîne fournie par le renderer. Aucune API générique `invoke(channel, …)`.
- Chaque méthode : `ipcRenderer.invoke(channel, input)` → renvoie l'enveloppe `Result<T>`. Les abonnements aux événements (`onDataChanged`, etc.) n'exposent **jamais** l'objet `IpcRendererEvent` et renvoient une fonction de désabonnement.
- N'importe aucun module Node autre que `electron` ; ne contient aucune logique métier (§CdC 18.2 : « valider les communications » = vérifier la forme minimale ; la validation de confiance reste dans le processus principal).
- Exception unique et encadrée : `webUtils.getPathForFile` pour le glisser-déposer de pièces jointes, déclenché uniquement sur un événement `drop` avec `isTrusted === true` (`IPC_CONTRACTS.md` §7).

---

## 8. Renderer

### 8.1 Disposition en trois zones (§CdC 3)

`AppShell` = `<Sidebar/>` · `<MainOutlet/>` · `<ContextPanel/>`. Le panneau contextuel est piloté par un **store de sélection global** `{ type: 'project'|'note'|'task'|'event'|'proposal', id }` indépendant de la route, de sorte qu'un élément reste consultable pendant la navigation. Largeur de la barre latérale, état du panneau (masqué/affiché) et thème sont des préférences persistées.

### 8.2 Routage et pages

React Router en mode *hash* (le protocole `app://` n'a pas de serveur). Routes correspondant au menu : `/` Tableau de bord · `/capture` (aussi ouvrable en surcouche partout) · `/projects` et `/projects/:id` (onglets Présentation, Carnet, Notes, Tâches, Événements, Documents, Historique) · `/agenda` · `/tasks` · `/journal` · `/archives` · `/assistant` (file de propositions, état MCP, lancement d'export) · `/settings`. La rubrique « À trier » est un filtre du Carnet de bord (notes sans projet), pas une page distincte.

### 8.3 État et données

| Besoin | Outil | Règle |
|---|---|---|
| Données serveur (projets, tâches…) | **TanStack Query** au-dessus du client IPC | Clés de requête normalisées ; le processus principal émet `evt:data-changed {entity, ids, op}` après chaque transaction validée, ce qui invalide les requêtes concernées. Pas de cache « vérité » côté renderer. |
| État d'interface (sélection, panneau, modales, brouillon de capture) | **Zustand** | Aucune donnée métier persistante dans les stores. |
| Formulaires | **react-hook-form** + résolveur Zod | Les schémas viennent de `shared/`. |
| Listes longues | **@tanstack/react-virtual** | Obligatoire au-delà de ~200 lignes (critère « base volumineuse », §CdC 20). |

### 8.4 Capture rapide

Composant `QuickCaptureDialog` monté dans `AppShell`, ouvert par un raccourci **intra-application** (accélérateur de menu Electron + `keydown`), conformément à « lorsque l'application est active » (§CdC 6.2). Le brouillon est conservé en mémoire (Zustand) tant que la capture n'est pas validée. Un raccourci **global** (application en arrière-plan) est un ajout optionnel lié à D09.

### 8.5 Thème sans flash

Le thème est lu **avant le premier rendu** : le processus principal lit le paramètre, le passe via `webPreferences.additionalArguments`, et le preload pose `data-theme` sur `<html>` avant que React ne monte. Tailwind 4 utilise des variables CSS ; `nativeTheme.themeSource` suit le choix de l'utilisateur (clair / sombre / système).

### 8.6 Accessibilité et ergonomie

Primitives Radix (via `radix-ui`) pour les rôles ARIA, focus piégé dans les modales, navigation clavier complète, `cmdk` pour la palette de recherche (Ctrl+K), `sonner` pour les notifications non bloquantes, tailles de texte relatives (`rem`) pour le réglage de taille (§CdC 14.3).

---

## 9. Flux de données clés

**F1 · Créer une observation (capture rapide).** Renderer → `notes:create` → handler (garde d'expéditeur, Zod) → `NotesService.create(ctx)` → transaction { insert `notes`, tags, `search_index`, `activity_log` } → `evt:data-changed` → invalidation TanStack Query.

**F2 · Observation → tâche.** `tasks:create-from-note {noteId}` → `TasksService` : crée la tâche (`origin='observation'`), insère `note_task_links(relation='origin')`, laisse la note **intacte** (§CdC 7.5), journalise.

**F3 · Tâche → événement planifié.** Depuis la liste « non planifiées » (glisser un élément externe FullCalendar vers la grille) → `events:create {taskId}` → événement lié, tâche inchangée (`status` non forcé).

**F4 · Proposition IA.** Claude Code → outil MCP `propose_task` → serveur MCP (validation d'entrée, plafonds) → pipe → `McpBridge` (authentification, portée `propose`, `ai_access` du projet, quotas) → `AIProposalService.propose` (Zod par opération, `target_version`, idempotence) → ligne `pending` → `evt:proposal-created` → badge dans l'interface. Acceptation : `ai:proposals:accept {id, editedPayload?}` → application transactionnelle via les mêmes services d'écriture avec `ctx.actor='user'`, `activity_log` référençant la proposition. Détails : `MCP_ARCHITECTURE.md` §6.

**F5 · Sauvegarde.** `JobScheduler` (ou action manuelle) → `BackupService` : `backup()` vers `backups/<horodatage>/monespace.db.tmp` → `PRAGMA integrity_check` + `foreign_key_check` sur la copie → renommage atomique → manifeste (taille, SHA-256, version de schéma, nombre de lignes) → copie incrémentale des blobs de pièces jointes → rétention.

**F6 · Synchronisation Google (facultative, phase 6).** `SyncService` : jeton rafraîchi depuis `SecretStore` → `events.list(syncToken)` → pour chaque changement distant : comparer `etag` et `remote_hash_synced` ; pour chaque changement local : comparer `local_hash_synced` ; modification des deux côtés = `sync_conflicts` ouvert (aucune écriture) ; sinon appliquer ; tout est consigné dans `sync_runs`.

**F8 · Corbeille et purge (D07).** *Mise à la corbeille* : `projects:trash {id, v, mode}` / `notes:trash` / `tasks:trash` / `events:trash` / `attachments:trash` → `TrashService.trash` → transaction { `deletion_batches` (racine, compteurs, libellé) ; `deleted_at` + `deletion_batch_id` sur la racine et ses dépendants du même lot ; retrait de `search_index` ; mapping de sync marqué `local_deleted` si l'événement était synchronisé ; `activity_log` `*.trashed` } → `evt:data-changed {op:'trash'}`. *Restauration* : `trash:restore {batchId, strategy?}` → remise à `NULL` (parent d'abord, enfants ensuite), ré-indexation, `*.restored` ; refus `IN_TRASH` si le parent est lui-même en corbeille (choix : restaurer le parent, ou `to_inbox`). *Purge* : `trash:purge-preview` (décomptes, octets) → jeton à usage unique (5 min) → `trash:purge {purgeToken, confirmation:'SUPPRIMER'}` → `DELETE` physiques dans une transaction (`CASCADE`/`SET NULL` de `DATABASE.md` §5), expurgation des propositions IA liées, journal `*.purged` (métadonnées seulement), puis suppression immédiate des blobs devenus orphelins et `incremental_vacuum`. Aucune purge n'est automatique en v1 (H8).

**F7 · Export pour Claude.** `exports:run {projectId, options}` → `ExportService` lit via les repositories → écrit dans `exports/<projet>-<date>/` par fichier temporaire + renommage → renvoie le chemin ; ne contient jamais de secret ni de jeton.

---

## 10. Gestion d'erreurs, journalisation, observabilité

- **Erreurs métier** : classe `AppError { code, message, details? }` (codes stables, `IPC_CONTRACTS.md` §3). Les erreurs inattendues sont journalisées avec un `requestId` et renvoyées au renderer sous forme générique (`INTERNAL`), sans trace de pile.
- **Journaux** : `electron-log` (fichier tournant dans `logs/`, niveau configurable), redaction des champs sensibles (jetons, contenu des notes) ; **pas de télémétrie**, pas de rapport de plantage envoyé (`SECURITY.md` §12).
- **Deux journaux distincts** : `activity_log` (métier, en base, sauvegardé, consultable par l'utilisateur) et fichiers `logs/` (technique, non sauvegardés).

---

## 11. Temps, fuseaux et formats

- Tout instant persistant est en **UTC ISO-8601 avec millisecondes** (`2026-11-12T19:20:08.123Z`).
- Les échéances de tâches sont des **dates calendaires locales** (`due_date`) avec heure optionnelle (`due_time`) : « avant le 15 » ne doit pas glisser au changement d'heure.
- Les événements horodatés stockent l'instant UTC **et** le fuseau IANA d'origine ; les événements « journée entière » stockent `start_date`/`end_date` (fin **exclusive**, convention Google).
- Les calculs de période (« aujourd'hui », « en retard », semaine ISO commençant le lundi) se font côté processus principal avec Luxon dans le fuseau système, la date du jour étant passée en paramètre aux requêtes SQL (testabilité).

---

## 12. Cycle de vie

**Démarrage** : verrou d'instance unique (sinon focaliser la fenêtre existante) → résoudre le dossier de données et refuser un emplacement réseau/OneDrive (WAL y est dangereux) → vérifier la version de schéma (**refuser d'ouvrir une base plus récente que l'application**) → sauvegarde pré-migration si migration nécessaire → migrations → `PRAGMA quick_check` → contrôle de cohérence de l'index de recherche et de la corbeille (chaque `deletion_batch_id` a son lot, et inversement) → démarrer jobs et pont MCP (si activé) → créer la fenêtre → restaurer l'état de fenêtre.

**Arrêt** : annuler/terminer la synchronisation en cours → fermer le pont MCP → vider les jobs → `PRAGMA wal_checkpoint(TRUNCATE)` → fermer la base. Une **fermeture brutale** (§CdC 20) est couverte par WAL + transactions atomiques ; un test de robustesse tue le processus en pleine écriture.

**Fenêtre fermée / zone de notification** : selon D09, fermer la fenêtre peut réduire dans la zone de notification pour que les rappels continuent. Quitter vraiment = menu « Quitter ».

---

## 13. Construction, empaquetage, distribution

- **Build** : `electron-vite` (main + preload + renderer) ; le serveur MCP est empaqueté séparément en un seul `mcp-server.cjs` par esbuild (sans dépendance native).
- **Installeur** : electron-builder, NSIS **par utilisateur** (pas d'élévation), désinstallation propre qui **conserve** `%APPDATA%\MonEspace` par défaut et propose de le supprimer (§CdC 22, « installée et désinstallée proprement »).
- **Durcissement du binaire** : *fuses* via `@electron/fuses` dans `afterPack` (`RunAsNode` désactivé, `EnableNodeCliInspectArguments` désactivé, `OnlyLoadAppFromAsar`, `EnableEmbeddedAsarIntegrityValidation`, `GrantFileProtocolExtraPrivileges` désactivé) ; un script `verify-fuses` fait échouer le build si l'état diffère.
- **Signature / SmartScreen (D15)** : installeur **non signé en v1** (usage personnel) → avertissement SmartScreen attendu ; **l'architecture de build est toutefois prête pour une signature Windows ultérieure** (§13.1). Voir R14.
- **Mises à jour automatiques** : hors périmètre v1 (aucun service cloud requis, §CdC 1.3).

### 13.1 Chaîne de distribution prête pour la signature (D15)

Objectif : ajouter plus tard une signature numérique Windows **en changeant des réglages et un secret, pas la structure du build**.

```
build (electron-vite, esbuild MCP)
  → pack (electron-builder : dossier win-unpacked)
  → afterPack : fuses  ← DOIT précéder toute signature (modifier les fuses invalide une signature existante)
  → SIGNATURE des binaires : app .exe, *.dll, *.node       ┐ crochet unique `scripts/sign.cjs`
  → NSIS : installeur + désinstalleur                       │ (mode `none` en v1 : no-op explicite)
  → SIGNATURE de l'installeur                               ┘
  → verify-fuses · verify-signature · checksums SHA-256 · notes de version
```

| Élément | Choix |
|---|---|
| Point d'extension unique | `electron-builder.yml` référence `scripts/sign.cjs` ; la signature n'est **jamais** codée ailleurs. Variable `SIGNING_MODE` = `none` (défaut, v1) · `pfx` (certificat fichier/jeton matériel) · `azure` (service de signature cloud) · `custom`. |
| Configuration séparée | La partie signature (`electron-builder.signing.yml`, non versionnée) est **fusionnée** à la configuration de base par `scripts/build-win.mjs` seulement si `SIGNING_MODE ≠ none`. La configuration de base ne change pas. |
| Secrets | Jamais dans le dépôt, `package.json` ni `electron-builder.yml` : variables d'environnement, jeton matériel ou service cloud ; `.gitignore` couvre les fichiers de certificat. |
| Identité stable dès la v1 | `appId`, `productName`, éditeur (`publisherName`), icône et métadonnées de version du binaire (`CompanyName`, `FileDescription`, `ProductName`) **fixés dès la phase 1 et jamais modifiés** : ils déterminent l'AUMID des notifications, les raccourcis, le dossier d'installation et la réputation SmartScreen future. L'éditeur déclaré devra **correspondre exactement** au sujet du futur certificat. |
| Horodatage | Paramètre `TIMESTAMP_URL` (RFC 3161) prévu et lu par `sign.cjs` : une signature sans horodatage devient invalide à l'expiration du certificat. |
| Vérification | `verify-signature` (`Get-AuthenticodeSignature`) : en mode `none` attend `NotSigned` et **imprime l'avertissement**, en mode signé exige `Valid` + éditeur attendu + horodatage ; exécuté après `verify-fuses`. |
| Périmètre signé | Exécutable principal, DLL, modules natifs `.node`, installeur, désinstalleur. `mcp-server.cjs` est un script (non signable) : son intégrité repose sur le dossier d'installation par utilisateur (`SECURITY.md` §14). |
| Reproductibilité | SHA-256 de l'installeur toujours publié, signé ou non. |
| Mises à jour | Toujours hors périmètre v1 ; une future mise à jour automatique exigera la signature (même éditeur) et sera un chantier distinct. |
| Éligibilité des services de signature | Conditions (pays, statut d'organisation, coût) **à vérifier au moment du chantier** : elles évoluent et ne sont pas figées ici. |

Le spike **SP3** valide la chaîne complète avec un **certificat de test auto-signé** (jamais conservé) pour prouver l'ordre fuses → signature → installeur → vérification **avant** d'avoir un vrai certificat.

---

## 14. Stratégie de test (correspondance avec §CdC 20)

| Niveau | Outil | Périmètre |
|---|---|---|
| Unitaire | Vitest (Node) | Services, mappers, Zod, path-guard, calculs de dates, assainisseur FTS |
| Intégration | Vitest + **vraie base SQLite** temporaire | Migrations (de zéro et de chaque version), repositories, services, sauvegarde/restauration, export, pont MCP + client SDK, moteur de sync avec **faux serveur Google** local (jamais le vrai) |
| Composants | Vitest + happy-dom + Testing Library | Formulaires, panneau contextuel, file de propositions |
| Bout en bout | Playwright (`_electron`) | Parcours de §CdC 20 « tests fonctionnels » sur l'application empaquetée |
| Sécurité | Vitest + Playwright + script d'audit | Matrice `SECURITY.md` §15 (IPC non déclaré, injection de chemin, XSS Markdown, permissions MCP, fuites de jetons) |
| Robustesse | Scripts d'injection de fautes | Kill en écriture, disque plein, fichier joint absent, sauvegarde interrompue, perte réseau en plein sync, base de 100 000 notes |

**Cibles de performance** (à valider en phases 1 et 4) : ouverture < 2 s sur base de 100 000 notes ; recherche FTS p95 < 50 ms ; liste paginée à clé (*keyset*) < 30 ms ; aucune opération du processus principal > 50 ms sur le chemin de l'UI.

---

## 15. Contradictions, ambiguïtés et hypothèses

### 15.1 Contradictions et écarts relevés dans le cahier des charges

| # | Constat | Traitement proposé |
|---|---|---|
| C1 | §CdC 21 (phase 3) prévoit des **rappels** mais le modèle §19 n'a pas de table correspondante. | Ajout de `reminders` (`DATABASE.md`). |
| C2 | §19 ne contient pas les tables nécessaires à la sync (calendriers, historique, conflits), aux clients MCP et à leur journal, ni aux révisions de notes ni aux liens note↔tâche. | Ajout de `sync_calendars`, `sync_runs`, `sync_conflicts`, `mcp_clients`, `mcp_call_log`, `note_revisions`, `note_task_links`, tables de tags. |
| C3 | §17 : « pas de port réseau » vs §9 : OAuth 2.0 qui exige une redirection locale. | Redirection loopback **éphémère** `127.0.0.1` pendant la connexion uniquement, PKCE + `state`. |
| C4 | §18.5 : le MCP est un « module indépendant utilisant les services métier » mais un serveur stdio lancé par Claude Code est un **autre processus**. | Pont par pipe nommé vers le processus principal (D01). |
| C5 | §15 impose la cohérence des sauvegardes en mode WAL ; une copie de fichier brute est invalide. | API `backup()` uniquement ; copie brute du `.db` interdite (R05). |
| C6 | §5.1 (observation : projet facultatif, catégorie, statut) et §6 (capture : « note ») décrivent deux objets proches. §19 n'a qu'une table `notes`. | Une table `notes` avec `kind` (H1). |
| C7 | §10.2 liste « enregistrer une décision après validation » comme opération distincte alors que §10.3 fait de toute écriture une proposition. | Une *décision* = proposition `note.create` avec catégorie `decision` (pas d'opération distincte en base ; un outil de commodité `propose_decision` existe côté MCP). |
| C8 | §16 distingue **sauvegarde** et **export complet** sans les définir. | Sauvegarde = instantané restaurable de la base + blobs ; export complet = archive zip **portable** (JSON + Markdown + pièces jointes) lisible sans l'application. |
| C9 | §6.2 : raccourci « lorsque l'application est active » vs §21 phase 3 : rappels (nécessitent une application vivante). | Raccourci intra-app ; rappels = processus principal actif ; zone de notification (D09). |
| C10 | §9.1 « synchronisation bidirectionnelle » vs §9.2 « événements Google non modifiables ». | Drapeau `events.is_read_only` ; ces événements ne sont jamais poussés. |
| C11 | §15 place les données dans `%APPDATA%` (Roaming). | Conservé (D08), avec garde contre dossiers réseau/OneDrive ; Local préférable en profil d'entreprise. |
| C12 | §1.3 « évolution sans devoir reconstruire l'application » est ambigu (plugins ? configuration ?). | Interprété comme : migrations de schéma, catégories/paramètres modifiables, registre d'outils MCP déclaratif. **Pas de système de plugins en v1.** |
| C13 | §7.1 « Origine de la tâche » et §8.2 « Origine/Statut » de l'événement n'ont pas de valeurs définies. | Énumérations proposées (`DATABASE.md`). |
| C14 | §13 : empreinte « facultative ». | **Rendue obligatoire** (déduplication, intégrité, GC). |
| C15 | §21 place les **sauvegardes en phase 7**, alors que §15–16 exigent une sauvegarde avant migration (dès la phase 1) et que les données réelles arrivent en phase 2. | Moteur de sauvegarde livré en **phase 1**, interface et restauration guidée en phase 7 (`ROADMAP.md` A2). |
| C16 | Le **tableau de bord** (§11), les **archives** (menu §3.1), les **paramètres** et les **raccourcis configurables** (§14.3) n'apparaissent dans aucune phase de §21. | Affectés aux phases 2 à 4 (`ROADMAP.md` A3). |
| C17 | §22 exige « les conflits de synchronisation sont détectés » alors que §9 et §1.3 rendent Google **facultatif** (D10). | Ce critère est **conditionnel** à la livraison de la phase 6 ; la v1.0 peut être livrée sans Google (« Google Calendar peut être désactivé » est alors trivialement vrai). Voir §17.1, point P1. |
| C18 | « Restauration » désigne deux choses : §4.4 (restaurer un projet archivé), §16 (restaurer une sauvegarde) ; D07 en ajoute une troisième (restaurer depuis la corbeille). | Vocabulaire figé : **Archiver / Désarchiver**, **Mettre à la corbeille / Restaurer depuis la corbeille / Supprimer définitivement**, **Restaurer une sauvegarde**. Canaux IPC distincts (`projects:restore`, `trash:restore`, `backups:restore-*`). |
| C19 | §4.4, §8.3 et §19 (« stratégies de suppression ») : « supprimer après confirmation ». | Satisfait par la corbeille (D07) : la suppression est confirmée, réversible, puis définitive sur confirmation explicite. Le cahier des charges n'est pas modifié. |

### 15.2 Hypothèses d'interprétation

| # | Hypothèse | Statut |
|---|---|---|
| H1 | `notes.kind` ∈ {`observation`, `note`} dans **une table unique** (D18). Une observation appartient au carnet de bord (catégorie, statut ouvert/résolu). La capture rapide crée par défaut une observation **sans projet** (« À trier »). Les « Notes » de la fiche projet sont de kind `note`. | ✅ **Validée** (table unique + capture sans projet) |
| H2 | Statut d'une observation : `open` ou `resolved` (utile surtout pour la catégorie *Problème rencontré*). L'**archivage** est indépendant (`archived_at`) : une note résolue peut être archivée sans perdre son statut. | À confirmer |
| H3 | « À trier » = observations/notes dont `project_id IS NULL`, non archivées et **non supprimées**. | À confirmer |
| H4 | L'« état d'avancement » d'un projet est **calculé** (tâches terminées / tâches non annulées et non supprimées) avec surcharge manuelle facultative. | À confirmer |
| H5 | Les catégories de notes sont celles du §5.2 (système, non supprimables) ; les catégories de projets sont libres. | À confirmer |
| H6 | « Restaurer » un projet archivé le ramène à son `previous_status`. | À confirmer |
| H7 | Interface en **français uniquement** en v1, chaînes centralisées pour faciliter une traduction ultérieure (D16). | À confirmer (D16) |
| H8 | **Corbeille sans purge automatique** : un élément reste en corbeille jusqu'à restauration ou purge manuelle confirmée ; la page Archives → Corbeille affiche le volume occupé. | Défaut retenu — à confirmer |
| H9 | **Restauration d'un enfant dont le parent est en corbeille** : refus `IN_TRASH` avec deux choix — restaurer d'abord le parent, ou restaurer l'enfant dans « À trier » (notes, tâches, événements ; pas les pièces jointes). | Défaut retenu — à confirmer |
| H10 | **Tags et catégories** : pas de corbeille ; une catégorie utilisateur s'**archive** (suppression physique seulement si inutilisée) ; la suppression d'un tag exige une confirmation avec décompte et consigne dans le journal la liste des éléments concernés. | Défaut retenu — à confirmer |
| H11 | `propose_task_update` ne modifie que `status` et `descriptionMd` d'une tâche existante (clôture, annulation, reprise, note de clôture) ; aucun autre champ. | Défaut retenu — à confirmer |
| H12 | **Suppression d'un projet** : deux modes — `with_content` (le projet et son contenu partent ensemble dans un lot restaurable d'un bloc) ou `detach` (seul le projet part en corbeille ; notes, tâches, événements deviennent « sans projet »). | Défaut retenu — à confirmer |
| H13 | **Historique des opérations** : conservé après purge sous forme de **métadonnées** (type, libellé, date, décomptes, acteur) ; jamais de contenu de note copié dans `activity_log`. | Défaut retenu — à confirmer |

---

## 16. Hors périmètre v1 (fonctionnalités à reporter)

Récurrence d'événements créée localement ; **Google Calendar lui-même est facultatif et peut être livré après la v1.0 (phase 6, §17.1 P1)** ; multi-calendriers Google (calendrier principal seulement) ; chiffrement de la base au repos (D14) ; mises à jour automatiques ; système de plugins ; invitations/participants et visioconférence Google (non modélisés ; préservés côté Google car les mises à jour se font par `PATCH` partiel conditionné par `etag`) ; **purge automatique de la corbeille** et re-rattachement automatique du contenu détaché à la restauration d'un projet ; versionnage des pièces jointes ; sauvegardes chiffrées ou externes ; application mobile ; collaboration multi-utilisateur ; raccourci clavier **global** (hors application active) ; outil MCP de suppression.

---

## 17. Registre des décisions

Chaque décision a une **recommandation**, un **statut** (au 12/11/2026, après arbitrage de l'utilisateur) et une alternative. Légende : ✅ validée · 🔄 validée **avec modification** · ⏳ en attente d'arbitrage.

| ID | Décision | Recommandation (état courant) | Statut | Alternative / impact |
|---|---|---|---|---|
| **D01** | Accès du serveur MCP aux données | **Pont par pipe nommé** vers le processus principal (jeton, portées, un seul écrivain). | ✅ Validée | Lecture SQLite directe : fonctionne application fermée, mais duplique la politique de sécurité, exige un second build natif et casse l'unicité de l'écrivain. |
| **D02** | Lancement du serveur MCP par Claude Code | `node mcp-server.cjs` avec le **Node.js système (version de référence 24.21.0)** ; plancher technique ≥ 20 vérifié au démarrage du serveur ; fuse `RunAsNode` **désactivé**. | ✅ Validée | Exécutable autonome (Node SEA) : aucun Node requis, build plus lourd (repli prévu). `ELECTRON_RUN_AS_NODE` : déconseillé. |
| **D03** | Pilote SQLite | **better-sqlite3 13.1.1** derrière une interface `Db`. | ⏳ | `node:sqlite` (repli prévu, déjà vérifié : FTS5 et `backup`). |
| **D04** | Version de TypeScript | **6.0.3** (compatibilité `typescript-eslint`). | ⏳ | TypeScript 7.0.2 quand le lint le supportera. |
| **D05** | Bibliothèque d'agenda | **FullCalendar 6.1.22** (tous les paquets épinglés). | ⏳ | Schedule-X ou react-big-calendar. |
| **D06** | Éditeur Markdown | **CodeMirror 6** + aperçu `react-markdown`. | ⏳ | WYSIWYG (Tiptap/Milkdown) : plus lourd, altère le Markdown source. |
| **D07** | Suppression | **Corbeille à suppression logique** : mise à la corbeille réversible (lots), restauration, **suppression définitive uniquement sur confirmation explicite** (aperçu + jeton + phrase `SUPPRIMER`) ; pas de purge automatique ; **historique des opérations conservé** (métadonnées, sans contenu). Détails : `DATABASE.md` §5, `IPC_CONTRACTS.md` §5.14, H8–H13. | 🔄 Validée, modifiée (initialement : suppression définitive immédiate + instantané JSON) | Retour à la suppression définitive immédiate : plus simple, mais sans filet. |
| **D08** | Emplacement des données | `%APPDATA%\MonEspace\` comme au cahier des charges, déplaçable. | ⏳ | `%LOCALAPPDATA%` si profil itinérant. |
| **D09** | Rappels et arrière-plan | Option « **réduire dans la zone de notification** à la fermeture » + « démarrer avec Windows » (désactivé par défaut, facultatif). | ✅ Validée | Rappels uniquement application ouverte. |
| **D10** | Google Calendar | **Facultatif et isolé** (§6.4) : application 100 % fonctionnelle sans compte Google ni Google Cloud ; aucun paquet ni schéma Google avant la phase 6 ; désactivé par défaut ; contraintes OAuth documentées (`SECURITY.md` §8.5) ; quand l'utilisateur voudra l'activer : **son** client OAuth « application de bureau », publié « en production (non vérifié) », calendrier principal. | 🔄 Validée, modifiée (initialement : intégration prévue dans le périmètre standard) | Identifiant client embarqué : secret partagé + vérification Google ; mode « test » : jetons expirant à 7 jours. |
| **D11** | Permissions MCP | MCP **désactivé par défaut** ; permission par projet `none` / `read` / `propose` (défaut `read`) ; **aucune suppression, restauration ni purge par MCP en v1** ; éléments en corbeille invisibles pour MCP. | ✅ Validée | Outil de suppression avec double confirmation : possible en v2. |
| **D12** | Pièces jointes | **Copie** dans le magasin, SHA-256 obligatoire, **100 Mo max**, types autorisés listés, jamais d'ouverture automatique d'exécutables/archives. | ⏳ | Lien vers le fichier d'origine : fragile. |
| **D13** | Sauvegardes | Quotidienne ; rétention **7 quotidiennes + 4 hebdomadaires + 3 mensuelles + 5 pré-migration** ; pièces jointes incrémentales ; **les sauvegardes contiennent la corbeille**. | ⏳ | Rétention plus courte, base seule. |
| **D14** | Chiffrement au repos | **Reporté** ; s'appuyer sur BitLocker. | ⏳ | SQLCipher en v2 (impacte sauvegardes et MCP). |
| **D15** | Distribution | NSIS par utilisateur, **non signé en v1**, sans mise à jour automatique ; **chaîne de build prête pour une signature ultérieure** (point d'extension unique `sign.cjs`, ordre fuses → signature, identité stable, `verify-signature` ; §13.1). | 🔄 Validée (non signé), complétée (architecture prête) | Signer dès la v1 : supprime SmartScreen ; coût et démarches. **Constat 12/11/2026 : Smart App Control bloque l'installeur non signé sur ce poste ; lancement sans installeur en attendant (R14).** |
| **D16** | Langue | **Français uniquement**, chaînes centralisées. | ⏳ | i18n complète dès la v1. |
| **D17** | Version d'Electron | **45.x**. | ⏳ | 44.x (plus mûre) ; ne change ni Node (24.22) ni l'architecture. |
| **D18** | Sémantique notes/observations | **Table unique `notes` avec `kind`** ; capture rapide **sans projet** autorisée (H1). Hypothèses H2–H6 à confirmer. | ✅ Validée (H1) · ⏳ H2–H6 | Deux tables distinctes. |

**Ajout validé hors registre** : outil MCP **`propose_task_update`** (proposition de clôture ou de mise à jour de statut d'une tâche, toujours soumise à validation humaine ; `MCP_ARCHITECTURE.md` §7.2, H11).

### 17.1 Points restant à arbitrer

| # | Point | Recommandation |
|---|---|---|
| **P1** | **Moment de la phase 6 (Google)** : D10 dit « intégration ultérieure ». | Livrer la **v1.0 sans Google** (phases 0 à 5 puis 7) et réaliser la phase 6 ensuite (v1.1). Le critère §22 sur les conflits de synchronisation devient alors conditionnel (C17). |
| **P2** | Décisions **D03, D04, D05, D06, D08, D12, D13, D14, D16, D17** et hypothèses **H2–H6** : non encore arbitrées. | Les valider en bloc (recommandations ci-dessus) ou les amender. |
| **P3** | Hypothèses **nouvelles** introduites par la corbeille et `propose_task_update` : **H8 à H13**. | Les valider en bloc ou les amender. |

---

## 18. Cohérence avec les autres documents

Ce document est la **source de vérité** des décisions (Dnn). `DEPENDENCIES.md` justifie les versions de chaque brique ; `DATABASE.md` détaille les tables évoquées ici ; `IPC_CONTRACTS.md` fixe les canaux et l'enveloppe d'erreur ; `MCP_ARCHITECTURE.md` détaille D01/D02/D11 et la méthode A ; `SECURITY.md` en tire le modèle de menace ; `RISKS.md` liste les risques résiduels et leurs mitigations ; `ROADMAP.md` ordonne la réalisation en tenant compte des spikes de validation.


---

## 19. Journal des révisions

### Version 1.1 — 12 novembre 2026 : intégration de l'arbitrage utilisateur

| Sujet | Changement | Documents touchés |
|---|---|---|
| **D07 — Corbeille** | Suppression logique par lots, restauration, purge confirmée, historique des opérations ; `TrashService` ; canaux `*:trash`, `trash:*` ; nouveau code d'erreur `IN_TRASH` ; tables/colonnes `deleted_at`, `deletion_batch_id`, `deletion_batches` ; `secure_delete` + `auto_vacuum` ; invisibilité MCP/recherche/export. | ARCHITECTURE, DATABASE, IPC_CONTRACTS, SECURITY, MCP_ARCHITECTURE, RISKS, ROADMAP |
| **D10 — Google facultatif** | Module isolé (§6.4), dépendances et schéma différés à la phase 6, `SecretStore` déplacé en phase 6, contraintes OAuth documentées (`SECURITY.md` §8.5), critère §22 conditionnel (C17). | ARCHITECTURE, DEPENDENCIES, DATABASE, IPC_CONTRACTS, SECURITY, RISKS, ROADMAP |
| **D15 — Signature** | Chaîne de distribution prête pour la signature (§13.1), `verify-signature`, identité stable, spike SP3 étendu. | ARCHITECTURE, SECURITY, RISKS, ROADMAP, DEPENDENCIES |
| **D01, D02, D09, D11** | Statuts validés ; D02 : Node système 24.21 de référence. | ARCHITECTURE, MCP_ARCHITECTURE, DEPENDENCIES |
| **`propose_task_update`** | Nouvelle opération `task.update` et nouvel outil MCP. | MCP_ARCHITECTURE, DATABASE, IPC_CONTRACTS, SECURITY, ROADMAP |
| **H1 / D18** | Table unique `notes` + capture sans projet validées. | ARCHITECTURE |

### Incohérences relevées entre documents et corrigées

| # | Incohérence | Correction |
|---|---|---|
| I1 | Les **spikes** « S1–S5 » (ROADMAP, DEPENDENCIES, RISKS…) portaient les mêmes libellés que les **tests de sécurité** « S-01–S-30 ». | Spikes renommés **SP1–SP5** partout. |
| I2 | `SECURITY.md` §5 imposait `PRAGMA secure_delete = FAST`, absent de la liste des PRAGMA de `DATABASE.md` §1.1 et d'ARCHITECTURE §6.3. | Ajouté aux deux (et `auto_vacuum`). |
| I3 | `SecretStore` planifié en phase 1 alors qu'il ne sert qu'à Google (phase 6). | Déplacé en phase 6. |
| I4 | Compteurs de validation du DDL (`DATABASE.md`) périmés après l'ajout de la corbeille. | Mis à jour après nouvel essai (voir `DATABASE.md` §3.1). |
| I5 | `RISKS.md` R22 et ARCHITECTURE §16 décrivaient encore une suppression définitive sans corbeille. | Réécrits. |

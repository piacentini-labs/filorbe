# FILORBE – Personal Workspace · Contrats de communication Electron IPC

| | |
|---|---|
| **Version du document** | 1.1 – corbeille (D07), sync rattaché à la phase 6 (D10), `task.update` |
| **Date** | 12 novembre 2026 |
| **Statut** | Contrats proposés. **Aucun code écrit.** |
| **Périmètre** | Communication **renderer ⇄ processus principal** (Electron IPC). Le protocole du pont MCP (pipe nommé) est décrit dans `MCP_ARCHITECTURE.md` §9. |
| **Documents liés** | `ARCHITECTURE.md` §5, §7 · `DATABASE.md` · `SECURITY.md` §4 |

Exigences couvertes : §CdC 17 (« contextIsolation activé », « nodeIntegration désactivé », « preload limité », « API IPC explicitement autorisée », « validation des entrées », « aucun accès arbitraire à la base depuis React »), §CdC 18.2 (preload).

---

## 1. Principes

| # | Principe |
|---|---|
| P1 | **Requête/réponse uniquement** : `ipcRenderer.invoke` ⇄ `ipcMain.handle`. Jamais `send`/`sendSync` pour une requête ; `sendSync` est interdit (bloque le renderer). |
| P2 | **Liste blanche de canaux** définie une seule fois dans `src/shared/ipc/contract.ts`. Le preload et le processus principal en dérivent leurs tables ; un canal non déclaré n'existe pas. |
| P3 | **Pas d'API générique** : aucun `invoke(channel, …)`, `on(channel, …)`, ni passage de nom de canal par le renderer. Le renderer appelle des **méthodes nommées** (`monEspace.projects.create(...)`). |
| P4 | **Validation de confiance dans le processus principal** (Zod `.strict()`) ; la validation du renderer (formulaires) n'est qu'un confort. |
| P5 | **Aucune donnée brute de la base** : seules des DTO sérialisables (JSON) sortent ; jamais de SQL, de chemin disque absolu, de jeton ni de secret. |
| P6 | **Aucun chemin de fichier venant du renderer** n'est utilisé pour lire ou écrire (§7) : les fichiers se désignent par `id`. |
| P7 | **Enveloppe de réponse uniforme** `Result<T>` : le renderer ne reçoit jamais d'exception brute. |
| P8 | **Concurrence optimiste** : toute mise à jour porte la `version` lue ; divergence ⇒ `CONFLICT`. |
| P9 | **Événements poussés** (main → renderer) via un petit jeu fixe de canaux `evt:*`, sans payload sensible. |
| P10 | **Supprimer en deux temps (D07)** : les canaux `*:trash` (type **T**, réversible) ne détruisent rien ; seule la purge `trash:purge` (type **D**) supprime physiquement, après aperçu, jeton à usage unique et phrase de confirmation revalidés côté serveur. Aucun canal ne permet la suppression définitive directe d'une note, tâche, événement, projet ou pièce jointe. |

---

## 2. Types communs et enveloppe

```ts
// src/shared/ipc/common.ts  (documentation — non implémenté)
type Id = string;            // UUID v7, 36 caractères
type IsoInstant = string;    // 2026-11-12T19:20:08.123Z
type LocalDate = string;     // 2026-11-15
type LocalTime = string;     // 17:30

type Result<T> =
  | { ok: true;  data: T }
  | { ok: false; error: IpcError };

interface IpcError {
  code: ErrorCode;                               // §3
  message: string;                               // français, affichable
  fieldErrors?: Record<string, string[]>;        // pour VALIDATION
  current?: { version: number };                 // pour CONFLICT
  requestId: string;                             // corrélation avec les journaux
}

interface Page<T> { items: T[]; nextCursor: string | null }
interface ListQuery { cursor?: string; limit?: number }   // limit 1..200, défaut 50

type JobHandle = { jobId: Id };                  // opérations longues : progression via evt:*, annulation via jobs:cancel
```

DTO principaux (extraits ; tous les champs sont documentés dans `shared/contracts/*.ts`) :

```ts
interface ProjectDto { id; name; description; categoryId; priority; status; previousStatus; color; icon;
                       notesMd; progress: number|null; aiAccess: 'none'|'read'|'propose';
                       counts: { openTasks; notes; events; attachments };
                       createdAt; updatedAt; completedAt; archivedAt; version }
interface NoteDto    { id; projectId; kind: 'observation'|'note'; title; bodyMd; categoryId; status: 'open'|'resolved';
                       resolvedAt; archivedAt; tags: string[]; attachmentCount; linkedTaskIds: Id[];
                       origin; createdAt; updatedAt; version }
interface TaskDto    { id; projectId; title; descriptionMd; priority; status; startDate; dueDate; dueTime; completedAt;
                       origin; originNoteId: Id|null; tags: string[]; scheduled: boolean; createdAt; updatedAt; version }
interface EventDto   { id; title; descriptionMd; location; allDay; startAt; endAt; startDate; endDate; timezone;
                       projectId; taskId; origin; status; isReadOnly; /* externalId: string|null — ajouté en phase 6 (Google) */ createdAt; updatedAt; version }
interface AttachmentDto { id; ownerType; ownerId; fileName; mimeType; sizeBytes; sha256; addedAt; missing: boolean; previewUrl: string /* attachment://file/<id> */ }
interface TrashItemDto { batchId; rootType: 'project'|'note'|'task'|'event'|'attachment'; rootId; label; mode: 'single'|'with_content'|'detach';
                        counts: { notes; tasks; events; attachments }; totalBytes; deletedAt; actorType: 'user'|'sync'|'system';
                        parentInTrash: boolean /* le parent d'origine est lui-même en corbeille (restauration : H9) */ }
interface ProposalDto { id; origin; operation; targetType; targetId; projectId; payload; editedPayload; rationale;
                        status; createdAt; decidedAt; appliedAt; errorCode; errorMessage; staleTarget: boolean; version }
```

---

## 3. Codes d'erreur

| Code | Signification | Réaction du renderer |
|---|---|---|
| `VALIDATION` | Entrée invalide (`fieldErrors` fourni) | Afficher sous les champs |
| `NOT_FOUND` | Élément inexistant | Message + rafraîchir la liste |
| `CONFLICT` | `version` périmée ; `current.version` fourni | Proposer de recharger / comparer |
| `FORBIDDEN` | Action interdite par la politique (ex. événement en lecture seule) | Message explicite |
| `PRECONDITION` | Règle métier non satisfaite (ex. purge bloquée par un élément actif encore rattaché) | Message + choix |
| `IN_TRASH` | L'élément ou son parent est dans la corbeille (modification, restauration d'un enfant, proposition IA sur une cible en corbeille) | Proposer « Restaurer le parent » ou « Restaurer dans À trier » (H9) |
| `CONFIRMATION_REQUIRED` | Action **irréversible** (purge, suppression de tag, restauration de sauvegarde) sans confirmation valide | Ouvrir la boîte de confirmation |
| `FILE_REJECTED` | Pièce jointe refusée (type, taille, chemin) | Détail du motif |
| `FILE_MISSING` | Blob absent du disque | Proposer de re-joindre |
| `BUSY` | Opération exclusive déjà en cours (sauvegarde, sync, restauration) | Réessayer / suivre la progression |
| `OFFLINE` | Réseau indisponible (sync) | Bannière non bloquante |
| `AUTH_REQUIRED` | Reconnexion Google nécessaire | Bouton « Reconnecter » |
| `RATE_LIMITED` | Trop d'appels (garde anti-emballement) | Ralentir |
| `UNSUPPORTED` | Fonction désactivée/inconnue | — |
| `INTERNAL` | Erreur inattendue (aucun détail) | Message générique + `requestId` |

---

## 4. Registre typé et génération du preload

```ts
// src/shared/ipc/contract.ts (esquisse — documentation)
export const contract = defineContract({
  'projects:create': { input: ProjectCreateSchema, output: ProjectDtoSchema, access: 'write' },
  'projects:list':   { input: ProjectListSchema,   output: PageOf(ProjectDtoSchema), access: 'read' },
  // …
} as const);
```

- **Processus principal** : `registerHandlers(contract, implementations)` appelle `ipcMain.handle(channel, guard(…))` pour **chaque** entrée du contrat et vérifie à la compilation qu'aucune implémentation ne manque ni ne déborde.
- **Garde commune** (`ipc/guard.ts`) exécutée pour chaque appel : (1) contrôle de l'expéditeur (§8) → (2) `schema.safeParse(input)` → (3) contrôle de limite de débit → (4) exécution du handler avec `ActorContext{actor:'user'}` → (5) validation de sortie en développement (assert) → (6) mapping d'erreur vers `IpcError`.
- **Preload** : construit `window.monEspace` en parcourant **les clés du contrat importé** (constante de build). Les noms de méthodes sont dérivés (`projects:create` → `monEspace.projects.create`). Objet **gelé**.
- **Typage de bout en bout** : `window.monEspace` est typé depuis le contrat ; le renderer ne voit que des fonctions retournant `Promise<Result<T>>`.

Forme de l'API exposée :

```ts
interface MonEspaceApi {
  app: { getInfo(): R<AppInfo>; openDataFolder(): R<void>; quit(): R<void> };
  settings: { getAll(): R<Settings>; set(i: {key; value}): R<void> };
  projects: { … }; notes: { … }; tasks: { … }; events: { … }; reminders: { … };
  attachments: { … }; tags: { … }; categories: { … };
  search: { … }; dashboard: { get(): R<DashboardDto> }; activity: { list(q): R<Page<ActivityDto>> };
  exports: { … }; backups: { … }; trash: { … }; ai: { … };
  sync: { … };                                    // phase 6 seulement (Google facultatif, D10) : absent du contrat avant
  jobs: { cancel(i: JobHandle): R<void> };
  on: {                                           // abonnements ; chacun renvoie une fonction de désabonnement
    dataChanged(cb: (e: DataChanged) => void): () => void;
    proposalCreated(cb): () => void;  syncProgress(cb): () => void;  backupProgress(cb): () => void;
    reminderDue(cb): () => void;  quickCaptureOpen(cb): () => void;  navigate(cb): () => void;
    mcpStatus(cb): () => void;  fatalError(cb): () => void;
  };
  files: { pathForDroppedFile(f: File): string };   // §7, usage restreint
}
```

---

## 5. Catalogue des canaux

Notation : **R** = lecture, **W** = écriture (journalisée dans `activity_log`), **T** = mise à la corbeille (réversible, journalisée, confirmation simple + bouton « Annuler »), **D** = destructif **irréversible** (confirmation forte revalidée côté serveur). Toutes les entrées sont `.strict()`. `v` désigne la `version` attendue.

### 5.1 `app` · `settings` · `jobs`

| Canal | Entrée | Sortie | Type | Notes |
|---|---|---|---|---|
| `app:get-info` | — | `{ version, electron, chrome, node, schemaVersion, dataDirLabel, platform }` | R | `dataDirLabel` n'expose pas le chemin complet sauf demande explicite. |
| `app:open-data-folder` | — | `void` | R | Ouvre le dossier de données **fixe** dans l'Explorateur. |
| `app:quit` | — | `void` | W | Déclenche l'arrêt propre (§ARCHITECTURE 12). |
| `app:open-external` | `{ url }` | `{ opened: boolean }` | R | Schémas `http`/`https`/`mailto` uniquement, ≤ 2048 car., sans identifiants intégrés ; confirmation native à la première rencontre d'un nom d'hôte (`SECURITY.md` §7.3). |
| `settings:get-all` | — | `Settings` | R | Valeurs typées. |
| `settings:set` | `{ key, value }` | `void` | W | `key` ∈ liste blanche ; `value` validé par le schéma propre à la clé. Les clés sensibles (jetons) **n'existent pas** ici. |
| `jobs:cancel` | `{ jobId }` | `void` | W | Annule export, sauvegarde ou sync cancellables. |

### 5.2 `projects`

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `projects:list` | `{ status?[], categoryId?, text?, archived?: boolean } & ListQuery` | `Page<ProjectDto>` | R |
| `projects:get` | `{ id }` | `ProjectDto` | R |
| `projects:create` | `{ name, description?, categoryId?, priority?, status?, color?, icon?, notesMd? }` | `ProjectDto` | W |
| `projects:update` | `{ id, v, patch }` (champs modifiables) | `ProjectDto` | W |
| `projects:set-status` | `{ id, v, status }` (`on_hold`, `done`, `in_progress`…) | `ProjectDto` | W |
| `projects:archive` | `{ id, v }` | `ProjectDto` | W |
| `projects:restore` | `{ id, v }` | `ProjectDto` | W |
| `projects:trash-preview` | `{ id }` | `{ notes, tasks, events, attachments, totalBytes }` (éléments actifs concernés) | R |
| `projects:trash` | `{ id, v, mode: 'with_content'\|'detach' }` | `{ batchId }` | **T** |
| `projects:set-ai-access` | `{ id, v, aiAccess }` | `ProjectDto` | W |

`projects:trash` ne détruit rien : `with_content` place le projet **et** son contenu dans un seul lot restaurable ; `detach` place le projet seul en corbeille et laisse le contenu sans projet (H12). La suppression définitive passe par `trash:purge` (§5.14).

### 5.3 `notes` (observations et notes)

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `notes:list` | `{ projectId?: Id\|null /* null = À trier */, kind?, categoryId?, status?, from?, to?, tag?, archived? } & ListQuery` | `Page<NoteDto>` (ordre chronologique inverse) | R |
| `notes:get` | `{ id }` | `NoteDto` | R |
| `notes:create` | `{ projectId?, kind?, title?, bodyMd?, categoryId?, tags?[], origin?: 'manual'\|'quick_capture' }` | `NoteDto` | W |
| `notes:update` | `{ id, v, patch: { title?, bodyMd?, categoryId?, tags? } }` | `NoteDto` | W |
| `notes:set-status` | `{ id, v, status: 'open'\|'resolved' }` | `NoteDto` | W |
| `notes:assign-project` | `{ id, v, projectId: Id\|null }` | `NoteDto` | W |
| `notes:archive` / `notes:unarchive` | `{ id, v }` | `NoteDto` | W |
| `notes:revisions` | `{ id } & ListQuery` | `Page<NoteRevisionDto>` | R |
| `notes:trash` | `{ id, v }` | `{ batchId }` | **T** |

### 5.4 `tasks`

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `tasks:list` | `{ view: 'all'\|'today'\|'week'\|'overdue'\|'waiting'\|'no_due'\|'done', projectId?, priority?, tag?, text? } & ListQuery` | `Page<TaskDto>` | R |
| `tasks:list-unscheduled` | `{ projectId? } & ListQuery` | `Page<TaskDto>` | R |
| `tasks:get` | `{ id }` | `TaskDto` | R |
| `tasks:create` | `{ title, descriptionMd?, projectId?, priority?, startDate?, dueDate?, dueTime?, tags?[] }` | `TaskDto` | W |
| `tasks:create-from-note` | `{ noteId, overrides?: { title?, dueDate?, priority?, projectId? } }` | `TaskDto` | W |
| `tasks:update` | `{ id, v, patch }` | `TaskDto` | W |
| `tasks:set-status` | `{ id, v, status }` (renseigne `completedAt` si `done`) | `TaskDto` | W |
| `tasks:link-note` / `tasks:unlink-note` | `{ taskId, noteId }` | `void` | W |
| `tasks:trash` | `{ id, v }` | `{ batchId }` | **T** |

La « date du jour » est déterminée par le **processus principal** (fuseau système) ; le renderer ne la transmet pas.

### 5.5 `events` (agenda)

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `events:list-range` | `{ from: IsoInstant, to: IsoInstant, projectId?[] }` | `EventDto[]` (plafonné ; erreur `VALIDATION` si plage > 400 jours) | R |
| `events:list-past` | `{ projectId? } & ListQuery` | `Page<EventDto>` | R |
| `events:get` | `{ id }` | `EventDto` | R |
| `events:create` | `{ title, descriptionMd?, location?, allDay, startAt?/endAt? \| startDate?/endDate?, timezone?, projectId?, taskId? }` | `EventDto` | W |
| `events:create-from-task` | `{ taskId, startAt, endAt, allDay? }` | `EventDto` | W |
| `events:update` | `{ id, v, patch }` | `EventDto` | W (refus `FORBIDDEN` si `isReadOnly`) |
| `events:move` | `{ id, v, startAt?/endAt? \| startDate?/endDate?, allDay }` | `EventDto` | W (glisser-déposer) |
| `events:trash` | `{ id, v }` | `{ batchId }` | **T** (refus `FORBIDDEN` si `isReadOnly`) |

### 5.6 `reminders`

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `reminders:set` | `{ target: {type:'task'\|'event', id}, offsetsMinutes: number[] }` | `ReminderDto[]` | W |
| `reminders:list-upcoming` | `{ limit? }` | `ReminderDto[]` | R |
| `reminders:snooze` / `reminders:dismiss` | `{ id, minutes? }` | `void` | W |

### 5.7 `attachments`

| Canal | Entrée | Sortie | Type | Notes |
|---|---|---|---|---|
| `attachments:add-from-dialog` | `{ owner: {type, id} }` | `AttachmentDto[]` | W | Le **processus principal** ouvre la boîte de sélection (`dialog.showOpenDialog`). |
| `attachments:register-drop` | `{ paths: string[] }` (≤ 20) | `{ dropToken }` | R | Émis par le preload sur un `drop` de confiance (§7) ; jeton à usage unique, 30 s. Les chemins ne sont pas utilisés avant revalidation. |
| `attachments:add-from-dropped` | `{ owner, dropToken }` | `AttachmentDto[]` | W | `dropToken` délivré par `attachments:register-drop`. |
| `attachments:list` | `{ owner }` | `AttachmentDto[]` | R | |
| `attachments:open` | `{ id }` | `{ opened: boolean; revealed: boolean }` | R | Ouvre avec l'application par défaut **seulement** pour les types sûrs (§SECURITY 6) ; sinon affiche dans l'Explorateur. |
| `attachments:reveal` | `{ id }` | `void` | R | `shell.showItemInFolder` sur le chemin résolu côté principal. |
| `attachments:trash` | `{ id }` | `{ batchId }` | **T** | Le blob reste sur disque jusqu'à la purge. |
| `attachments:verify` | `{ id }` | `{ ok: boolean; reason? }` | R | Recalcule le SHA-256. |

L'aperçu (images, PDF) passe par le protocole **`attachment://file/<id>`** (§7), pas par l'IPC.

### 5.8 `tags` · `categories`

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `tags:list` / `tags:suggest` | `{ text? , limit? }` | `TagDto[]` | R |
| `tags:rename` / `tags:delete` | `{ id, v, name? }` | `TagDto \| void` | W / **D** |
| `categories:list` | `{ scope: 'project'\|'note' }` | `CategoryDto[]` | R |
| `categories:create` / `categories:update` / `categories:archive` | `{ scope, label, color?, … }` | `CategoryDto` | W (système : libellé/couleur seulement) |

### 5.9 `search` · `dashboard` · `activity`

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `search:query` | `{ q, types?[], projectId?, categoryCode?, from?, to? } & ListQuery` | `Page<SearchHitDto>` (extraits sûrs, §DATABASE 7) | R |
| `search:reindex` | — | `JobHandle` | W |
| `dashboard:get` | — | `DashboardDto` | R |
| `activity:list` | `{ projectId?, entityType?, entityId?, actorType?, actionPrefix? /* ex. 'trash.', '*.purged' via kind */, from?, to? } & ListQuery` | `Page<ActivityDto>` | R |

### 5.10 `exports` (méthode A)

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `exports:preview` | `{ projectId, options: ExportOptions }` | `{ files: {name; approxBytes}[]; counts }` | R |
| `exports:run` | `{ projectId, options: ExportOptions, destination: 'default'\|'choose' }` | `JobHandle` (résultat par `evt:*`) | W |
| `exports:run-full` | `{ destination: 'choose' }` | `JobHandle` | W |
| `exports:reveal` | `{ exportId }` | `void` | R |

```ts
interface ExportOptions {
  scope: 'full' | 'period' | 'selection' | 'open_tasks';
  period?: { from: LocalDate; to: LocalDate };
  noteIds?: Id[];                              // si scope = 'selection'
  include: { presentation; state; history; problems; tasks; decisions; claudeContext; documents: boolean };
  format: 'markdown' | 'markdown+json';
}
```

### 5.11 `backups`

| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `backups:list` | — | `BackupDto[]` (issu des manifestes de fichiers, §SECURITY 11) | R |
| `backups:run` | `{ label? }` | `JobHandle` | W |
| `backups:verify` | `{ backupId }` | `{ ok; integrity; foreignKeys; schemaVersion }` | R |
| `backups:restore-prepare` | `{ backupId }` | `{ restoreToken, summary: {createdAt; schemaVersion; counts}, willOverwrite: true }` | R |
| `backups:restore-confirm` | `{ restoreToken, confirmation: 'RESTAURER' }` | `void` (l'application redémarre) | **D** |
| `backups:delete` | `{ backupId }` | `void` | **D** |

La restauration est **en deux temps** (§CdC 16) : `prepare` valide l'archive et renvoie un jeton à usage unique (expire en 5 min) ; `confirm` exige la phrase de confirmation. Avant remplacement, une sauvegarde **de l'état courant** est créée automatiquement.

### 5.12 `sync` (Google Calendar) — **phase 6, facultatif (D10)**

Ces canaux, `evt:sync-progress` et `window.monEspace.sync` n'entrent dans le contrat qu'avec la phase 6 ; avant, ils n'existent pas (un appel forgé est rejeté comme tout canal non déclaré). L'application ne dépend d'aucun d'eux.


| Canal | Entrée | Sortie | Type |
|---|---|---|---|
| `sync:get-status` | — | `{ accounts: SyncAccountDto[]; openConflicts: number; online: boolean }` | R |
| `sync:connect-start` | `{ calendar: 'primary' }` | `JobHandle` | W (ouvre le navigateur système ; progression via `evt:sync-progress`) |
| `sync:disconnect` | `{ accountId, importedEvents: 'keep_local'\|'delete' }` | `void` | **D** (révoque le jeton) |
| `sync:run` | `{ accountId }` | `JobHandle` | W |
| `sync:set-options` | `{ accountId, autoSync, intervalMin, direction }` | `SyncAccountDto` | W |
| `sync:list-runs` | `{ accountId } & ListQuery` | `Page<SyncRunDto>` | R |
| `sync:list-conflicts` | `{ status?: 'open' } & ListQuery` | `Page<SyncConflictDto>` | R |
| `sync:resolve-conflict` | `{ conflictId, keep: 'local'\|'remote' }` | `void` | W |

### 5.13 `ai` (propositions et administration MCP)

| Canal | Entrée | Sortie | Type | Notes |
|---|---|---|---|---|
| `ai:proposals:list` | `{ status?[], projectId? } & ListQuery` | `Page<ProposalDto>` | R | |
| `ai:proposals:get` | `{ id }` | `ProposalDto` | R | `staleTarget=true` si la cible a changé depuis la proposition. |
| `ai:proposals:accept` | `{ id, v, editedPayload? }` | `ProposalDto` | W | Revalide la charge utile, applique en **une transaction** ; `PRECONDITION`/`CONFLICT` si cible périmée ; `IN_TRASH` si la cible est en corbeille. Couvre `note.create`, `task.create`, **`task.update`**, `project.update`, `event.*`. |
| `ai:proposals:reject` | `{ id, v, reason? }` | `ProposalDto` | W | |
| `ai:proposals:cancel` | `{ id, v }` | `ProposalDto` | W | |
| `ai:proposals:retry` | `{ id, v }` | `ProposalDto` | W | Pour `error`. |
| `ai:mcp:get-status` | — | `{ enabled; endpointReady; clients: McpClientDto[]; lastCallAt }` | R | |
| `ai:mcp:set-enabled` | `{ enabled }` | `void` | W | Interrupteur général (coupe le pipe). |
| `ai:mcp:create-client` | `{ label, scopes: ('read'\|'propose')[], expiresInDays? }` | `{ client; token; setupCommand }` | W | **Le jeton n'est affiché qu'une fois**, jamais relisible. |
| `ai:mcp:revoke-client` | `{ id }` | `void` | W | |
| `ai:mcp:list-calls` | `{ clientId? } & ListQuery` | `Page<McpCallDto>` | R | |

### 5.14 `trash` (corbeille — D07)

| Canal | Entrée | Sortie | Type | Notes |
|---|---|---|---|---|
| `trash:list` | `{ rootType?, text?, from?, to? } & ListQuery` | `Page<TrashItemDto>` (récents d'abord) | R | Lots (racines) ; `text` filtre sur le libellé. |
| `trash:get` | `{ batchId }` | `{ item: TrashItemDto; contents: { type; id; label }[] }` (plafonné à 200) | R | Contenu d'un lot, pour décider avant restauration ou purge. |
| `trash:stats` | — | `{ batches; totalBytes }` | R | Badge et message « Vider ». |
| `trash:restore` | `{ batchId, strategy?: 'default'\|'to_inbox' }` | `{ restored: { type; id }[] }` | W | `IN_TRASH` si le parent est en corbeille et `strategy` ≠ `to_inbox` (notes, tâches, événements). Un lot de projet se restaure d'un bloc. |
| `trash:purge-preview` | `{ batchIds: Id[] } \| { all: true }` | `{ purgeToken, counts, totalBytes, includesProjects: boolean, expiresAt }` | R | Jeton à **usage unique**, valable **5 min**, lié à la liste exacte de lots et à leur état. |
| `trash:purge` | `{ purgeToken, confirmation: 'SUPPRIMER' }` | `{ purged: { type; id }[]; bytesFreed }` | **D** | Revalide jeton, liste et phrase ; `CONFIRMATION_REQUIRED` sinon ; refuse si un lot a changé depuis l'aperçu (`CONFLICT`). « Vider la corbeille » = `purge-preview {all:true}` puis `purge`. |

- La purge est **toujours** précédée de son aperçu ; aucun canal n'accepte `batchIds` + `confirmation` directement.
- Aucun de ces canaux n'est exposé au serveur MCP (D11).
- Tags : `tags:delete` reste de type **D** (pas de corbeille, H10), avec le même mécanisme aperçu → phrase.

---

## 6. Événements poussés (main → renderer)

| Canal | Payload | Usage |
|---|---|---|
| `evt:data-changed` | `{ entity: 'project'\|'note'\|'task'\|'event'\|'attachment'\|'tag'\|'category'\|'proposal'\|'settings'\|'trash'\|'sync' /* sync : phase 6 */; ids: Id[]; op: 'create'\|'update'\|'delete'\|'trash'\|'restore'\|'purge'\|'bulk' }` | Invalidation des requêtes TanStack Query. Émis **après** `COMMIT`. |
| `evt:proposal-created` | `{ id, origin, operation, projectId }` | Badge + notification discrète. |
| `evt:sync-progress` *(phase 6)* | `{ jobId, phase, done, total, state }` | Barre de progression, bannière hors-ligne. |
| `evt:backup-progress` | `{ jobId, phase, percent }` | Idem. |
| `evt:job-finished` | `{ jobId, kind, status, result? }` | Export terminé (chemin affichable), etc. |
| `evt:reminder-due` | `{ reminderId, targetType, targetId, title }` | Notification in-app (en complément de la notification Windows). |
| `evt:quick-capture-open` | `{ projectId? }` | Ouverture par raccourci/menu. |
| `evt:navigate` | `{ route }` (liste blanche de routes) | Menu natif, notification cliquée. |
| `evt:mcp-status` | `{ enabled; clientsConnected }` | Pastille d'état. |
| `evt:fatal-error` | `{ kind: 'db-open'\|'schema-newer'\|'db-corrupt'; message }` | Écran d'erreur bloquant (aucune donnée sensible). |

Le preload valide que le canal appartient à cette liste et ne relaie **que** le payload (`(_event, payload) => cb(payload)`).

---

## 7. Fichiers, glisser-déposer et protocole `attachment://`

1. **Le renderer ne transmet jamais un chemin que le processus principal utiliserait directement.**
2. **Sélection par boîte de dialogue** : `attachments:add-from-dialog` — la boîte est ouverte par le processus principal ; le chemin choisi ne quitte pas ce processus.
3. **Glisser-déposer** : le preload écoute `drop` et, **uniquement si `event.isTrusted === true`**, appelle `webUtils.getPathForFile(file)`, puis `ipcRenderer.invoke('attachments:register-drop', { paths })` qui renvoie un `dropToken` à usage unique (30 s). Le renderer appelle ensuite `attachments:add-from-dropped`. Le processus principal **revalide chaque chemin** (§SECURITY 6) : fichier régulier, non-lien symbolique/jonction vers une zone sensible, taille ≤ plafond, lisible ; il lit la source en lecture seule et **copie** dans le magasin.
4. **Affichage** : le protocole privilégié `attachment://file/<id>` est géré par `protocol.handle` dans le processus principal : résolution **par `id`** dans la base, chemin recalculé et vérifié par `PathGuard`, flux de lecture seule, en-têtes `Content-Type` imposés (liste blanche), `X-Content-Type-Options: nosniff`, `Content-Disposition` forcé pour les types non affichables. Aucune variable de chemin dans l'URL.
5. **Ouverture externe** : `attachments:open` n'appelle `shell.openPath` que pour les types listés comme sûrs ; les exécutables, scripts, archives et documents Office avec macros sont **révélés** dans l'Explorateur après un avertissement.

---

## 8. Sécurité de la couche IPC

| Contrôle | Mise en œuvre |
|---|---|
| Origine de l'appelant | Pour chaque `handle` : `event.senderFrame.url` doit commencer par `app://renderer/` **et** `event.sender === mainWindow.webContents` ; cadre principal uniquement. Sinon rejet + journal `warn`. |
| Aucun `<webview>`, aucune `BrowserWindow` supplémentaire exposant le preload | Les fenêtres enfant sont refusées (`setWindowOpenHandler → deny`). |
| Validation d'entrée | `.strict()` (champs inconnus refusés), longueurs maximales, `Id` en UUID v7, énumérations fermées, plages de dates bornées. |
| Taille | Entrée sérialisée ≤ 2 Mo (hors fichiers) ; `limit` ≤ 200 ; plage d'agenda ≤ 400 jours ; `q` ≤ 256 caractères. |
| Débit | Seau à jetons par canal ; dépassement ⇒ `RATE_LIMITED` (protège contre une boucle de rendu défaillante). |
| Principe de moindre exposition | Aucun canal ne renvoie un chemin absolu, un jeton, un hash de jeton MCP, une requête SQL. |
| Actions irréversibles | `CONFIRMATION_REQUIRED` côté serveur si le jeton d'aperçu ou la phrase de confirmation sont absents, périmés ou incorrects ; la confirmation de l'interface n'est jamais la seule barrière. |
| Éléments en corbeille | Les canaux de lecture/écriture ordinaires les traitent comme **inexistants** (`NOT_FOUND`) ; seuls les canaux `trash:*` y accèdent. |
| Cohérence transactionnelle | `evt:data-changed` émis **après** `COMMIT` ; jamais avant. |
| Journalisation | Chaque écriture ⇒ `activity_log` ; chaque rejet de garde ⇒ journal technique (`requestId`). |
| Pas d'évaluation dynamique | Aucun `eval`, `new Function`, aucun chargement de module dont le nom viendrait d'un message. |

---

## 9. Tests des contrats

| Test | Objet |
|---|---|
| **Complétude du contrat** | Chaque clé du contrat a un handler, un schéma d'entrée, un schéma de sortie, un type d'accès. |
| **Surface du preload** | Le test Playwright énumère `Object.keys(window.monEspace)` et compare à la liste attendue ; vérifie l'absence de `require`, `process`, `Buffer`, `ipcRenderer`. |
| **Canaux non déclarés** | Un `ipcRenderer.invoke('x:y')` forgé via la console du renderer est refusé. |
| **Fuzzing de schéma** | Entrées aléatoires, champs en trop, valeurs limites, Unicode piégé, chaînes de 10 Mo → toujours `VALIDATION`, jamais `INTERNAL`. |
| **Expéditeur** | Appel depuis un cadre/URL non autorisé → rejet. |
| **Concurrence** | Deux mises à jour avec la même `v` → la seconde reçoit `CONFLICT`. |
| **Confirmations** | Chaque canal **D** sans jeton/phrase valides → `CONFIRMATION_REQUIRED` ; jeton rejoué, expiré ou lié à d'autres lots → refus. |
| **Corbeille** | Chaque `*:trash` est réversible (restauration identique) ; un élément en corbeille est introuvable par les canaux ordinaires ; `trash:restore` d'un enfant sous parent en corbeille → `IN_TRASH` ; aucun canal de suppression définitive directe n'existe. |
| **Événements** | Aucun `evt:*` émis avant `COMMIT` ; aucun payload ne contient de contenu de note. |

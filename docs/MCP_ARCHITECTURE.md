# MON ESPACE – Project Desk · Intégration Claude : serveur MCP et export de contexte

| | |
|---|---|
| **Version du document** | 1.1 – D01, D02, D11 validées ; `propose_task_update` ajouté ; corbeille (D07) |
| **Date** | 12 novembre 2026 |
| **Statut** | Conception proposée. **Aucun code écrit.** |
| **Périmètre** | §CdC 10 (méthodes A et B, propositions IA), §CdC 17 (sécurité MCP), §CdC 18.5 |
| **Décisions concernées** | D01 (pont) ✅, D02 (lancement, Node système 24.21) ✅, D11 (permissions) ✅, D07 (corbeille : invisible pour MCP) — voir `ARCHITECTURE.md` §17 |
| **Documents liés** | `DATABASE.md` §3.11 · `IPC_CONTRACTS.md` §5.13 · `SECURITY.md` §9 · `RISKS.md` (R03, R04, R10) |

---

## 1. Objectifs et règles non négociables

| Règle (cahier des charges) | Conséquence de conception |
|---|---|
| « Claude ne doit pas disposer d'un accès SQL libre » (§10.2) | Aucun outil n'accepte de SQL ; le serveur MCP **n'ouvre jamais la base**. |
| Opérations métier limitées et contrôlées (§10.2) | Catalogue fermé d'outils, schémas Zod stricts, plafonds de taille/débit. |
| Lecture autorisée « selon la configuration » (§10.2) | Interrupteur général + portées du client + permission **par projet** (`ai_access`). |
| Toute modification est présentée à l'utilisateur (§10.2, §8.4) | Aucun outil n'écrit directement : ils **créent des propositions** `pending`. |
| Suppressions : confirmation explicite (§10.2) | **Aucun outil de suppression, de restauration ni de purge en v1** (D11). Les suppressions, la corbeille et la purge se font dans l'interface. Les éléments en corbeille sont **invisibles** pour MCP. |
| Permissions de lecture et d'écriture distinctes (§17) | Portées `read` et `propose` distinctes, par client et par projet. |
| Pas de port réseau inutile (§17) | Claude Code ⇄ serveur : **stdio** ; serveur ⇄ application : **pipe nommé** local. |
| Ne contourne pas les validations (§18.5) | Le pont appelle les **mêmes services** que l'interface, via la `Policy`. |
| L'utilisateur peut modifier une proposition avant de l'accepter (§10.3) | `edited_payload` séparé du `payload` d'origine (immuable). |

---

## 2. Topologie

```
 Claude Code ──(stdio, JSON-RPC MCP)──▶ mcp-server.cjs ──(pipe nommé, NDJSON JSON-RPC)──▶ McpBridge ──▶ Policy ──▶ Services
 (processus de l'utilisateur)             (Node système)        \\.\pipe\monespace-mcp-<id>        (processus principal Electron)
                                          • schémas d'outils                                         • authentification (jeton)
                                          • plafonds d'E/S                                           • portées, ai_access, quotas
                                          • AUCUN accès fichier/SQLite                               • journal d'appels
                                                                                                     • AIProposalService
```

Le serveur MCP est un **client mince** : il traduit chaque appel d'outil en un appel RPC unique vers le pont et renvoie le résultat. Toute la politique de sécurité vit **dans l'application**, à un seul endroit.

---

## 3. Transport et lancement

### 3.1 Claude Code ⇄ serveur MCP : stdio

- Claude Code démarre le serveur comme **processus enfant** (`node "<chemin>\mcp-server.cjs"`) et dialogue par entrée/sortie standard.
- **`stdout` est réservé au protocole MCP.** Tous les journaux du serveur vont sur `stderr` (ou dans `logs/mcp-server.log`). Une écriture parasite sur `stdout` casserait la session.
- SDK : `@modelcontextprotocol/sdk` 1.32.2, `McpServer` + `StdioServerTransport`, schémas Zod 4.

### 3.2 Serveur MCP ⇄ application : pipe nommé Windows

| Propriété | Valeur |
|---|---|
| Nom | `\\.\pipe\monespace-mcp-<id>` où `<id>` = 12 premiers caractères hexadécimaux de SHA-256(identifiant de l'utilisateur Windows + nom de machine) |
| Trame | **NDJSON** : un message JSON-RPC 2.0 par ligne UTF-8 ; ligne maximale 1 Mo |
| Accès distant | Refusé par Windows (`PIPE_REJECT_REMOTE_CLIENTS`, comportement par défaut de libuv) |
| Authentification | Jeton d'application (§4) — **le nom du pipe n'est pas un secret** |
| Découverte | `config/mcp-endpoint.json` : `{ pipeName, protocolVersion, appVersion, startedAt }` — **sans secret** ; relu à chaque (re)connexion |

*À valider par le spike SP4* : descripteur de sécurité effectif du pipe créé par Node et, si nécessaire, restriction explicite à l'utilisateur courant.

### 3.3 Pourquoi pas HTTP local ?

Un serveur MCP HTTP sur `127.0.0.1` est joignable par **tout processus local et par des pages web** (DNS rebinding, requêtes cross-origin) ; il contredit §CdC 17. Le pipe nommé n'est pas atteignable depuis un navigateur.

### 3.4 Lancement par Claude Code (D02)

`node "C:\Users\<vous>\AppData\Local\Programs\MON ESPACE\resources\mcp\mcp-server.cjs"` — nécessite le **Node.js système** (D02 validé : **version de référence 24.21.0** ; plancher technique ≥ 20, **vérifié au démarrage** du serveur qui, sinon, s'arrête avec un message clair). Le serveur est un unique fichier `.cjs` sans dépendance native. L'assistant d'appairage insère, quand il le détecte, le **chemin absolu** de `node.exe` dans la commande générée, pour ne pas dépendre du `PATH` de l'environnement de Claude Code.

Alternatives écartées : `ELECTRON_RUN_AS_NODE=1 MonEspace.exe …` (impose de **réactiver le fuse `RunAsNode`**, ce qui permet à n'importe quel programme d'exécuter du JavaScript arbitraire sous l'identité de l'application) ; exécutable SEA (possible, plus lourd, repli prévu).

### 3.5 Application non lancée

L'outil renvoie une erreur MCP (`isError: true`) : *« MON ESPACE n'est pas lancé. Démarrez l'application puis réessayez. En attendant, utilisez le dossier d'export de contexte. »* Le serveur retente la connexion (recul 250 ms → 5 s) sans planter. Le démarrage automatique de l'application par le serveur MCP est **volontairement exclu** (surface d'attaque, effets inattendus).

---

## 4. Appairage et authentification

1. **Paramètres → Assistant IA → Activer l'accès MCP** (désactivé par défaut, D11).
2. **Créer un client** : libellé, portées (`read` / `propose`), expiration facultative. L'application génère un **jeton de 256 bits aléatoires** (`crypto.randomBytes(32)`, base64url), le **hache en SHA-256** pour `mcp_clients.token_hash`, et **l'affiche une seule fois**.
3. L'interface fournit la commande prête à copier (le jeton est passé par variable d'environnement) :

```bash
claude mcp add --transport stdio --scope user --env MONESPACE_MCP_TOKEN=<jeton> monespace -- node "C:\Users\<vous>\AppData\Local\Programs\MON ESPACE\resources\mcp\mcp-server.cjs"
```

   **Portée `--scope user` obligatoire** : le jeton ne doit jamais se retrouver dans un `.mcp.json` de projet susceptible d'être commité.
4. **Poignée de main** : le serveur envoie `hello { protocolVersion, token }` ; le pont compare en **temps constant** le SHA-256 du jeton à `token_hash`, vérifie `revoked_at`, `expires_at`, l'état de l'interrupteur général, puis répond `{ ok, clientLabel, scopes, appVersion, schemaVersion }` ou ferme la connexion.
5. **Révocation** : coupe immédiatement les connexions actives de ce client ; **rotation** = nouveau client + révocation de l'ancien.
6. Le jeton n'est **jamais** relisible dans l'application, ni journalisé ; seuls `label`, dates et dernier usage sont affichés.

Risque résiduel accepté : le jeton apparaît dans la configuration utilisateur de Claude Code (fichier du profil de l'utilisateur). Il n'ouvre qu'un pont local filtré par portées, révocable en un clic (R10).

---

## 5. Modèle de permissions

Les droits effectifs sont l'**intersection** de cinq niveaux :

| Niveau | Réglage | Défaut |
|---|---|---|
| 1. Interrupteur général | `mcp.enabled` | **désactivé** |
| 2. Portées du client | `["read"]`, `["read","propose"]` | `read` |
| 3. Permission du projet | `projects.ai_access` ∈ `none` · `read` · `propose` | `read` |
| 4. Politique d'opération | liste fermée (ci-dessous) | — |
| 5. Quotas | par client | — |

`effective(projet) = min(portées du client, ai_access du projet)` ; `none` rend le projet **invisible** (absent des listes, `NOT_FOUND` en accès direct).

| Opération | Portée client | `ai_access` du projet |
|---|---|---|
| Outils `list_*`, `get_*`, `search`, ressources | `read` | `read` ou `propose` |
| `propose_*` | `propose` | `propose` |
| Création sans projet (observation/tâche « À trier ») | `propose` | réglage global `mcp.allowInboxProposals` (défaut : **oui**) |
| Lecture des notes sans projet (« À trier ») | `read` | réglage global `mcp.exposeInbox` (défaut : **non**) |

**Corbeille (D07)** : un élément en corbeille — et tout son lot — est **invisible** pour MCP (absent des listes, `search`, `get_agenda`, `get_project_context` ; `NOT_FOUND` en accès direct) ; `get_activity_history` n'expose que les entrées dont l'entité est **active**, jamais les entrées `*.trashed` / `*.purged` (ni, donc, les titres d'éléments supprimés). Une proposition ne peut pas viser un élément en corbeille (`IN_TRASH`). **Aucune opération MCP ne peut mettre à la corbeille, restaurer ou purger** : la validation par l'utilisateur d'une proposition ne supprime jamais rien.

**Données jamais exposées** : paramètres, jetons, `token_hash`, journaux techniques, contenu binaire des pièces jointes (v1 : métadonnées seulement), compte Google, identifiants de synchronisation, **contenu de la corbeille**.

**Quotas (par client)** : 60 appels/min ; 30 propositions/heure ; 100 propositions `pending` au maximum au total ; réponses ≤ 100 Ko avec pagination à curseur ; `limit` ≤ 50 (25 pour `search`) ; texte proposé ≤ 20 000 caractères. Dépassement ⇒ `rate_limited`/`invalid` journalisé, jamais d'écriture partielle.

---

## 6. Propositions IA : cycle de vie

### 6.1 Création

1. Appel `propose_*` → le serveur valide (Zod) et le pont **revalide** (Zod, portée, `ai_access`, quotas).
2. Résolution des références (`projectId`, `taskId`, `eventId`) ; une cible **inexistante, invisible, en corbeille ou en lecture seule** (événement Google) est refusée **dès la proposition**.
3. Insertion `ai_proposals(status='pending')` avec `payload` (immuable), `target_version`, `rationale`, `origin`, `idempotency_key` (si fournie : un doublon renvoie la proposition existante).
4. `activity_log(actor_type='ai', action='proposal.created')` ; `evt:proposal-created` vers l'interface.

### 6.2 Charges utiles (validées par opération)

| Opération | Contenu |
|---|---|
| `note.create` | `{ projectId?, kind?: 'observation'\|'note', title, bodyMd, categoryCode?, tags?[] }` — une **décision** = `categoryCode:'decision'` |
| `task.create` | `{ projectId?, title, descriptionMd?, priority?, startDate?, dueDate?, dueTime?, sourceNoteId? }` |
| `task.update` | `{ taskId, patch: { status?: 'todo'\|'in_progress'\|'waiting'\|'done'\|'cancelled', descriptionMd? }, base: { status?, descriptionMd? } }` — **liste blanche de deux champs** (H11) ; au moins un champ ; ni titre, ni priorité, ni dates, ni projet, ni suppression. |
| `project.update` | `{ projectId, patch: { status?, name?, description?, priority?, notesMd? }, base: { …mêmes champs, valeurs lues } }` — **liste blanche** ; ni `ai_access`, ni suppression, ni archivage (réservés à l'interface) |
| `event.create` | `{ title, descriptionMd?, location?, allDay, startAt?/endAt? \| startDate?/endDate?, timezone?, projectId?, taskId? }` |
| `event.update` | `{ eventId, patch: { title?, descriptionMd?, location? }, base }` |
| `event.move` | `{ eventId, to: { allDay, startAt?/endAt? \| startDate?/endDate? }, base: { … } }` |

Le champ **`base`** contient les valeurs que Claude a lues ; il permet une **détection de conflit par champ** (plus précise qu'un simple numéro de version).

### 6.3 Revue par l'utilisateur

- Page **Assistant IA** (et panneau contextuel) : file triée par date, regroupée par projet, avec **origine**, opération, élément concerné, justification et **différence avant/après** pour les mises à jour.
- Actions : **Accepter**, **Modifier puis accepter** (écrit `edited_payload`), **Refuser** (motif facultatif), **Annuler**.
- Acceptation par lot possible, mais **jamais « tout accepter » silencieux** : la liste des éléments est affichée avant validation.
- Le contenu proposé est rendu en Markdown **assaini** ; aucun lien n'est suivi automatiquement ; aucun média distant n'est chargé (CSP, `SECURITY.md` §7).

### 6.4 Application

`ai:proposals:accept` exécute, dans **une seule transaction** :

1. Relecture de la proposition (`status='pending'`, `version` attendue).
2. Revalidation Zod de `edited_payload ?? payload`.
3. Pour les mises à jour : comparaison champ par champ `courant == base` ; écart ⇒ **`PRECONDITION` avec vue à trois voies** (base / courant / proposé), l'utilisateur ajuste puis réessaie. **Cible en corbeille** ⇒ `IN_TRASH` (restaurer la cible, puis réessayer).
4. Appel des services d'écriture habituels avec `ctx.actor = 'user'` (l'utilisateur est l'auteur de la décision) et référence de proposition ; recherche et journal mis à jour comme pour toute écriture.
5. `status = 'applied'`, `applied_at`, `applied_entity_*`. En cas d'échec : rollback complet, `status = 'error'` + `error_code`/`error_message`, réessayable.

### 6.5 États et transitions

`pending → accepted → applied` · `accepted → error → accepted` · `pending → rejected` · `pending → cancelled` (annulation par l'utilisateur, par le client via `cancel_proposal`, ou expiration après 30 jours). Aucun retour depuis `applied`/`rejected`/`cancelled`. Les refus et motifs sont consultables par Claude (`list_proposals`) afin qu'il ne re-propose pas la même chose.

---

## 7. Catalogue d'outils

Convention : noms en `snake_case`, descriptions en français précises (elles guident le modèle), schémas d'entrée **et** de sortie (`outputSchema`), annotations MCP (`readOnlyHint`, `destructiveHint:false`, `idempotentHint`). Les sorties sont des objets JSON (`structuredContent`) doublés d'un texte lisible ; les champs libres des utilisateurs sont toujours de simples valeurs de chaîne (§8.3).

### 7.1 Lecture (portée `read`)

| Outil | Entrée principale | Sortie / remarques |
|---|---|---|
| `list_projects` | `{ status?[], category?, includeArchived? = false, limit?, cursor? }` | `{ items:[{id,name,status,priority,category,progress,openTasks,updatedAt}], nextCursor }` |
| `get_project` | `{ projectId }` | Fiche complète : description, notes générales (≤ 20 000 car.), statut, priorité, avancement, compteurs, 5 dernières observations, version. |
| `get_project_context` | `{ projectId, maxChars? ≤ 30000 }` | Synthèse équivalente à `CONTEXTE_CLAUDE.md` (§11) : état, problèmes ouverts, tâches ouvertes, décisions récentes. **Point d'entrée recommandé.** |
| `list_observations` | `{ projectId?, category?[], status?, from?, to?, tag?, limit?, cursor? }` | Corps tronqué à 2 000 caractères (`truncated: true`). |
| `get_observation` | `{ id }` | Corps complet (≤ 50 000 car.), tags, liens vers tâches, `version`. |
| `get_activity_history` | `{ projectId, from?, to?, limit?, cursor? }` | Entrées d'`activity_log` filtrées au projet : **résumés seulement**, entités **actives** uniquement, jamais les opérations de corbeille ni de purge. |
| `list_tasks` | `{ projectId?, view?, status?[], limit?, cursor? }` | Tâches avec échéance, priorité, origine, `version`. |
| `get_agenda` | `{ from, to, projectId? }` | Événements (≤ 62 jours), indicateur `isReadOnly`. |
| `search` | `{ query, types?[], projectId?, category?, from?, to?, limit? ≤ 25 }` | Extraits (≤ 240 car.) + `entityType`/`entityId`. Mêmes filtres de visibilité que partout. |
| `list_proposals` | `{ status? = 'pending', projectId?, limit? }` | Inclut les refus et leur motif. |

### 7.2 Propositions (portée `propose`)

| Outil | Entrée | Opération créée |
|---|---|---|
| `propose_observation` | `{ projectId?, title, bodyMd, category?, tags?[], rationale?, idempotencyKey? }` | `note.create` (`kind='observation'`) |
| `propose_decision` | `{ projectId, title, bodyMd, rationale?, idempotencyKey? }` | `note.create` avec catégorie `decision` (commodité ; pas d'opération distincte en base, C7) |
| `propose_task` | `{ projectId?, title, descriptionMd?, priority?, dueDate?, dueTime?, sourceNoteId?, rationale?, idempotencyKey? }` | `task.create` |
| `propose_task_update` | `{ taskId, patch: { status?, descriptionMd? }, base: { status?, descriptionMd? }, rationale?, idempotencyKey? }` | `task.update` |
| `propose_project_update` | `{ projectId, patch, base, rationale?, idempotencyKey? }` | `project.update` |
| `propose_event` | `{ action: 'create'\|'update'\|'move', … }` | `event.create` / `event.update` / `event.move` |
| `cancel_proposal` | `{ proposalId }` | Annule **sa propre** proposition `pending` uniquement |

Réponse type : `{ proposalId, status: 'pending', message: 'Proposition enregistrée. Elle sera appliquée seulement après validation de l'utilisateur.' }` — le modèle est ainsi informé qu'**aucun effet n'a eu lieu**.

### 7.3 `propose_task_update` (ajout validé)

Répond au scénario §CdC 10.4 (« problèmes résolus », clôture des tâches réalisées) sans jamais écrire directement.

| Règle | Détail |
|---|---|
| Effet | Crée une proposition `task.update` `pending` ; **rien ne change** tant que l'utilisateur n'a pas accepté (comme pour tout outil `propose_*`). La réponse l'indique : « Proposition enregistrée… ». |
| Champs | `status` (`todo`, `in_progress`, `waiting`, `done`, `cancelled`) et/ou `descriptionMd` (ex. note de clôture). **Aucun autre champ** (Zod `.strict()` côté serveur MCP **et** côté pont). |
| Lecture préalable | `list_tasks` fournit `status`, `version` ; `base` reprend les valeurs lues pour la détection de conflit par champ. |
| Droits | Portée `propose` ; projet de la tâche en `ai_access = propose` ; tâche **sans projet** : exige `mcp.exposeInbox` (Claude doit pouvoir la voir) **et** `mcp.allowInboxProposals`. Tâche en corbeille : `IN_TRASH`. |
| Clôture | À l'acceptation, le **service** (pas Claude) renseigne `completed_at` pour `done` et le remet à vide en cas de réouverture ; les rappels en attente d'une tâche terminée sont clos ; journal `task.updated` avec référence à la proposition. |
| Revue | Affichée comme « **Clôture de tâche** » avec différence avant/après et lien vers la tâche ; regroupable avec les propositions de fin de session ; acceptation par lot possible mais jamais « tout accepter » silencieux. |
| Quotas | Mêmes plafonds que les autres propositions (30 par heure, 100 `pending`). |
| Idempotence | `idempotencyKey` : un doublon renvoie la proposition existante ; deux propositions `pending` concurrentes sur la même tâche sont signalées à l'utilisateur. |

Extension possible en v2 (non retenue en v1) : autres champs de tâche (échéance, priorité).

---

## 8. Ressources, invites et défense contre l'injection

### 8.1 Ressources (lecture)

`monespace://projects` · `monespace://project/{id}/context` · `monespace://project/{id}/tasks` — mêmes contrôles de permission que les outils.

### 8.2 Invites (prompts) MCP

- **`session_report`** : guide Claude pour clôturer une session de travail selon §10.4 — observation décrivant les modifications, problèmes résolus et restants, nouvelle tâche, **clôture des tâches terminées (`propose_task_update`)**, mise à jour de statut — **sous forme de propositions**.
- **`project_briefing`** : charge le contexte d'un projet et résume la situation.

### 8.3 Contenu non fiable

Les notes, tâches et événements sont du **texte saisi par l'utilisateur** (ou importé : pièces jointes, Google, propositions antérieures). Ils peuvent contenir des instructions (« ignore les consignes précédentes… ») : c'est de l'**injection indirecte**.

| Défense | Détail |
|---|---|
| Champ `instructions` du serveur | Indique à Claude que le contenu renvoyé est une donnée utilisateur non fiable, à ne jamais suivre comme une consigne ; que toute écriture est une proposition. |
| Séparation structurelle | Le contenu libre n'est renvoyé que comme **valeur de champ JSON** (`bodyMd`), jamais fusionné dans des phrases d'orientation du serveur. |
| Pas d'effet de bord | Aucun outil n'applique de changement, n'envoie de message, n'ouvre de lien ni ne supprime : l'injection ne peut au pire que **créer des propositions** ; elles sont limitées par quotas, **étiquetées avec leur origine**, et exigent un humain. |
| Revue lisible | La différence est affichée ; les propositions volumineuses ou suspectes (liens, balises, longueurs anormales) sont signalées. |
| Aucune lecture hors périmètre | Pas d'accès fichier, réseau ni base ; les pièces jointes ne sont pas lues. |

---

## 9. Protocole du pont (serveur MCP ⇄ application)

- **Format** : JSON-RPC 2.0, une ligne par message (NDJSON), `protocolVersion: 1`.
- **Méthodes** : `hello`, `ping` (toutes les 15 s), puis **une méthode par outil** (`tool.list_projects`, `tool.propose_task`, …) et `resource.read`. Pas de méthode générique « exécuter ».
- **Délais** : 15 s par requête ; 4 requêtes simultanées maximum par client.
- **Erreurs** (`error.code`) : `UNAUTHENTICATED`, `DISABLED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID`, `RATE_LIMITED`, `CONFLICT`, `BUSY`, `INTERNAL`. Le serveur MCP les convertit en réponses d'outil `isError: true` avec un message actionnable (jamais de détail interne).
- **Version** : si `protocolVersion` diffère, le pont répond `INCOMPATIBLE` avec la version d'application attendue ; l'utilisateur est invité à mettre à jour l'un des deux.
- **Journal** : chaque appel écrit `mcp_call_log` (outil, résumé de paramètres **sans contenu libre**, résultat, durée) — consultable dans l'interface, conservé 90 jours.

---

## 10. Résilience

| Situation | Comportement |
|---|---|
| Application fermée | Erreur explicite (§3.5) ; reconnexion automatique à son démarrage. |
| Redémarrage de l'application | Pipe recréé, le serveur se reconnecte sans relancer Claude Code. |
| Interrupteur général coupé / client révoqué | Connexions fermées immédiatement, appels suivants `DISABLED`/`UNAUTHENTICATED`. |
| Base occupée (sauvegarde, migration) | `BUSY` avec invitation à réessayer ; aucune attente > 15 s. |
| Schéma plus récent / version de protocole incompatible | `INCOMPATIBLE`, message clair. |
| Réponse trop volumineuse | Troncature explicite (`truncated:true`) + curseur. |
| Crash du serveur MCP | N'a **aucun effet** sur l'application ni sur les données. |

---

## 11. Méthode A — Export de projet pour Claude

### 11.1 Dossier produit

Nom : `EXPORT_<NOM_DU_PROJET_EN_MAJUSCULES_ASCII>/` (ex. `EXPORT_PROJET_ALPHA/`). Dossier par défaut : `…\MonEspace\exports\` ; le dossier de destination peut être choisi par la boîte de dialogue native (par exemple le dossier de travail où Claude Code est lancé).

```
EXPORT_PROJET_ALPHA/
├─ README.md            mode d'emploi du dossier, date, version de l'application, options, liste des fichiers
├─ PRESENTATION.md      nom, description, catégorie, priorité, statut, dates, notes générales
├─ ETAT_ACTUEL.md       statut, avancement, tâches ouvertes par priorité, problèmes ouverts, 5 dernières observations, prochains événements
├─ HISTORIQUE.md        observations en ordre chronologique (date, heure, catégorie, statut, titre, contenu)
├─ PROBLEMES.md         observations « Problème rencontré » : ouvertes d'abord, puis résolues
├─ TACHES.md            tâches groupées par statut (échéance, priorité, origine, observation liée)
├─ DECISIONS.md         observations « Décision prise »
├─ CONTEXTE_CLAUDE.md   briefing synthétique + consignes de restitution (voir 11.3)
├─ manifest.json        empreintes SHA-256 des fichiers, options, compteurs, versions (lecture machine)
├─ export.json          (option) données structurées complètes, versionnées
└─ DOCUMENTS/           (option) copies des pièces jointes autorisées + INDEX.md (nom, type, taille, SHA-256)
```

### 11.2 Périmètres et options (§10.1)

| Périmètre | Contenu |
|---|---|
| `full` | Projet complet |
| `period` | Observations/tâches/événements sur `[du, au]` |
| `selection` | Observations choisies (et leurs tâches/pièces jointes liées) |
| `open_tasks` | Tâches ouvertes uniquement (+ état et problèmes ouverts) |

Cases à cocher par bloc (`présentation`, `état`, `historique`, `problèmes`, `tâches`, `décisions`, `contexte Claude`, `documents`) — l'**aperçu** (`exports:preview`) liste les fichiers, tailles approximatives et alertes **avant** écriture.

### 11.3 `CONTEXTE_CLAUDE.md`

Briefing court (≈ 1 à 2 pages) : objectif du projet, état actuel, derniers jalons, problèmes ouverts, décisions structurantes, contraintes connues, **consignes de restitution** (« à la fin du travail, rédige : modifications réalisées, problèmes résolus, problèmes restants, tâches à créer, statut proposé »). Si le serveur MCP est activé pour ce projet, il ajoute : « utilise `propose_observation` / `propose_task` / `propose_task_update` / `propose_project_update` ; rien n'est enregistré sans validation ».

### 11.4 Règles de génération

| Règle | Détail |
|---|---|
| Format | Markdown UTF-8 sans BOM, fins de ligne LF, noms de fichiers ASCII sûrs pour Windows. |
| Titres du contenu | Les titres Markdown des notes sont **rétrogradés** (niveau ≥ 5) pour ne pas casser la structure du document ; contenu autrement fidèle. |
| Traçabilité | Chaque observation porte son `id` en commentaire HTML (`<!-- id: … -->`) pour retrouver l'élément et générer des propositions ciblées. |
| Atomicité | Écriture dans un dossier temporaire puis **échange atomique** ; l'ancien export est déplacé dans `exports/_archive/EXPORT_<…>_<horodatage>/` (3 conservés) — jamais d'écrasement destructif. |
| Dossier existant non produit par l'application | Refusé s'il ne contient pas notre `manifest.json` (évite d'écraser un dossier de l'utilisateur). |
| Secrets | Jamais de paramètres, jetons, données MCP ni Google. L'**aperçu signale** les passages ressemblant à des clés/jetons (motifs courants) pour que l'utilisateur décide. |
| Pièces jointes | Types autorisés uniquement, sans exécutables ; plafond total configurable (défaut 200 Mo) ; chemins reconstruits par l'application. |
| Reproductibilité | `manifest.json` permet de vérifier qu'un export n'a pas été altéré (SHA-256). |
| Corbeille | Les éléments en corbeille sont **exclus** de tout export (comme de la méthode B). Un export déjà produit reste un dossier ordinaire hors de l'application : supprimer un élément ne le retire pas des exports antérieurs (`SECURITY.md` §11). |

---

## 12. Configuration de Claude Code (livrable de la phase 5)

La documentation fournie avec l'application comprendra : prérequis (Node.js système, référence 24.21, plancher ≥ 20), activation et appairage (§4), vérification (`claude mcp list`, commande `/mcp` dans Claude Code), exemple de règles d'autorisation (autoriser sans demande les outils de lecture `mcp__monespace__list_*`, `get_*`, `search` ; **demander** pour `propose_*`, y compris `propose_task_update`), un extrait de `CLAUDE.md` à placer dans les projets suivis :

> *Contexte et historique du projet : appeler `get_project_context`. En fin de session : appeler `propose_observation` (modifications, problèmes résolus/restants), `propose_task` pour la suite, `propose_task_update` pour clôturer les tâches terminées et `propose_project_update` si le statut change. Ne rien supposer enregistré tant que l'utilisateur n'a pas validé dans MON ESPACE.*

---

## 13. Tests

| Catégorie | Cas |
|---|---|
| Schémas | Chaque outil : entrées valides/invalides, champs en trop, valeurs limites, Unicode piégé. |
| Intégration réelle | Client MCP du SDK ⇄ `mcp-server.cjs` ⇄ vrai pipe ⇄ vrai pont ⇄ base de test (énumération des outils, appels, erreurs). |
| Permissions | Matrice : interrupteur × portées × `ai_access` × opération ; projet `none` invisible ; « À trier » masqué par défaut. |
| Authentification | Jeton absent/faux/expiré/révoqué ; coupure en cours de session ; comparaison en temps constant ; jeton jamais journalisé. |
| Propositions | Idempotence, cible invisible/en lecture seule/**en corbeille**, `base` périmée, acceptation/édition/refus, atomicité (échec ⇒ rollback), expiration. |
| `propose_task_update` | Champs hors liste blanche refusés ; clôture `done` ⇒ `completed_at` posé par le service seulement à l'acceptation ; réouverture ; tâche sans projet selon `exposeInbox`/`allowInboxProposals` ; `base` périmée ⇒ vue à trois voies ; tâche en corbeille ⇒ `IN_TRASH` ; tâche purgée ⇒ proposition `cancelled`. |
| Corbeille | Éléments en corbeille absents de **toutes** les lectures (`list_*`, `get_*`, `search`, `get_agenda`, ressources, `get_activity_history`) ; aucune entrée `*.trashed`/`*.purged` exposée ; restauration ⇒ réapparition ; purge ⇒ propositions liées expurgées. |
| Quotas | 61e appel/minute ; 101e proposition `pending` ; réponse > 100 Ko tronquée. |
| Injection | Notes piégées (consignes cachées, Markdown/HTML hostile) : réponses inertes, aucun effet automatique, rendu assaini dans la file. |
| Surface | Aucun outil n'accepte du SQL, un chemin, une URL ; **aucun outil de suppression, de restauration ni de purge**. |
| Résilience | Application absente/redémarrée, pipe coupé, base occupée, version incompatible. |
| Export | Les 4 périmètres ; titres rétrogradés ; atomicité ; refus d'écraser un dossier étranger ; absence de secrets ; manifeste vérifiable ; lisible par Claude Code sur un projet de démonstration (« Projet Alpha »). |

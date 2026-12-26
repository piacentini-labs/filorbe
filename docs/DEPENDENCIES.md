# FILORBE – Personal Workspace · Dépendances et justifications

| | |
|---|---|
| **Version du document** | 1.1 – D02 validée (Node système 24.21) ; dépendances Google différées à la phase 6 (D10) ; signature sans nouvelle dépendance (D15) |
| **Version du document** | 1.0 |
| **Date de vérification des versions** | 12 novembre 2026 (registre npm, releases.electronjs.org, essais locaux sous Node 24.21.0) |
| **Statut** | Proposition, après arbitrage partiel (D02 validée ; D10 : Google différé). **Aucune dépendance n'a été installée.** |
| **Documents liés** | `ARCHITECTURE.md` (décisions Dnn) · `SECURITY.md` §13 (chaîne d'approvisionnement) · `RISKS.md` |

> §CdC 2 : « les versions exactes devront être vérifiées au moment de l'initialisation ». Les numéros ci-dessous sont **la base de départ**. Ils seront re-vérifiés (`npm view`) à l'initialisation de la phase 1, puis **épinglés exactement** (`save-exact=true`) dans `package.json` et `package-lock.json`.

---

## 1. Environnement imposé et constats de compatibilité

| Élément | Valeur vérifiée | Conséquence |
|---|---|---|
| Node.js (développement) | **24.21.0**, npm 11.19.0 | Conforme à §CdC 2. Sert aux outils de build, aux tests et **au lancement du serveur MCP (D02 validée : Node système, référence 24.21.0 ; plancher ≥ 20 vérifié au démarrage du serveur)**. |
| Node embarqué par Electron 45.3.1 / 44.11.2 / 43.8.9 | **24.22.2 / 24.22.2 / 24.22.1** | « Node 24 » est garanti au runtime pour ces trois lignes. Chromium 156 (Electron 45). |
| `better-sqlite3` 13.1.1 | Paquet de 68 fichiers **sans script d'installation ni `gypfile`** ; un binaire précompilé par plateforme (`prebuilds/win32-x64.node`, `win32-arm64.node`) ; dépendance `node-addon-api` ; `engines.node >= 22` | Probablement un module **Node-API** (ABI stable entre Node et Electron) : **pas de `electron-rebuild`**, pas d'outils MSVC. **À confirmer par le spike SP1** (charger le module sous Node 24 *et* sous Electron 45, FTS5, `backup()`). |
| `node:sqlite` (Node 24.21.0) | SQLite 3.53.4 ; FTS5 avec `unicode61 remove_diacritics 2` : OK ; fonction `backup` : présente | Solution de repli crédible (D03). |
| `typescript-eslint` 8.72.2 | Peer `typescript >=4.8.4 <6.1.0` ; `eslint ^8.57 \|\| ^9 \|\| ^10` | **TypeScript 7.0.2 est exclu** ; épingler **6.0.3** (D04). |
| `@fullcalendar/*` | `core` et `react` : `latest` = **7.1.5** ; `daygrid`, `timegrid`, `interaction`, `list` : `latest` = **6.1.22** ; 7.x en RC uniquement ; la 7 exige `temporal-polyfill` | Mélanger 7 et 6 casserait l'installation. **Épingler tout en 6.1.22** (D05). |
| `electron-vite` 6.0.0 | Peers `vite ^6 \|\| ^7 \|\| ^8`, Node `^20.19 \|\| >=22.12` | Compatible Vite 8.3.8. |
| `vitest` 5.1.0 | Node `^22.12 \|\| ^24 \|\| >=26` ; `@types/node ^22 \|\| >=24` | Compatible. |
| `@modelcontextprotocol/sdk` 1.32.2 | Peer `zod ^3.25 \|\| ^4`, Node ≥ 18 ; embarque notamment `express`, `hono`, `jose` pour ses transports HTTP | Compatible avec Zod 4. Seul le transport **stdio** est utilisé ; esbuild élimine le reste du bundle (R11). |
| `react-router` 8.5.1 | Node ≥ 22.22 (outils de build uniquement) | OK. |
| `@types/node` | dernière = 26.6.6 | **Épingler `@types/node@24.x`** pour refléter l'API réellement disponible dans Electron 45. |
| `@types/better-sqlite3` | 9.6.0 | Peut ne pas refléter la v13 : vérifier au spike SP1, sinon écrire un `d.ts` local minimal (surface utilisée : ~12 méthodes). |

---

## 2. Dépendances d'exécution (`dependencies`)

### 2.1 Processus principal

| Paquet | Version | Rôle | Justification / alternatives écartées |
|---|---|---|---|
| `better-sqlite3` | 13.1.1 | Pilote SQLite synchrone | Transactions simples et déterministes, `backup()` cohérent en WAL, FTS5 compilé, binaires fournis. *Écarté* : `sqlite3` (asynchrone, callbacks), `node:sqlite` (repli, API encore évolutive), ORM (Prisma/Drizzle : couche supplémentaire, migrations moins maîtrisées pour FTS5/triggers/STRICT, poids). |
| `zod` | 4.6.7 | Schémas de validation (IPC, MCP, propositions, formulaires) | Source unique des types ; compatible avec le SDK MCP. *Écarté* : Valibot (SDK MCP attend Zod), Ajv (pas de types dérivés). |
| `uuid` | 14.0.3 | UUID v7 | `crypto.randomUUID` ne produit que du v4 ; v7 est triable par date. |
| `luxon` | 3.7.2 | Dates, fuseaux IANA, semaines ISO | Fuseaux et DST fiables ; indispensable pour la sync Google. *Écarté* : `date-fns` (fuseaux via module annexe), `Temporal` (pas disponible de façon stable). |
| `electron-log` | 5.4.4 | Journaux fichier tournants | Intégration Electron, rotation, formatage. *Écarté* : `pino` (excellent mais configuration de rotation/IPC plus lourde pour un besoin modeste). |
| `file-type` | 22.3.0 | Détection du **type réel** d'un fichier par signature | Défense contre les extensions mensongères (§CdC 13, §SECURITY 6). ESM uniquement : inclus dans le bundle du processus principal. |
| `yazl` | 3.3.1 | Création d'archives ZIP en flux | Export complet et sauvegardes portables sans charger les fichiers en mémoire. |
| `yauzl` | 3.4.0 | Lecture ZIP en flux, avec contrôle des chemins | Import/restauration d'archives ; garde anti *zip-slip* (§SECURITY 6). |

### 2.2 Serveur MCP (empaqueté séparément)

| Paquet | Version | Rôle |
|---|---|---|
| `@modelcontextprotocol/sdk` | 1.32.2 | Serveur MCP, transport stdio, schémas d'outils (Zod). |
| `zod` | 4.6.7 | Partagé avec le processus principal via `src/shared`. |

Le serveur MCP est compilé par **esbuild 0.28.2** en un unique `mcp-server.cjs` sans dépendance native.

### 2.3 Renderer (React)

| Paquet | Version | Rôle | Justification |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | Interface | Imposé par §CdC 2. |
| `react-router` | 8.5.1 | Routage (mode hash) | Standard ; v7+ unifie `react-router-dom` dans ce paquet. |
| `@tanstack/react-query` | 5.107.1 | Cache et invalidation des données issues de l'IPC | Évite un état serveur maison ; s'accorde avec `evt:data-changed`. |
| `zustand` | 5.1.0 | État d'interface | Minimal, sans fournisseur de contexte. |
| `react-hook-form`, `@hookform/resolvers` | 7.92.0, 7.0.6 | Formulaires + Zod | Peu de rendus ; schémas partagés. |
| `@fullcalendar/core`, `daygrid`, `timegrid`, `interaction`, `list`, `react` | **6.1.22** (tous) | Agenda jour/semaine/mois, glisser-déposer, tâches externes déposables | MIT, vues exigées (§CdC 8.1). `list` pour la vue « événements passés ». |
| `@uiw/react-codemirror` + `@codemirror/lang-markdown` | 4.25.12 + 6.5.2 | Éditeur Markdown (source) | Léger, accessible, conserve le Markdown exact (D06). |
| `react-markdown`, `remark-gfm`, `rehype-sanitize` | 10.1.0, 4.0.1, 6.0.0 | Aperçu Markdown **sans HTML brut** | Pas d'`innerHTML` ; liste blanche de balises (§SECURITY 7). |
| `@tanstack/react-virtual` | 3.14.26 | Virtualisation des longues listes | Exigence « base volumineuse ». |
| `radix-ui` | 1.8.1 | Primitives accessibles (dialogue, menu, onglets, popover…) | Accessibilité sans réinventer les rôles ARIA. |
| `tailwindcss` + `@tailwindcss/vite` | 4.3.5 | Style | Imposé par §CdC 2 ; variables CSS pour les thèmes. |
| `class-variance-authority`, `clsx`, `tailwind-merge` | 0.7.1, 2.1.1, 3.7.0 | Composition de classes de variantes | Petits utilitaires, approche « composants copiés » à la shadcn/ui (le code des composants est dans le dépôt, pas une dépendance). |
| `lucide-react` | 1.72.0 | Icônes | Arbre secouable. |
| `cmdk` | 1.1.1 | Palette de recherche globale (Ctrl+K) | Accessible, filtrable. |
| `sonner` | 2.0.8 | Notifications non bloquantes | Léger. |

### 2.4 Dépendances différées — Google Calendar (phase 6, facultatif, D10)

**Non installées** à l'initialisation ni pendant les phases 1 à 5 et 7 : l'application est complète sans elles. Elles entrent dans `package.json` à l'ouverture de la phase 6, après re-vérification des versions (`npm view`) et des portées OAuth.

| Paquet | Version vérifiée le 12/11/2026 (à re-vérifier) | Rôle | Justification / alternatives écartées |
|---|---|---|---|
| `google-auth-library` | 11.3.4 | OAuth 2.0 (PKCE, rafraîchissement, révocation) | Code d'authentification éprouvé plutôt que maison. |
| `@googleapis/calendar` | 20.1.0 | Client Calendar v3 | Paquet **ciblé** ; *écarté* : `googleapis` (monolithe de plusieurs dizaines de Mo). |

Chargement : uniquement par `import()` dynamique depuis `main/integrations/google/` (`ARCHITECTURE.md` §6.4) ; règle `dependency-cruiser` interdisant tout autre import ; `check-licenses` et `npm audit` rejoués à l'ajout.

---

## 3. Outils de développement (`devDependencies`)

| Paquet | Version | Rôle |
|---|---|---|
| `electron` | **45.8.2** | Runtime (épinglé exactement ; mise à jour de sécurité mensuelle, D17). |
| `electron-vite` | 6.0.0 | Build main / preload / renderer, HMR. |
| `vite` | 8.3.8 | Bundler. |
| `@vitejs/plugin-react` | 6.3.0 | Plugin React (compatibilité Vite 8 à confirmer au spike SP1). |
| `electron-builder` | 26.18.0 | Installeur NSIS. |
| `@electron/fuses` | 2.1.3 | Pose et vérification des *fuses*. |
| `typescript` | **6.0.3** | Compilateur (D04). |
| `@types/node` | 24.x (dernier patch) | Types alignés sur Node 24. |
| `@types/react`, `@types/react-dom` | 19.3.0 | Types React. |
| `@types/luxon`, `@types/yauzl`, `@types/yazl` | 3.7.6, 3.4.0, 3.3.1 | Types. |
| `esbuild` | 0.28.2 | Empaquetage du serveur MCP. |
| `vitest` | 5.1.0 | Tests unitaires et d'intégration. |
| `happy-dom` | 21.0.4 | DOM pour tests de composants (plus rapide que jsdom). |
| `@testing-library/react`, `@testing-library/user-event` | 16.3.3, 14.6.10 | Tests de composants. |
| `@playwright/test` | 1.65.0 | Tests de bout en bout (pilotage d'Electron). |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks` | 10.14.0, 10.0.1, 8.72.2, 7.1.1 | Lint (configuration « flat »). |
| `prettier` | 3.10.1 | Formatage. |
| `dependency-cruiser` | 18.7.2 | Contrôle des règles de couches (`ARCHITECTURE.md` §5). |

Outils annexes **hors `package.json`** : `electronegativity` (audit statique Electron, ponctuel), `npm audit`.

**Signature (D15)** : la chaîne prête pour la signature (`ARCHITECTURE.md` §13.1) n'ajoute **aucune dépendance** : `scripts/sign.cjs`, `scripts/build-win.mjs` et `verify-signature` n'utilisent que Node et PowerShell (`Get-AuthenticodeSignature`) ; les outils de signature (signtool fourni par electron-builder, service de signature cloud, jeton matériel) sont des outils **externes**, configurés par secrets et jamais ajoutés au dépôt.

---

## 4. Dépendances volontairement évitées

| Candidat | Raison de l'exclusion |
|---|---|
| `googleapis` | Taille et surface d'attaque ; `@googleapis/calendar` suffit (et seulement en phase 6). |
| Bibliothèques Google avant la phase 6 | D10 : Google est facultatif ; rien n'est installé « en prévision » (§2.4). |
| ORM (Prisma, Drizzle, TypeORM, Knex) | FTS5, triggers, `STRICT`, `VACUUM INTO`/`backup()` et migrations SQL explicites sont plus sûrs en SQL natif derrière des repositories. |
| Express / Fastify / serveur HTTP local | Aucun port à ouvrir (§CdC 17) ; le pont MCP utilise un pipe nommé. |
| `electron-store` / `conf` | Paramètres en base (sauvegardés) ; amorçage minimal en JSON écrit par le code (`config/bootstrap.json`). |
| `electron-updater` | Pas de mise à jour automatique en v1 (D15). |
| `keytar` | Module natif déprécié ; `safeStorage` d'Electron (DPAPI) couvre le besoin. |
| `moment`, `lodash` | Remplacés par Luxon et la bibliothèque standard. |
| Bibliothèque d'état globale lourde (Redux) | Inutile : TanStack Query + Zustand. |
| Éditeur WYSIWYG (Tiptap, Milkdown, Lexical) | Poids, modifications du Markdown source (D06). |
| `node-cron` | Un planificateur de quelques dizaines de lignes (horloge + prochaine échéance persistée) suffit. |

---

## 5. Politique d'approvisionnement

1. **Versions exactes** : `.npmrc` avec `save-exact=true`, `engine-strict=true` ; lockfile commité ; installation par `npm ci` uniquement.
2. **Scripts d'installation** : seuls `electron` et `esbuild` en ont légitimement besoin. Un script `check-install-scripts` liste les paquets du lockfile qui déclarent un script `install/postinstall` et **échoue** si un paquet non listé en ajoute un.
3. **Audit** : `npm audit --omit=dev` à chaque phase et avant toute livraison ; revue manuelle des mises à jour majeures ; mises à jour d'**Electron** traitées comme prioritaires (correctifs de sécurité Chromium).
   Audit du 26/12/2026 (`npm audit` et base OSV) : 0 alerte. Les outils de construction demandent encore des versions vulnérables ; `overrides` impose les versions corrigées (`cross-spawn` 7.1.2, `tar` 8.2.1 et `node-gyp` 13.2.0 qui l'accompagne, `minimatch` 11.0.27, `semver` 7.8.6). À retirer quand `electron-builder` 27 stable les demandera lui-même. Exceptions connues : `SECURITY.md` §11.1.
4. **Licences** : script `check-licenses` (liste blanche MIT/ISC/BSD/Apache-2.0/MPL-2.0) ; FullCalendar : **modules standard MIT uniquement**, aucun module « Premium » (qui exigerait une licence).
5. **Dérive** : aucune plage `^`/`~` dans `package.json` ; une mise à jour = un commit + exécution complète des tests.
6. **Aucune dépendance « en prévision »** : un paquet n'entre dans `package.json` qu'au moment où la phase qui l'utilise s'ouvre (Google : phase 6).
7. **Module natif unique** : `better-sqlite3` ; configuration d'empaquetage `asarUnpack: ["**/*.node"]` ; vérification d'intégrité de la base au démarrage (`SECURITY.md` §5).

---

## 6. Points à vérifier au démarrage de la phase 1 (« spikes » techniques)

| Spike | Question | Critère de réussite | Repli |
|---|---|---|---|
| **SP1** | `better-sqlite3` 13 se charge-t-il sous Electron 45 **et** sous Node 24 sans recompilation ? `backup()`, FTS5 (`unicode61 remove_diacritics 2`), `STRICT` fonctionnent-ils ? Les types TypeScript sont-ils exacts ? | Un test Vitest (Node) et un test Playwright (Electron) passent avec le même binaire. | `node:sqlite` derrière l'interface `Db` (D03). |
| **SP2** | `electron-vite` 6 + Vite 8 + `@vitejs/plugin-react` 6 + Tailwind 4 : build des trois cibles et HMR | Fenêtre vide fonctionnelle, CSP stricte active. | Vite 7. |
| **SP3** | Empaquetage NSIS avec les fuses (`RunAsNode` désactivé) et `asarUnpack` du `.node` ; **chaîne prête pour la signature** : crochet `sign.cjs` en mode `none`, puis essai avec un **certificat de test auto-signé jetable** | Installeur installé, démarré, désinstallé ; `verify-fuses` vert **avant et après** signature de test ; `verify-signature` : `NotSigned` (mode `none`) puis `Valid` (certificat de test). | Réglages `electron-builder`. |
| **SP4** | Serveur MCP en `mcp-server.cjs` : handshake avec Claude Code sous **Node système 24.21** (D02) ; connexion au pipe nommé ; ACL du pipe | `claude mcp add` + un appel d'outil de lecture aboutissent. | Exécutable SEA (D02). |
| **SP5** | Aucune ouverture de port TCP en fonctionnement normal | Capture réseau/`netstat` vide (OAuth n'existe qu'en phase 6, D10). | — |

Les spikes sont **jetables** (code non conservé) et leurs résultats sont consignés dans `ROADMAP.md` (phase 0).

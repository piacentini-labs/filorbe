# FILORBE – Personal Workspace · Stratégie de sécurité

| | |
|---|---|
| **Version du document** | 1.1 – corbeille (D07), Google facultatif et contraintes OAuth (D10), préparation à la signature (D15) |
| **Date** | 12 novembre 2026 |
| **Statut** | Stratégie proposée. **Aucun code écrit.** |
| **Périmètre** | §CdC 17 (sécurité de l'application), §9.3 (Google), §10.2/§17 (MCP), §13 (fichiers), §15–16 (données, sauvegardes), §20 (tests de sécurité) |
| **Documents liés** | `ARCHITECTURE.md` · `IPC_CONTRACTS.md` §8 · `MCP_ARCHITECTURE.md` §4–5, §8.3 · `DATABASE.md` §5, §10 · `RISKS.md` |

---

## 1. Modèle de menace

### 1.1 Actifs à protéger

| Actif | Pourquoi |
|---|---|
| Données personnelles (projets, observations, tâches, événements, pièces jointes) | Contenu privé et potentiellement confidentiel (extraits de code, journaux techniques, captures). |
| Jetons OAuth Google *(uniquement si l'utilisateur active Google, D10)* | Donnent accès au calendrier de l'utilisateur. |
| Intégrité de l'historique | Le carnet de bord est une mémoire de travail : toute altération silencieuse est un dommage. |
| Disponibilité des données | Base corrompue ou perdue = perte de mémoire de travail. |
| Jeton d'accès MCP | Autorise la lecture/proposition depuis un client local. |

### 1.2 Menaces considérées

| # | Menace | Vecteur | Défenses principales |
|---|---|---|---|
| T1 | **Contenu hostile** dans une note, une pièce jointe, un événement Google ou une proposition IA (XSS, HTML, liens piégés, SVG actif) | Saisie, import, synchronisation | Markdown sans HTML brut + assainissement, CSP stricte, rendu texte pour les champs, pas de média distant (§7) |
| T2 | **Compromission du renderer** (faille Chromium/XSS) → tentative d'accès au système | Contenu rendu | Sandbox, `contextIsolation`, pas de Node, API IPC minimale validée, CSP, fuses (§3, §4) |
| T3 | **Autre utilisateur Windows** de la machine | Accès aux fichiers de données | Dossier du profil utilisateur (ACL héritées), pipe authentifié par jeton, jetons chiffrés DPAPI |
| T4 | **LLM manipulé** (injection indirecte via le contenu lu par Claude) | Notes piégées → outils MCP | Aucun effet direct : propositions + validation humaine + quotas + traçabilité (`MCP_ARCHITECTURE.md` §8.3) |
| T5 | **Chaîne d'approvisionnement** (dépendance npm compromise) | `npm install` | Versions exactes, lockfile, `npm ci`, contrôle des scripts d'installation, audit, peu de dépendances (§13) |
| T6 | **Perte/corruption de données** (coupure, plantage, disque plein, sauvegarde interrompue) | Matériel, logiciel | WAL, transactions, `backup()` cohérent, vérification d'intégrité, restauration en deux temps, corbeille avant toute suppression définitive (§11) |
| T7 | **Fuite de secrets** par exports, journaux, sauvegardes ou captures | Fichiers produits | Secrets jamais en base ni dans les exports/journaux, rédaction des logs, avertissements à l'export (§8, §10) |
| T8 | **Hameçonnage/interception OAuth** | Flux de connexion Google | Navigateur système, PKCE, `state`, loopback à usage unique, portées minimales (§8) |
| T9 | **Traversée de chemin / fichier piégé** | Pièces jointes, archives | PathGuard, types autorisés, aucun chemin issu du renderer, anti *zip-slip* (§6) |
| T10 | **Exécution involontaire** de fichiers joints (macros, scripts) | Ouverture externe | Types sûrs seulement, jamais d'exécutables, avertissements (§6) |
| T11 | **Suppression accidentelle ou induite** (clic malheureux, proposition IA trompeuse, synchronisation) | Interface, MCP, Google | Corbeille réversible, purge en deux temps (aperçu + jeton + phrase), aucun outil MCP de suppression/restauration/purge, suppression distante envoyée à la corbeille, historique des opérations (§5, §11) |

### 1.3 Hors périmètre (limites assumées)

- Un **programme malveillant s'exécutant sous le même compte Windows** peut lire la base, les pièces jointes et déchiffrer les jetons DPAPI : aucune application de bureau ordinaire ne peut s'en protéger. Atténuation : BitLocker, antivirus, hygiène système.
- **Vol physique de l'appareil** sans BitLocker : la base n'est pas chiffrée au repos (D14).
- Un attaquant disposant des **droits administrateur**.

---

## 2. Principes

1. **Refus par défaut** : tout canal, toute permission, tout type de fichier, toute portée doit être explicitement autorisé.
2. **Séparation des privilèges** : le renderer ne touche ni au disque, ni au réseau, ni à la base ; le serveur MCP ne touche à rien d'autre que le pont.
3. **Validation à chaque frontière**, avec des schémas stricts partagés ; la validation de l'interface n'est jamais l'unique barrière.
4. **Un seul chemin d'écriture** auditable (service → transaction → `activity_log`).
5. **L'humain valide** toute modification d'origine IA ou de synchronisation en conflit.
6. **Secrets minimaux et chiffrés**, jamais exposés au renderer.
7. **Journaliser sans divulguer** : événements et identifiants, jamais le contenu privé.

---

## 3. Durcissement Electron (§CdC 17)

### 3.1 Fenêtre principale — `webPreferences`

| Option | Valeur | Raison |
|---|---|---|
| `contextIsolation` | `true` | Isole le preload du code de la page (§CdC 17). |
| `nodeIntegration` / `nodeIntegrationInWorker` / `nodeIntegrationInSubFrames` | `false` | Aucun Node dans le renderer (§CdC 17). |
| `sandbox` | `true` | Processus de rendu sandboxé ; le preload n'a accès qu'à un sous-ensemble d'Electron. |
| `webSecurity` | `true` | Politique de même origine intacte. |
| `allowRunningInsecureContent`, `experimentalFeatures` | `false` | — |
| `webviewTag` | `false` | Aucun `<webview>`. |
| `devTools` | `!app.isPackaged` (activable par variable d'environnement de développement) | Pas d'outils de débogage en production. |
| `safeDialogs`, `navigateOnDragDrop` | `true`, `false` | Pas d'enchaînement de dialogues ; un fichier lâché ne navigue pas la page. |
| `preload` | chemin absolu interne à l'application | Jamais dérivé d'une entrée. |
| `additionalArguments` | thème initial uniquement | Pas de données sensibles. |

`app.enableSandbox()` est appelé ; aucun drapeau `--no-sandbox`, `--remote-debugging-port` ni `--disable-web-security` n'est jamais ajouté.

### 3.2 Contrôles centralisés (`app.on('web-contents-created')`)

Appliqués à **tout** `webContents` créé :

| Contrôle | Règle |
|---|---|
| `setWindowOpenHandler` | `{ action: 'deny' }` pour tout. Les liens externes passent exclusivement par `app:open-external` (§7.3). |
| `will-navigate`, `will-redirect` | `preventDefault()` sauf vers l'origine `app://renderer/`. |
| `will-attach-webview` | `preventDefault()`. |
| Permissions (`setPermissionRequestHandler`, `setPermissionCheckHandler`, `setDevicePermissionHandler`) | **Tout refuser** (caméra, micro, géolocalisation, notifications web, USB, etc.). Les notifications Windows sont émises par le processus principal. |
| `session.webRequest.onBeforeRequest` | Annuler toute requête dont le schéma n'est pas `app:`, `attachment:` ou `devtools:` (dev). Le renderer **n'a aucun accès réseau** ; tout le trafic Google passe par le processus principal. |
| Certificats | `certificate-error` : **toujours refuser** (aucune exception de confiance). |
| Cadres | Un seul cadre ; l'IPC rejette tout appel d'un sous-cadre. |

### 3.3 Protocoles personnalisés

| Protocole | Usage | Contrôles |
|---|---|---|
| `app://renderer/…` | Sert les fichiers du renderer depuis l'archive de l'application (pas de `file://`). | Privilèges `standard`, `secure` ; normalisation de chemin ; refus de `..` ; repli `index.html` ; en-têtes de sécurité (CSP ci-dessous) ajoutés à chaque réponse. |
| `attachment://file/<id>` | Aperçu des pièces jointes. | Résolution **par identifiant** en base, chemin reconstruit et validé (§6), lecture seule, `Content-Type` imposé par liste blanche, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, `Content-Disposition: attachment` pour les types non affichables. |

Aucun protocole n'est enregistré auprès de Windows (`setAsDefaultProtocolClient` jamais utilisé) : aucune charge ne peut être déclenchée de l'extérieur par un lien.

### 3.4 Politique de sécurité du contenu (CSP)

```
default-src 'none';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' attachment: data:;
font-src 'self';
connect-src 'self';
media-src 'none';
object-src 'none';
frame-src 'none';
frame-ancestors 'none';
base-uri 'none';
form-action 'none';
```

- `script-src 'self'` **sans** `unsafe-inline` ni `unsafe-eval` : aucun script injecté ne s'exécute.
- `style-src 'unsafe-inline'` est une **concession documentée** : FullCalendar injecte des styles à l'exécution (R08). Les styles inline ne permettent pas d'exécuter du code.
- Les PDF s'ouvrent dans le visualiseur du système (aucun `<iframe>`/`<object>` en v1) ; les images s'affichent via `<img>` uniquement (un SVG chargé par `<img>` ne peut pas exécuter de script).

### 3.5 *Fuses* Electron (posés au build, vérifiés par script)

| Fuse | État | Raison |
|---|---|---|
| `RunAsNode` | **désactivé** | Empêche d'utiliser le binaire comme interpréteur JavaScript arbitraire (c'est pourquoi le serveur MCP utilise le Node système, D02). |
| `EnableNodeCliInspectArguments` | désactivé | Pas de débogueur injectable par `--inspect`. |
| `EnableNodeOptionsEnvironmentVariable` | désactivé | `NODE_OPTIONS` ignoré. |
| `OnlyLoadAppFromAsar` | activé | Le code ne peut pas être remplacé par un dossier voisin. |
| `EnableEmbeddedAsarIntegrityValidation` | activé | Détecte une archive `app.asar` altérée. |
| `GrantFileProtocolExtraPrivileges` | désactivé | Aucun usage de `file://` privilégié. |
| `EnableCookieEncryption` | activé | Par hygiène. |

Le script `verify-fuses` lit l'exécutable empaqueté et **fait échouer le build** si un état diffère.

### 3.6 Autres règles

- **Instance unique** (`requestSingleInstanceLock`) ; les arguments de ligne de commande d'une seconde instance sont **ignorés** (seule la fenêtre est ramenée au premier plan).
- **Aucun chargement de code distant** (§CdC 17) : pas de CDN, polices et icônes locales, aucune extension Chromium.
- **Aucun rapport de plantage** envoyé (`crashReporter` non démarré).
- Version d'Electron : correctifs de sécurité appliqués **sous 30 jours** (R12).

---

## 4. Sécurité IPC

Voir `IPC_CONTRACTS.md` §1 et §8 ; résumé des exigences de sécurité :

- Canaux en **liste blanche** dérivée d'un contrat unique ; pas d'API générique ; preload gelé et minimal.
- Contrôle de l'expéditeur (URL de cadre `app://renderer/`, `webContents` de la fenêtre principale).
- Schémas Zod `.strict()`, limites de taille, de pagination et de débit.
- Aucune donnée brute, aucun chemin absolu, aucun secret ne sort du processus principal.
- Confirmations destructives **revalidées côté serveur**.
- `ActorContext` imposé par le processus principal (jamais fourni par le renderer).

---

## 5. Données, SQL et base de données

| Exigence | Mise en œuvre |
|---|---|
| Pas d'accès à la base depuis React (§CdC 17) | Seul le processus principal ouvre la base ; le renderer ne voit que des DTO. |
| Injection SQL | **Requêtes préparées exclusivement** ; seuls les identifiants de tri viennent d'une liste blanche ; aucune concaténation de valeurs utilisateur. Test : analyse statique interdisant `db.exec` avec chaîne construite. |
| Injection FTS5 | Assainisseur de requête (`DATABASE.md` §7.4) : jamais de saisie brute dans `MATCH`. |
| Extensions SQLite | `loadExtension` jamais appelé. |
| Contraintes d'intégrité | Clés étrangères actives, `STRICT`, `CHECK` sur énumérations, dates et chemins relatifs (`DATABASE.md`). |
| Effacement | `PRAGMA secure_delete = FAST` : le contenu supprimé est écrasé dans les pages libérées ; `auto_vacuum = INCREMENTAL` + `incremental_vacuum` après une purge rendent l'espace. **Limites assumées** : les sauvegardes, le journal WAL non encore recyclé, les exports déjà produits et le remappage interne d'un SSD peuvent conserver des traces (BitLocker recommandé, §11). |
| Emplacement | Sous le profil de l'utilisateur (ACL héritées). **Refus de démarrer** si le dossier de données est sur un partage réseau (UNC) ou dans un dossier synchronisé par OneDrive : le WAL y est dangereux et la synchronisation du `.db` ouvert peut le corrompre. |
| Détection de corruption | `PRAGMA quick_check` au démarrage ; en cas d'échec : mode lecture seule + proposition de restauration (`DATABASE.md` §10). |
| Migrations | Embarquées, avec somme de contrôle ; sauvegarde préalable ; refus d'une base plus récente que l'application. |
| Journal d'activité | Append-only (trigger) ; **historique des opérations de corbeille** conservé après purge sous forme de métadonnées ; **jamais de contenu volumineux** (`body_md`, `description_md`, `notes_md`) copié dans `changes` (D07, H13). |
| Suppression en deux temps | Colonnes `deleted_at`/`deletion_batch_id` ; chaque requête des repositories filtre `deleted_at IS NULL` (test statique S-34) ; triggers interdisant d'ajouter ou de restaurer un enfant sous un parent en corbeille ; seule `TrashService` émet des `DELETE` physiques. |

---

## 6. Fichiers et pièces jointes (§CdC 13)

### 6.1 `PathGuard` — validation des chemins

Seule voie d'accès au disque pour les données de l'application.

1. **Racines** résolues et canonicalisées **au démarrage** (`fs.realpath`) : `attachments/`, `exports/`, `backups/`, `logs/`, `config/`.
2. **Chemins relatifs stockés** (`attachments.stored_path`) rejetés s'ils sont absolus, contiennent `..`, une lettre de lecteur, `:` (flux alternatifs NTFS `fichier:flux`), le préfixe `\\?\`, des séparateurs `\`, des noms de périphériques réservés (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`), un point ou un espace final.
3. **Confinement** : `path.relative(racine, cible)` ne doit ni commencer par `..` ni être absolu (la comparaison par préfixe de chaîne est **interdite** : sensible à la casse et aux faux amis `C:\Data` / `C:\Data-evil`).
4. **Liens** : aucune composante ne doit être un lien symbolique, une jonction ou un point d'analyse (`lstat`) ; contrôle repris **au moment de l'usage** pour limiter les courses (TOCTOU).
5. **Source d'import** (sélection utilisateur) : fichier **régulier** (ni répertoire ni périphérique), taille ≤ plafond, **refus** de tout fichier situé dans le dossier de données de l'application (empêche d'« attacher » la base ou les secrets).

### 6.2 Import d'une pièce jointe

1. Copie en **flux** vers `attachments/.tmp/` en calculant le SHA-256 ; arrêt dès le dépassement du plafond (100 Mo par défaut, D12).
2. **Détection du type réel** par signature (`file-type`) rapprochée de l'extension ; pour les fichiers texte : décodage UTF-8/Windows-1252 plausible, absence d'octets nuls. Désaccord ⇒ `FILE_REJECTED`.
3. **Liste blanche** (§CdC 13) : images (`png`, `jpg`, `gif`, `webp`, `bmp`, `svg`), `pdf`, `doc`/`docx`/`xls`/`xlsx`/`ppt`/`pptx` (jamais `*m` à macros), texte (`txt`, `md`, `log`, `json`, `csv`), `zip`. Tout autre type est refusé, sauf réglage avancé explicite (désactivé) qui ne permet **jamais** l'ouverture, seulement l'affichage dans l'Explorateur.
4. Renommage atomique vers `attachments/<sha256[0:2]>/<sha256>.<ext>` (`ext` issue du type vérifié) ; si le blob existe déjà, comparaison de taille/hash puis réutilisation.
5. Nom d'affichage **assaini** : caractères de contrôle supprimés, séparateurs de chemin retirés, **caractères de remplacement bidirectionnel** (U+202E, etc.) retirés, 255 caractères maximum.
6. Journal d'activité : nom, type, taille, hash (pas le contenu).

### 6.3 Ouverture et prévisualisation

| Type | Comportement |
|---|---|
| Images | Aperçu intégré via `attachment://` dans une balise `<img>`. |
| PDF, texte, journaux | Ouverture par l'application par défaut du système (`shell.openPath`) après vérification du hash si l'utilisateur l'a activée. |
| Office (`docx`, `xlsx`, `pptx`) | Avertissement puis ouverture. |
| ZIP | **Jamais ouvert ni extrait automatiquement** : affichage dans l'Explorateur uniquement. |
| Exécutables, scripts, raccourcis (`.exe`, `.bat`, `.cmd`, `.ps1`, `.js`, `.vbs`, `.lnk`, `.msi`, `.hta`, `.jar`, `.reg`…) | Non attachables (liste blanche) ; jamais lancés. |

### 6.4 Archives (restauration, import futur)

Lecture avec `yauzl` en validant chaque entrée : nom normalisé et **confiné** (anti *zip-slip*), refus des chemins absolus et des liens symboliques, plafond du nombre d'entrées, de la taille décompressée totale et du **rapport de compression** (anti bombe). Extraction **uniquement** dans un dossier temporaire créé par l'application.

### 6.5 Fichiers manquants et ramasse-miettes

Un blob absent n'est jamais « réparé » silencieusement : `missing_at` est renseigné, l'interface propose de rattacher à nouveau le fichier. Le GC supprime les blobs non référencés par **aucune** ligne (corbeille comprise) après 7 jours de grâce et ne touche **que** `attachments/`. Après une **purge** confirmée par l'utilisateur, les blobs devenus orphelins sont supprimés **immédiatement**.

---

## 7. Contenu rendu : Markdown, XSS, liens

### 7.1 Règles de rendu

| Règle | Détail |
|---|---|
| Pas de HTML brut | `react-markdown` avec `skipHtml` ; `rehype-sanitize` avec un schéma restreint (titres, paragraphes, listes, tableaux GFM, code, citations, liens, images) ; **jamais** `style`, `script`, `iframe`, `object`, attributs `on*`. |
| `dangerouslySetInnerHTML` | **Interdit** (règle ESLint en erreur). |
| Champs de saisie (titres, noms, tags, lieux) | Affichés comme **texte** (React échappe). |
| Extraits de recherche | `snippet()` renvoie des délimiteurs ; le renderer **découpe** la chaîne et crée des éléments `<mark>` — aucun HTML n'est interprété. |
| Événements importés de Google | Les descriptions peuvent contenir du HTML : à l'import, balises supprimées et texte conservé ; jamais rendues en HTML. |

### 7.2 Images

Seules les images locales (`attachment://`, `data:` limitées) sont chargées. Les images distantes (`http(s)://…`, pixels espions) sont **bloquées** par CSP et remplacées par un marqueur « image distante non chargée ».

### 7.3 Liens

Un clic sur un lien est intercepté (`preventDefault`) et transmis à `app:open-external { url }` : le processus principal n'ouvre que `http`, `https` et `mailto` (longueur ≤ 2048, sans identifiants intégrés), après une **confirmation native** affichant l'URL complète la première fois qu'un nom d'hôte est rencontré dans la session.

---

## 8. Google Calendar : OAuth, secrets et synchronisation (§CdC 9.3)

### 8.1 Flux d'autorisation (D10)

| Élément | Choix |
|---|---|
| Type de flux | OAuth 2.0 **code d'autorisation + PKCE (S256)**, client « application de bureau ». |
| Navigateur | **Navigateur système** (`shell.openExternal` sur `https://accounts.google.com/…` fabriqué par `google-auth-library`) ; **jamais** une fenêtre intégrée (hameçonnage, blocage par Google). |
| Redirection | `http://127.0.0.1:<port éphémère>/oauth2/callback` ; serveur HTTP **lié à 127.0.0.1 uniquement**, à usage unique, **fermé** au premier retour valide ou après 3 minutes ; toute autre requête ignorée. |
| Anti-CSRF | `state` aléatoire (128 bits) vérifié ; `code_verifier` jamais transmis hors du processus principal. |
| Activation | **Facultative, désactivée par défaut** (D10) : sans compte Google ni projet Google Cloud, l'application est complète ; aucune bibliothèque Google n'est livrée avant la phase 6 ni chargée tant que le module est désactivé. |
| Identifiant client | **Fourni par l'utilisateur** (projet Google Cloud personnel), saisi dans les paramètres, stocké chiffré. |
| Portées minimales | Gestion des événements de calendrier uniquement (candidats : `calendar.events` ou la variante restreinte `calendar.events.owned` — **à confirmer dans la documentation Google à l'ouverture de la phase 6**) ; l'adresse du compte est lue via le calendrier `primary` (son identifiant est l'adresse), **sans** portée d'identité supplémentaire. |
| Statut de publication | « En production (non vérifié) » pour un usage personnel : en mode « test », Google expire les jetons de rafraîchissement au bout de **7 jours** (R07). |

### 8.2 Stockage des secrets

- **`SecretStore`** *(créé uniquement avec le module Google, phase 6)* : fichier `config/secrets.bin`, chaque valeur chiffrée par **`safeStorage`** (DPAPI de Windows, liée à la session utilisateur). **Pas de repli en clair** : si le chiffrement est indisponible, la connexion Google est refusée.
- La base ne contient que `secret_ref` (un nom), **jamais un jeton**.
- Les secrets ne franchissent **jamais** l'IPC, ne sont **ni journalisés ni exportés ni sauvegardés** (`secrets.bin` exclu des sauvegardes : après restauration, une reconnexion Google est nécessaire).
- La journalisation applique des motifs de rédaction (`ya29.`, `1//`, `GOCSPX-`, `Bearer …`).
- Limite assumée : DPAPI protège contre un autre utilisateur ou un vol de disque, pas contre un programme exécuté sous le même compte (§1.3).

### 8.3 Cycle de vie du compte

| Événement | Comportement |
|---|---|
| Déconnexion | Révocation du jeton auprès de Google (`revokeToken`) **puis** suppression du secret, même si la révocation échoue (message invitant à révoquer sur la page des autorisations du compte). Choix « garder/supprimer les événements importés ». |
| `invalid_grant` (jeton expiré/révoqué) | Compte `auth_required` ; **aucune donnée supprimée** ; bandeau « Reconnecter ». |
| Réseau indisponible | `OFFLINE` ; les événements locaux restent pleinement disponibles (§CdC 9.2). |
| Quotas / erreurs 429, 5xx | Recul exponentiel avec `Retry-After` ; reprise reportée. |

### 8.4 Intégrité de la synchronisation

- Détection de conflit par `etag` + empreintes (`DATABASE.md` §3.12) ; **aucune écriture** avant la décision de l'utilisateur.
- Poussée par **mises à jour partielles** (`PATCH`) conditionnées par `If-Match: <etag>` : les champs que l'application ne modélise pas (invités, visioconférence…) ne sont jamais écrasés.
- Événements non modifiables (`is_read_only`) : jamais poussés ni modifiés.
- Journal de synchronisation (`sync_runs`) sans contenu d'événements ; les journaux techniques ne contiennent que des compteurs et codes.

### 8.5 Contraintes OAuth à connaître avant d'activer Google (D10)

Ces contraintes sont **documentées pour décider en connaissance de cause** ; elles ne gênent en rien l'application tant que Google n'est pas activé. Elles reflètent la situation connue au 12/11/2026 et seront **re-vérifiées dans la documentation Google à l'ouverture de la phase 6**.

| # | Contrainte | Conséquence pour FILORBE |
|---|---|---|
| 1 | **Un projet Google Cloud personnel est indispensable** : activer l'API Google Calendar, configurer l'écran de consentement, créer un identifiant OAuth de type *application de bureau*. | L'application ne livre **aucun** identifiant client ni secret partagé. Un guide pas à pas (avec captures) est livré en phase 6. |
| 2 | **Mode de publication « Test »** : les jetons d'actualisation expirent au bout de **7 jours** (portées au-delà du profil de base) et seuls des utilisateurs de test déclarés peuvent se connecter. | Inadapté à un usage durable : reconnexion hebdomadaire (`auth_required`). Voir R07. |
| 3 | **« En production », non vérifié** : plus d'expiration à 7 jours, mais écran d'avertissement « Google n'a pas validé cette application », plafond d'utilisateurs tant que l'application n'est pas vérifiée. | Choix retenu pour un usage **strictement personnel** ; l'avertissement est attendu et expliqué dans le guide. |
| 4 | **Portées Calendar sensibles** : la vérification complète par Google (si l'on distribuait l'application) est un processus lourd (politique de confidentialité, démonstration, parfois audit). | **Hors périmètre** : distribution publique non prévue ; portée minimale retenue (§8.1). |
| 5 | **Redirection** : le flux « hors bande » (copier/coller le code) n'existe plus ; seule la redirection **loopback** `127.0.0.1` avec PKCE est acceptée pour une application bureau. | Mini-serveur éphémère (§8.1) — la seule ouverture de port de toute l'application, transitoire et facultative. |
| 6 | **Le « secret client » d'une application bureau n'est pas confidentiel** (il peut être extrait d'un binaire). | Il n'est pas traité comme une protection : la sécurité repose sur PKCE, `state` et le chiffrement local des jetons. |
| 7 | **Les jetons d'actualisation peuvent devenir invalides** : révocation par l'utilisateur, longue inactivité (de l'ordre de six mois), changement de mot de passe selon les portées, nombre maximal de jetons par compte et par client dépassé. | Compte `auth_required`, **aucune donnée supprimée**, bandeau « Reconnecter ». |
| 8 | **Comptes Google Workspace (travail/école)** : l'administrateur peut interdire les applications tierces non vérifiées. | L'intégration peut être **impossible** avec un compte d'organisation ; un compte personnel est recommandé. |
| 9 | **Quotas de l'API Calendar** (par projet et par utilisateur) : erreurs 403/429. | Recul exponentiel, `Retry-After` respecté (§8.3). |
| 10 | **Les conditions de Google évoluent** (écran de consentement, statuts de publication, durées de validité). | Liste de contrôle à rejouer au démarrage de la phase 6 ; la sécurité de l'application ne dépend d'aucune de ces valeurs. |

**Absence de Google = état normal et sûr** : aucun port ouvert, aucun trafic sortant, aucun secret, aucune table `sync_*`.

---

## 9. Serveur MCP

Synthèse (détail : `MCP_ARCHITECTURE.md`) :

- **Aucun accès SQL, fichier ou réseau** pour le serveur MCP ; il n'est qu'un client d'un pont local authentifié.
- **Pipe nommé** local (pas de port TCP), jeton 256 bits (hachage SHA-256 en base, comparaison en temps constant), révocation immédiate.
- Portées `read` / `propose` distinctes, permission **par projet**, interrupteur général **désactivé par défaut**.
- **Aucun outil de suppression, de restauration ni de purge** (D11) ; toute écriture — y compris `propose_task_update` (clôture de tâche : `status` et `descriptionMd` seulement) — = **proposition** validée par l'utilisateur ; application transactionnelle ; détection de conflit par champ ; **éléments en corbeille invisibles**.
- Quotas, plafonds de taille, journal d'appels (`mcp_call_log`), contenu non fiable traité comme donnée.
- Expiration et révocation vérifiées **à chaque appel** ; 32 connexions au plus, fermées après 10 s sans identification.
- Le serveur MCP n'envoie le jeton qu'à un pipe local `monespace-mcp-…` ; le fichier de point d'accès est effacé à chaque démarrage.
- Un élément masqué et un élément inexistant donnent la même réponse ; l'historique d'un projet omet les éléments partis vers un projet masqué.
- Le fuse `RunAsNode` reste **désactivé** (serveur lancé avec le Node système, **référence 24.21**, D02).

---

## 10. Journalisation et audit (§CdC 17 : « journalisation des opérations sensibles »)

### 10.1 Trois niveaux de traces

| Trace | Où | Contenu | Visible par l'utilisateur |
|---|---|---|---|
| Journal d'activité | `activity_log` (sauvegardé) | Qui (`user`/`ai`/`sync`/`system`), quoi, quand, sur quoi, résumé ; avant/après (champs courts) pour les modifications ; **opérations de corbeille et de purge** (métadonnées, sans contenu) | Oui (onglet Historique, page Activité) |
| Journal d'appels MCP | `mcp_call_log` (90 jours) | Outil, résumé de paramètres **sans contenu libre**, résultat, durée | Oui (Assistant IA) |
| Historique de synchronisation | `sync_runs` | Compteurs, statut, erreur | Oui (Paramètres → Google) |
| Journaux techniques | `logs/*.log` (non sauvegardés) | Événements système, erreurs avec `requestId` | Dossier ouvrable |

### 10.2 Opérations sensibles toujours journalisées

Mises à la corbeille, restaurations et **purges** (métadonnées : libellé, décomptes, octets, acteur) · archivage/désarchivage de projet · restauration de **sauvegarde** · création/échec de sauvegarde · exports (portée, destination logique) · connexion/déconnexion Google · conflits et leur résolution · activation/désactivation du MCP, création/révocation de clients · acceptation/refus/échec de propositions · modification de réglages de sécurité · migrations de base.

### 10.3 Règles des journaux techniques

Rotation (5 fichiers × 5 Mo) ; niveaux configurables ; **rédaction** des jetons et motifs de secrets ; **jamais** le corps des notes ni les descriptions d'événements ; chemins personnels réduits (`%APPDATA%\MonEspace\…`) ; saut de ligne neutralisé dans toute valeur issue de l'utilisateur (anti-falsification des logs).

---

## 11. Sauvegardes et restauration (§CdC 16)

| Sujet | Règle |
|---|---|
| Cohérence | Instantané par `backup()` de better-sqlite3 (ou `VACUUM INTO`) : **jamais** de copie du `.db` + `-wal` à la main. |
| Publication | Copie vers un fichier `.tmp`, **vérification** (`integrity_check`, `foreign_key_check`), puis renommage atomique ; une sauvegarde invalide n'est jamais publiée. |
| Manifeste | `manifest.json` par sauvegarde : version de schéma, version d'application, taille, SHA-256, compteurs, date. La liste des sauvegardes provient des **fichiers**, pas de la base (une base restaurée ne doit pas « oublier » les sauvegardes). |
| Contenu | Base + blobs de pièces jointes (copie incrémentale). **Exclus** : `secrets.bin`, `logs/`, configuration d'amorçage. |
| Déclencheurs | Quotidienne (heure configurable), manuelle, **avant chaque migration**, **avant chaque restauration**. |
| Rétention | D13 : 7 quotidiennes + 4 hebdomadaires + 3 mensuelles + 5 pré-migration. |
| Restauration | **En deux temps** (§CdC 16) : `prepare` (validation + résumé + jeton à usage unique 5 min) puis `confirm` (phrase de confirmation). Exécutée en **mode maintenance** : arrêt des services, sauvegarde de l'état courant, remplacement, vérification, redémarrage ; en cas d'échec, **retour automatique** à l'état précédent. |
| Compatibilité | Refus d'une sauvegarde de schéma plus récent que l'application. |
| Sauvegarde fabriquée | Une sauvegarde peut venir d'un autre poste : manifeste validé (son identifiant doit être le nom de son dossier), schéma comparé à celui des migrations (aucune vue, table ou déclencheur ajoutés), contrôle sur une copie temporaire, chemins de pièces jointes limités à `ab/<sha256>.ext`, **index de recherche reconstruit** depuis les textes. |
| Confidentialité | Sauvegardes non chiffrées (D14) : l'interface avertit si le dossier est dans un emplacement synchronisé dans le cloud. |
| Export complet (§CdC 16) | Archive zip portable (JSON + Markdown + pièces jointes), mêmes protections de chemin ; **sans** secrets, données MCP/Google ni **corbeille**. |
| Corbeille et sauvegardes (D07) | Une sauvegarde est un instantané de **toute** la base : elle contient la corbeille. Une **purge ne réécrit pas** les sauvegardes existantes : les données purgées y subsistent jusqu'à l'expiration de leur rétention (D13 : jusqu'à environ 3 mois). L'aperçu de purge le rappelle ; pour effacer toute trace, l'utilisateur supprime lui-même les sauvegardes concernées (`backups:delete`). |
| Restaurer une sauvegarde ≠ restaurer depuis la corbeille | **Restaurer une sauvegarde** remplace la base par l'état d'une date : des éléments **purgés depuis** peuvent réapparaître (dans l'état d'alors) et la corbeille revient telle qu'elle était. Aucune confusion possible : actions, libellés, canaux et confirmations distincts (`ARCHITECTURE.md` C18). |
| Manifeste | Ajoute le nombre de lots en corbeille. |

---

### 11.1 Failles SQLite sans correctif (état au 26/12/2026)

CVE-2026-154739, -154740, -154741 et -154742 touchent la recherche FTS5 jusqu'à SQLite 3.55.0 ; aucune version corrigée n'existe. `better-sqlite3` 13.1.1 embarque SQLite 3.54.1. Elles exigent d'exécuter du SQL choisi par l'attaquant ou d'ouvrir une base fabriquée. FILORBE n'accepte aucun SQL, cite chaque mot recherché (`buildMatch`), refuse les bases au schéma ou aux réglages d'index inconnus et reconstruit l'index à la restauration. **À faire** : mettre à jour `better-sqlite3` dès qu'une version corrigée paraît. Un programme malveillant du même compte, capable de remplacer `monespace.db`, reste hors périmètre (§1.3).

---

## 12. Vie privée et télémétrie

- **Aucune télémétrie**, aucun rapport de plantage, aucune vérification de mise à jour, aucune police ou ressource externe.
- Le **seul trafic réseau sortant possible** est celui de la synchronisation Google, **facultative et désactivée par défaut** (D10) : sans activation explicite, l'application n'émet aucune requête réseau.
- Les exports contiennent des données personnelles : l'aperçu l'indique et signale les passages ressemblant à des secrets.
- Le contenu de l'application n'est jamais envoyé à Claude ou à un tiers sans geste explicite de l'utilisateur (export remis à Claude Code) ou sans autorisation MCP active.

---

## 13. Chaîne d'approvisionnement

Voir `DEPENDENCIES.md` §5. Rappel des contrôles : versions exactes et lockfile ; `npm ci` ; script de contrôle des scripts d'installation ; `npm audit --omit=dev` et vérification des signatures (`npm audit signatures`) avant livraison ; liste blanche de licences ; un seul module natif ; mises à jour d'Electron prioritaires ; revue des mises à jour majeures ; aucun paquet nouvellement publié sans examen.

---

## 14. Construction et distribution

| Sujet | Règle |
|---|---|
| Intégrité du code | Fuses + validation d'intégrité de l'ASAR (§3.5). |
| Contenu livré | Pas de source maps, pas de fichiers de test, pas de secrets ; `devTools` désactivés. |
| Installation | NSIS **par utilisateur** (aucune élévation) ; désinstallation conservant les données par défaut. |
| Signature (D15) | **Non signée en v1** : SmartScreen avertira ; empreinte SHA-256 de l'installeur consignée dans les notes de version. **Chaîne prête pour une signature ultérieure** (`ARCHITECTURE.md` §13.1) : point d'extension unique `scripts/sign.cjs`, ordre impératif fuses → signature → installeur, identité (`appId`, éditeur, métadonnées) figée, `verify-signature`, horodatage prévu, secrets hors dépôt. |
| Vérification de la signature | `verify-signature` : en mode `none`, attend `NotSigned` et le **signale** ; en mode signé, exige `Valid`, l'éditeur attendu et un horodatage. Un binaire modifié après signature (ex. fuses) échoue. |
| Serveur MCP | `mcp-server.cjs` dans le dossier d'installation de l'utilisateur ; un programme du même compte pourrait le modifier (menace T3 hors périmètre, §1.3). |
| Mises à jour | Manuelles ; revue de sécurité d'Electron à chaque version. |

---

## 15. Matrice des tests de sécurité (§CdC 20)

| ID | Menace | Test | Outil | Phase |
|---|---|---|---|---|
| S-01 | T2 | `webPreferences` effectifs : `contextIsolation`, `sandbox`, `nodeIntegration`, `webviewTag` vérifiés à l'exécution | Playwright + `evaluate` | 1 |
| S-02 | T2 | Le renderer n'a ni `require`, `process`, `Buffer`, ni `ipcRenderer` | Playwright | 1 |
| S-03 | T2 | `Object.keys(window.monEspace)` = liste attendue ; objet gelé | Playwright | 1 |
| S-04 | T2 | Canal IPC non déclaré invoqué depuis la console → rejeté | Playwright | 1 |
| S-05 | T2 | Appel IPC depuis un cadre/origine non autorisé → rejeté | Vitest + Playwright | 1 |
| S-06 | T2 | Fuzzing des schémas IPC (champs en trop, 10 Mo, Unicode) → `VALIDATION`, jamais `INTERNAL` | Vitest | 1–2 |
| S-07 | T2 | Navigation, `window.open`, `<webview>`, permissions web → refusées | Playwright | 1 |
| S-08 | T2 | Aucune requête réseau du renderer ; CSP active et bloquante | Playwright (`onRequest`) | 1 |
| S-09 | T2 | Fuses conformes sur l'exécutable empaqueté | `verify-fuses` | 7 |
| S-10 | T1 | Notes/propositions/événements Google contenant `<script>`, `onerror`, `javascript:`, SVG actif, images distantes → inertes | Playwright | 2, 5, 6 |
| S-11 | T1 | Aucun `dangerouslySetInnerHTML` dans le code | ESLint | continu |
| S-12 | T9 | `PathGuard` : `..`, `C:\…`, `\\?\`, ADS `:`, noms réservés, jonctions, faux amis de préfixe | Vitest (+ jonction réelle) | 2 |
| S-13 | T9 | Import de la base/`secrets.bin` comme pièce jointe → refusé | Vitest | 2 |
| S-14 | T9, T10 | Extension mensongère (exe renommé en `.png`), `docm`, SVG actif → rejet/neutralisation | Vitest | 2 |
| S-15 | T9 | Archive piégée (`zip-slip`, bombe, lien symbolique) → rejet | Vitest | 7 |
| S-16 | T10 | Aucune ouverture automatique de zip/exécutable | Vitest + Playwright | 2 |
| S-17 | T1 | Requêtes FTS malicieuses (`"`, `NEAR(`, `*`, `-`) → pas d'erreur SQL, résultats cohérents | Vitest | 4 |
| S-18 | T4 | Matrice permissions MCP (interrupteur × portées × `ai_access` × opération) | Vitest + SDK | 5 |
| S-19 | T4 | Jeton MCP faux/expiré/révoqué → refus ; coupure immédiate à la révocation | Vitest | 5 |
| S-20 | T4 | Notes piégées (injection indirecte) → aucune application automatique, rendu assaini | Vitest + Playwright | 5 |
| S-21 | T4 | Aucun outil MCP n'accepte SQL/chemin/URL ; aucun outil de suppression | Vitest | 5 |
| S-22 | T4 | Quotas (appels, propositions, taille de réponse) | Vitest | 5 |
| S-23 | T3 | Accès au pipe sans jeton → fermé ; ACL du pipe vérifiée | Script de test | 5 |
| S-24 | T7 | Jetons et secrets absents de la base, des logs, des exports, des sauvegardes, des événements IPC | Script d'audit (grep de motifs) | 6, 7 |
| S-25 | T8 | `state` falsifié, `code` rejoué, callback tardif/dupliqué → refus ; port fermé après usage | Vitest + faux serveur | 6 |
| S-26 | T7 | Pas de port TCP ouvert en fonctionnement normal (hors OAuth) | `netstat`/Playwright | 1, 7 |
| S-27 | T6 | Sauvegarde interrompue, base corrompue, restauration échouée → état antérieur intact | Scripts de robustesse | 7 |
| S-28 | T5 | `npm audit`, signatures, scripts d'installation, licences | CI locale | continu |
| S-29 | T1 | Injection SQL (identifiants de tri, filtres) → aucune concaténation ; paramètres seulement | Vitest + analyse statique | 1–4 |
| S-30 | T7 | Journaux : pas de contenu de notes, falsification par saut de ligne neutralisée | Vitest | 1–7 |
| S-31 | T11, T4 | Éléments en corbeille **invisibles** pour la recherche, le tableau de bord, l'agenda, l'export et **toutes** les lectures MCP ; aucune entrée `*.trashed`/`*.purged` exposée à MCP | Vitest + SDK | 2, 5 |
| S-32 | T11 | Purge impossible sans aperçu + jeton valide (usage unique, 5 min, liste de lots identique) + phrase `SUPPRIMER` ; aucun canal de suppression définitive directe | Vitest | 2 |
| S-33 | T11, T7 | Purge effective : plus aucune trace du contenu dans la base, `search_index`, `note_revisions`, blobs, propositions IA (expurgées) ; l'historique conserve les métadonnées **sans contenu** | Vitest (+ lecture binaire du fichier `.db`) | 2, 5 |
| S-34 | T11 | Élément en corbeille non modifiable ni rattachable ; **chaque requête** des repositories sur une table à corbeille contient `deleted_at IS NULL` (analyse statique) | Vitest + analyse statique | 2–3 |
| S-35 | T7 | Sans paquet, réglage, compte ni réseau Google : l'application démarre, fonctionne, n'émet aucune requête sortante ; aucun port ouvert | Playwright (réseau coupé) + `netstat` | 1–5, 7 |
| S-36 | T5 | Chaîne de signature : mode `none` ⇒ `NotSigned` signalé ; mode test (certificat auto-signé jetable) ⇒ `Valid` ; ordre fuses → signature respecté ; fuses toujours conformes après signature | Script (`verify-signature`, `verify-fuses`) | SP3, 7 |

---

## 16. Liste de contrôle avant livraison

- [ ] `contextIsolation`, `sandbox` activés ; `nodeIntegration` désactivé ; `webviewTag` désactivé ; aucune fenêtre fille.
- [ ] CSP active ; aucun `unsafe-eval`, aucun `unsafe-inline` pour les scripts.
- [ ] Permissions web refusées ; navigation externe bloquée ; certificats jamais ignorés.
- [ ] Fuses vérifiées ; ASAR intègre ; pas de source maps ni d'outils de debug.
- [ ] Canaux IPC = contrat ; validation Zod stricte ; expéditeur contrôlé.
- [ ] Requêtes SQL toutes paramétrées ; aucune extension SQLite ; `secure_delete` actif.
- [ ] PathGuard couvert par tests ; pièces jointes en liste blanche ; aucune exécution automatique.
- [ ] Jetons OAuth chiffrés (DPAPI), absents de la base, des logs, des exports, des sauvegardes.
- [ ] MCP : désactivé par défaut ; jetons hachés ; portées + `ai_access` ; aucune suppression ; quotas ; journal d'appels.
- [ ] Sauvegarde → restauration testée bout en bout, y compris l'échec simulé.
- [ ] Corbeille : tout `*:trash` réversible ; purge en deux temps seulement ; corbeille invisible pour MCP, recherche et exports ; historique sans contenu.
- [ ] Google absent = application complète, sans port ouvert ni requête sortante.
- [ ] Installeur : `verify-fuses` et `verify-signature` exécutés ; SHA-256 publié ; secrets de signature absents du dépôt.
- [ ] `npm audit`/signatures propres ; licences conformes ; scripts d'installation connus.
- [ ] Aucun trafic réseau (hors Google s'il est activé) ; aucun port ouvert en fonctionnement normal.

# FILORBE – Personal Workspace · Guide d'utilisation

## Lancer l'application
- **Version téléchargée (ZIP)** : décompressez tout le dossier, puis ouvrez **`FILORBE.exe`**.
- **Depuis le code source** : double-cliquez sur **`Lancer FILORBE.bat`** (à la racine du dossier du projet).

En bas à gauche de la fenêtre : **« Version compilée le … »** — c'est la preuve de la version qui tourne.

Si une erreur s'affiche au démarrage, elle indique la cause (dossier de données inaccessible, base trop récente…). Vos données ne sont jamais supprimées automatiquement.

## Où sont mes données ?
`%APPDATA%\MonEspace\` (dossier conservé sous l'ancien nom du logiciel, MON ESPACE, pour retrouver vos données ; bouton **Paramètres → Ouvrir le dossier de données**) :
`database\` (la base), `attachments\` (pièces jointes), `backups\` (sauvegardes), `exports\`, `logs\`, `config\`.

## Organiser les projets
**Mes projets** : « Nouveau dossier » / « Nouveau projet ». Chaque dossier est un groupe repliable (état mémorisé).
- Créer un projet dans un dossier : bouton **« Projet ici »**.
- Ranger un projet : glissez-le sur un dossier, ou « Déplacer vers » sous sa carte.
- Dossier : ↑ ↓ pour l'ordre, menu « ⋯ » (ou clic droit) pour renommer / supprimer.
- **Supprimer un dossier ne supprime jamais ses projets** : ils passent dans « Sans dossier ».

## Projet actif
Le sélecteur en haut à gauche filtre toutes les rubriques (jamais les données). « Tous les projets » et « Sans projet (À trier) » sont distincts. Les Archives ont leur propre filtre.

## Pièces jointes
Sur un projet, une observation, une tâche ou un événement : **« Ajouter un fichier »**. Images, PDF, Word/Excel/PowerPoint, textes, journaux, ZIP… (100 Mo max). Les fichiers sont **copiés** dans FILORBE ; le bouclier vérifie l'intégrité (SHA-256). Les exécutables et scripts sont refusés ; les archives ne sont jamais ouvertes automatiquement. Supprimer = corbeille (restaurable).

## Assistant IA (Claude Code)
**Assistant IA** → cochez « Autoriser l'accès MCP » → **« Connecter Claude Code »** → copiez la commande affichée (le jeton n'est montré qu'une fois) et collez-la dans un terminal. Node.js 20+ est requis.
- Claude peut **lire** (projets, observations, tâches, agenda, recherche) et **proposer** (observation, décision, tâche, clôture de tâche, mise à jour de projet, événement).
- **Rien n'est jamais modifié sans votre clic** : les propositions arrivent dans « À valider » (avant/après, justification, « Modifier puis accepter », « Refuser »).
- Aucun outil ne supprime quoi que ce soit.
- Réglage **« Accès IA » par projet** : Aucun (invisible) / Lecture / Lecture + propositions.
- Pour retrouver votre historique : demandez à Claude de clôturer sa session (invite `session_report`) puis validez ses propositions.

## Rappels et notifications
**Paramètres → Rappels** : délai (10 min…1 jour), résumé quotidien, bouton de test. Fonctionne fenêtre réduite, tant que l'application est ouverte. Le démarrage avec Windows est **facultatif** (désactivé par défaut).

## Sauvegarde et restauration
- **Automatique** chaque jour (heure réglable) et **avant toute migration**. Les 14 dernières sauvegardes automatiques sont conservées. Elles embarquent aussi les pièces jointes.
- **Manuelle** : Paramètres → « Sauvegarder maintenant ». « Vérifier » contrôle l'intégrité.
- **Restaurer** : Paramètres → « Restaurer… » : l'aperçu compare « Maintenant » et « Après restauration » ; tapez `RESTAURER`. L'état courant est sauvegardé automatiquement avant, l'application redémarre.
- **Export portable** : Paramètres → Exports (JSON complet avec pièces jointes, ou Markdown pour Claude Code).

## Mettre à jour l'application
1. Fermez FILORBE. 2. **Sauvegardez** (ou vérifiez qu'une sauvegarde récente existe). 3. Décompressez la nouvelle version dans un autre dossier, **en gardant l'ancien** jusqu'à vérification. 4. Ouvrez-la et contrôlez la date « Version compilée ». Si la base doit être migrée, une sauvegarde « avant migration » est créée automatiquement. Une base plus récente que l'application est refusée (aucune perte).

## Raccourcis
`Ctrl+N` capture rapide · `Ctrl+K` recherche.

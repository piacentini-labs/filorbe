# RAPPORT D'AVANCEMENT GLOBAL – MON ESPACE · Project Desk

État au 13/11/2026. Tout ce qui est marqué « terminé » est intégré, testé et vérifié dans l'application Electron réelle (profil et données jetables).

## 1. Fonctionnalités terminées
- **Dossiers de projets** : créer, renommer, supprimer (sans jamais supprimer de projet → « Sans dossier »), monter/descendre, replier/déplier (mémorisé), créer un projet dans un dossier (« Projet ici »), déplacer (glisser-déposer ou « Déplacer vers »), compteurs, menu « ⋯ » / clic droit, sélecteur « Projet actif » groupé par dossier (dossier jamais sélectionnable, « Tous les projets » ≠ « Sans projet »). Archivage, restauration et corbeille conservent le dossier.
- **Pièces jointes** (projets, observations, tâches, événements) : import par fenêtre native, copie dans `attachments/` (adressage par contenu, dédoublonnage), SHA-256, liste blanche de types + contrôle de signature, plafond 100 Mo, exécutables/scripts/SVG refusés, ouverture contrôlée (archives jamais ouvertes), vérification d'intégrité, fichier manquant signalé, corbeille/restauration/purge avec suppression des fichiers orphelins, inclus dans sauvegardes et restaurations.
- **Assistant IA / MCP** : serveur MCP stdio sans dépendance (`mcp/mcp-server.cjs`), pont par pipe nommé local, jetons hachés affichés une seule fois, portées read/propose, permission **par projet** (Aucun/Lecture/Propositions), « À trier » masqué par défaut, quotas, journal des appels sans contenu libre, révocation immédiate, interrupteur général (désactivé par défaut). 10 outils de lecture, 7 de proposition, 2 invites (`session_report`, `project_briefing`). **Aucun outil de suppression.** Page Assistant IA : file « À valider » avec avant/après, justification, « Modifier puis accepter », « Refuser », détection de conflit, historique, connexion guidée avec commande prête à copier.
- **Rappels et notifications Windows** : tâches avec heure, événements, tâches en retard, résumé quotidien, délai personnalisable, bouton de test, aucune répétition (mémoire des rappels), démarrage Windows **facultatif** (désactivé par défaut).
- **Sauvegardes / restauration** : aperçu comparatif « Maintenant / Après restauration » avant restauration (en plus de la phrase `RESTAURER`), pièces jointes sauvegardées et restaurées.
- **Exports** : JSON complet portable (dossiers, projets, observations, tâches, événements, historique, pièces jointes copiées, manifeste SHA-256), Markdown pour Claude Code de plusieurs projets, sélection de projets. La corbeille n'est jamais exportée.
- **Archives** : filtre indépendant conservé ; **version compilée** affichée (barre latérale et Paramètres).
- Documentation : `GUIDE_UTILISATEUR.md` (lancement, dossiers, pièces jointes, Claude, rappels, sauvegarde/restauration, mise à jour).

## 2. Partiellement terminé
- **Rappels** : fonctionnent application ouverte (réduite comprise) ; **pas d'icône de zone de notification** : fermer la fenêtre quitte l'application, donc plus de rappels.
- **MCP** : propositions d'événements limitées à la **création** (pas de déplacement/modification d'événement) ; pas de ressources MCP (`monespace://…`) ; pas de ressources de pièces jointes (métadonnées non exposées à Claude). Exemple de configuration vérifié avec un client MCP simulé et le vrai serveur ; **non testé avec Claude Code lui-même**.
- **Pièces jointes** : pas d'aperçu intégré des images (ouverture par l'application par défaut) ; pas de glisser-déposer de fichiers (sélecteur de fichiers uniquement).
- **Export** : pas de périmètre « période » en groupé ; export d'un seul projet = fonction existante de la fiche.
- **Stabilisation V1** : vérifiée par les tests automatisés et captures (thèmes clair/sombre, fenêtre étroite sans défilement horizontal).

## 3. Non commencé
Google Calendar, synchronisation, signature numérique, mises à jour automatiques, chiffrement complémentaire, récurrence, raccourcis personnalisables, multilingue. Sauvegarde externe/chiffrée.

## 4. Corrections apportées
- Boucle infinie de rafraîchissement (canal `mcp:get-state` classé comme écriture) → corrigée + test de non-régression sur la classification de **tous** les canaux.
- Fuite : le titre d'un élément en corbeille pouvait apparaître dans l'historique exporté ou lu par MCP → filtré.
- Version de schéma attendue calculée automatiquement depuis les migrations.

## 5. Tests réussis
- **Unitaires/intégration : 58/58** (7 fichiers : base/migrations/corbeille/recherche/sauvegarde, dossiers, pièces jointes, MCP via serveur réel + pont, rappels, exports, classification IPC).
- **Validation Electron réelle : 172 réussis, 0 échoué** (rapport `RAPPORT_VALIDATION_V1.md`), 11 sections : saisie par clics, persistance, kill -9, corbeille, sauvegardes/restaurations, lanceur `.bat`, sécurité, projet actif/Archives, **dossiers** (dont restauration), **pièces jointes** (dont fichier perdu puis restauré), **MCP réel ↔ application**. Audit de base (intégrité, clés étrangères, doublons, FTS) après chaque section.
- TypeScript sans erreur. Migration testée sur une copie d'une base v1.

## 6. Tests échoués
Aucun dans l'état final. (Pendant la session : boucle de rafraîchissement, fuite d'historique, deux attentes de version de schéma et un seuil de test — tous corrigés.)

## 7. Problèmes restant / à vérifier
- Un installeur ou un exécutable non signé peut être bloqué par Windows : lancement possible via `Lancer MON ESPACE.bat`.
- Notifications Windows : à confirmer visuellement (bouton « Tester une notification »).
- Connexion réelle de **Claude Code** à valider (commande fournie par l'application).
- Procédure `docs/PROCEDURE_TEST_V1.md` non étendue aux nouvelles sections (dossiers, pièces jointes, Assistant).

## 8. Fichiers modifiés / créés (principaux)
- Base : `src/main/database/db.ts`, migrations `0002_folders.sql`, `0003_mcp.sql`, `0004_reminders.sql`.
- Services : `folders.ts`, `attachments.ts`, `mcp.ts`, `proposals.ts`, `reminders.ts` (nouveaux) ; `projects.ts`, `settings.ts`, `backup.ts`, `exporter.ts`, `activity.ts` (modifiés). `src/main/mcp/bridge.ts`, `mcp/mcp-server.cjs`.
- IPC : `shared/channels.ts`, `contract.ts`, `schemas.ts`, `dto.ts`, `ipc/registry.ts`, `main/index.ts`.
- Interface : `pages/Projects.tsx`, `Assistant.tsx` (nouveau), `Settings.tsx`, `Archives.tsx`, `App.tsx`, `components/folders.tsx`, `Attachments.tsx`, `forms.tsx`, `entities.tsx`, `scope.tsx`, `services/api.ts`.
- Tests : `tests/integration/{folders,attachments,mcp,reminders,exports,ipc}.test.ts`, `tests/validation/run.mjs` (sections 9–11).

## 9. Migrations
`0002_folders` (table `folders`, `projects.folder_id` ON DELETE SET NULL), `0003_mcp` (clients, propositions, journal d'appels), `0004_reminders` (mémoire des rappels). Une base en v1 est migrée en v4 au lancement suivant, **après une sauvegarde automatique « avant migration »** ; une base plus récente que l'application serait refusée.

## 10. Sauvegardes réalisées
Tous les tests ont utilisé des dossiers/profils jetables ; la sauvegarde pré-migration sera créée au premier lancement.

## 11. Version compilée
Compilation du **13/11/2026** (affichée en bas à gauche : « Version compilée le 13/11/2026 » ; version 0.1.0, schéma v4, Electron 45.3.1).

## 12. Lanceur
`Lancer MON ESPACE.bat`, à la racine du projet (fermez d'abord toute fenêtre MON ESPACE ouverte : elle tourne sur l'ancienne version).

## 13. Reprendre le travail
1. Lancer le `.bat`, vérifier la date de version, parcourir : Mes projets (dossiers), une pièce jointe, Assistant IA, Paramètres (rappels, exports).
2. Recompiler : `npm run build` ; tests : `npx vitest run` ; validation réelle : `Valider MON ESPACE.bat`.
3. Prochaines priorités suggérées : icône de zone de notification (rappels fenêtre fermée), aperçu d'images, extension MCP (événements, ressources), disposition de l'Agenda, puis Google Calendar (facultatif).

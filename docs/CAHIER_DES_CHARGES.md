# MON ESPACE – PROJECT DESK
## Cahier des charges fonctionnel et technique

**Version :** 1.0  
**Date :** 12 novembre 2026  
**Plateforme cible :** Windows 11  
**Type :** Application personnelle locale  
**Statut :** Spécifications initiales – à analyser et valider avant développement

---

# 1. PRÉSENTATION DU PROJET

## 1.1. Objectif

MON ESPACE – Project Desk est une application personnelle de gestion et d'organisation destinée à centraliser les projets, les notes, les observations, les tâches, les événements et les informations de travail de son utilisateur.

L'application doit constituer un véritable centre de pilotage personnel.

Elle doit permettre à l'utilisateur de suivre facilement l'avancement de ses projets, de conserver un historique précis de ses activités et de retrouver rapidement les informations nécessaires.

Elle doit également permettre une collaboration avec des assistants IA, notamment Claude Code.

## 1.2. Besoins principaux

L'application doit permettre de :

1. Créer et gérer plusieurs projets indépendants.
2. Disposer d'un espace de notes pour chaque projet.
3. Conserver un historique chronologique des observations.
4. Ajouter rapidement des notes sans nécessairement les rattacher à un projet.
5. Transformer une observation en tâche.
6. Organiser les tâches dans un agenda.
7. Consulter les activités passées et futures.
8. Retrouver les informations grâce à une recherche globale.
9. Exporter les informations d'un projet pour les transmettre à Claude.
10. Permettre à Claude Code d'accéder aux données autorisées par un serveur MCP local.
11. Synchroniser éventuellement l'agenda avec Google Calendar.
12. Conserver les données sur l'ordinateur.

## 1.3. Principes fondamentaux

- Application locale et autonome.
- Fonctionnement sans connexion Internet pour les fonctionnalités principales.
- Aucune obligation d'utiliser un service cloud.
- Pas d'abonnement obligatoire.
- Conservation des données sur l'ordinateur.
- Sauvegardes automatiques.
- Interface simple et rapide.
- Possibilité d'évolution sans devoir reconstruire l'application.
- Validation humaine des modifications importantes proposées par l'IA.

# 2. ENVIRONNEMENT TECHNIQUE ENVISAGÉ

Les technologies envisagées sont :

| Composant | Technologie |
|---|---|
| Application de bureau | Electron |
| Langage principal | TypeScript |
| Runtime | Node.js 24 |
| Interface | React |
| Style | Tailwind CSS |
| Base de données | SQLite |
| Agenda | FullCalendar ou solution équivalente |
| Édition des notes | Markdown |
| Communication IA | MCP |
| Synchronisation externe | Google Calendar API |
| Installation Windows | Electron Builder |

Ces choix constituent une orientation initiale. L'architecte doit les examiner et signaler toute incompatibilité ou alternative techniquement préférable.

Les versions exactes des dépendances devront être vérifiées au moment de l'initialisation du projet.

# 3. ORGANISATION GÉNÉRALE DE L'INTERFACE

L'application doit posséder une interface permanente composée de trois zones.

## 3.1. Navigation latérale gauche

Menu principal :

- Tableau de bord
- Capture rapide
- Mes projets
- Agenda
- Mes tâches
- Carnet de bord
- Archives
- Assistant IA
- Paramètres

La navigation doit rester accessible depuis toutes les pages.

## 3.2. Zone centrale

Elle affiche le contenu de la rubrique sélectionnée.

## 3.3. Panneau contextuel droit

Il permet de consulter les informations détaillées d'un élément sans devoir changer constamment de page.

Exemples :

- Détails d'un projet.
- Observation sélectionnée.
- Description d'une tâche.
- Informations d'un événement.
- Proposition de Claude.

Ce panneau doit pouvoir être masqué ou réaffiché.

# 4. GESTION DES PROJETS

## 4.1. Création

L'utilisateur doit pouvoir créer un projet avec les champs suivants :

- Nom.
- Description.
- Catégorie.
- Date de création automatique.
- Priorité.
- Statut.
- Couleur ou icône facultative.
- Notes générales.

## 4.2. Statuts

Les statuts proposés sont :

- Idée.
- À démarrer.
- En cours.
- En attente.
- En difficulté.
- Terminé.
- Archivé.

## 4.3. Fiche individuelle

Chaque projet doit posséder une page regroupant :

- Présentation.
- Informations générales.
- Carnet de bord.
- Notes.
- Tâches.
- Événements.
- Documents associés.
- Historique.
- État d'avancement.

## 4.4. Actions

L'utilisateur doit pouvoir :

- Modifier un projet.
- Changer son statut.
- Le mettre en attente.
- Le terminer.
- L'archiver.
- Le restaurer.
- Le supprimer après confirmation.

L'archivage ne doit jamais supprimer les observations ni l'historique.

# 5. CARNET DE BORD ET OBSERVATIONS

Cette fonctionnalité constitue un élément central de l'application.

Chaque projet doit disposer d'un carnet de bord chronologique.

## 5.1. Création d'une observation

Une observation contient :

- Identifiant unique.
- Projet associé, facultatif.
- Titre.
- Contenu.
- Date et heure de création.
- Date de dernière modification.
- Catégorie.
- Statut.
- Pièces jointes éventuelles.
- Tags facultatifs.

## 5.2. Catégories d'observations

- Avancement.
- Problème rencontré.
- Décision prise.
- Idée.
- Test effectué.
- Résultat obtenu.
- Information importante.
- Modification réalisée.
- Autre.

## 5.3. Historique

Les observations doivent être affichées par ordre chronologique.

L'utilisateur doit pouvoir :

- Consulter les observations anciennes.
- Filtrer par date.
- Filtrer par catégorie.
- Rechercher un mot.
- Modifier une observation.
- Marquer un problème comme résolu.
- Associer une observation à une tâche.

La date de création doit être conservée même lorsqu'une observation est modifiée.

Les modifications importantes doivent pouvoir être retrouvées dans l'historique d'activité.

# 6. CAPTURE RAPIDE

Une fonction de capture rapide doit être accessible depuis toutes les pages.

Elle sert à enregistrer immédiatement une information sans interrompre le travail.

## 6.1. Champs

- Titre.
- Contenu.
- Projet facultatif.
- Catégorie facultative.
- Date automatique.
- Tags facultatifs.

## 6.2. Fonctionnement

L'utilisateur peut :

- Ajouter une note.
- Laisser la note sans projet.
- La rattacher ultérieurement à un projet.
- La transformer en tâche.
- Ajouter une échéance.
- Ajouter une pièce jointe.

Les notes non classées doivent être accessibles dans une rubrique « À trier ».

Prévoir un raccourci clavier pour ouvrir la capture rapide lorsque l'application est active.

# 7. GESTION DES TÂCHES

Les tâches doivent être indépendantes des notes et des événements, tout en pouvant leur être associées.

## 7.1. Champs

- Identifiant.
- Titre.
- Description.
- Projet associé facultatif.
- Priorité.
- Statut.
- Date de création.
- Date de début facultative.
- Échéance facultative.
- Date de réalisation.
- Origine de la tâche.

## 7.2. Statuts

- À faire.
- En cours.
- En attente.
- Terminée.
- Annulée.

## 7.3. Priorités

- Basse.
- Normale.
- Haute.
- Urgente.

## 7.4. Vues

- Toutes les tâches.
- Aujourd'hui.
- Cette semaine.
- En retard.
- En attente.
- Sans échéance.
- Terminées.

## 7.5. Transformation

Une observation doit pouvoir être transformée en tâche sans perdre l'observation originale.

Une tâche terminée doit rester consultable dans l'historique.

# 8. AGENDA LOCAL

L'application doit disposer de son propre agenda.

Cet agenda doit fonctionner sans Internet.

## 8.1. Affichages

- Vue journalière.
- Vue hebdomadaire.
- Vue mensuelle.

## 8.2. Événements

Chaque événement possède :

- Identifiant.
- Titre.
- Description.
- Date.
- Heure de début.
- Heure de fin.
- Projet associé facultatif.
- Tâche associée facultative.
- Origine.
- Statut.
- Identifiant Google éventuel.

Prévoir les événements sur toute la journée.

## 8.3. Fonctionnalités

- Créer un événement.
- Modifier un événement.
- Déplacer un événement.
- Supprimer un événement.
- Associer un événement à un projet.
- Transformer une tâche en événement planifié.
- Afficher les tâches non planifiées.
- Filtrer par projet.
- Consulter les événements passés.

## 8.4. Règle de contrôle

Aucune modification importante de l'agenda proposée par Claude ne doit être appliquée sans validation de l'utilisateur.

# 9. SYNCHRONISATION GOOGLE CALENDAR

La synchronisation Google est facultative.

L'application doit rester totalement utilisable sans compte Google.

## 9.1. Fonctionnalités envisagées

- Connexion OAuth 2.0.
- Importation des événements.
- Exportation des événements locaux.
- Synchronisation bidirectionnelle.
- Synchronisation manuelle.
- Synchronisation automatique configurable.
- Déconnexion du compte.
- Historique des synchronisations.

## 9.2. Gestion des conflits

Si un événement est modifié simultanément dans Google et dans MON ESPACE, l'application doit détecter le conflit.

Elle doit présenter les deux versions et demander à l'utilisateur laquelle conserver.

Aucune modification ne doit être écrasée silencieusement.

Les événements Google non modifiables doivent pouvoir être consultés sans altération.

Les événements locaux doivent rester disponibles si Google est inaccessible.

## 9.3. Sécurité

- Utilisation des autorisations OAuth minimales.
- Stockage sécurisé des jetons.
- Aucune exposition des secrets dans l'interface.
- Possibilité de révoquer la connexion.
- Journalisation des synchronisations.

# 10. INTÉGRATION AVEC CLAUDE

L'intégration avec Claude constitue une fonctionnalité importante.

Deux méthodes doivent être prévues.

## 10.1. Méthode A : export de projets

L'utilisateur doit pouvoir exporter un projet dans un dossier structuré.

Exemple :

EXPORT_PROJET_ALPHA/

- README.md
- PRESENTATION.md
- ETAT_ACTUEL.md
- HISTORIQUE.md
- PROBLEMES.md
- TACHES.md
- DECISIONS.md
- CONTEXTE_CLAUDE.md
- DOCUMENTS/

Les informations exportées doivent être lisibles par Claude Code.

L'export doit pouvoir être réalisé :

- Pour un projet complet.
- Pour une période donnée.
- Pour une sélection d'observations.
- Pour les tâches ouvertes uniquement.

L'utilisateur doit pouvoir choisir les informations à exporter.

## 10.2. Méthode B : serveur MCP local

Un serveur MCP local doit permettre à Claude Code d'accéder aux informations autorisées.

### Opérations de lecture envisagées

- Lister les projets.
- Lire une fiche projet.
- Lire les observations.
- Consulter l'historique.
- Lister les tâches.
- Consulter l'agenda.
- Rechercher des informations.
- Consulter les propositions en attente.

### Opérations d'écriture envisagées

- Proposer une observation.
- Proposer une tâche.
- Proposer une modification de projet.
- Proposer une modification d'agenda.
- Enregistrer une décision après validation.

### Règle fondamentale

Claude ne doit pas disposer d'un accès SQL libre à la base.

Il doit utiliser des opérations métier limitées et contrôlées.

Les opérations de lecture peuvent être autorisées selon la configuration.

Les opérations de modification doivent être présentées à l'utilisateur pour validation.

Les suppressions doivent demander une confirmation explicite.

## 10.3. Propositions IA

Les propositions doivent être enregistrées dans une file d'attente.

Chaque proposition contient :

- Identifiant.
- Origine.
- Type d'opération.
- Élément concerné.
- Contenu proposé.
- Date de création.
- Statut de validation.

Statuts :

- En attente.
- Acceptée.
- Refusée.
- Annulée.
- Appliquée.
- En erreur.

L'utilisateur doit pouvoir modifier une proposition avant de l'accepter.

## 10.4. Exemple d'utilisation

L'utilisateur travaille sur un projet fictif, « Projet Alpha ».

Il rencontre un problème.

Il ajoute une observation dans MON ESPACE.

Il transmet ensuite le contexte à Claude Code.

Claude examine le projet et effectue les travaux demandés.

À la fin, Claude peut proposer :

- Une observation décrivant les modifications réalisées.
- Les problèmes résolus.
- Les problèmes restants.
- Une nouvelle tâche.
- Une mise à jour du statut du projet.

L'utilisateur valide les informations avant leur enregistrement définitif.

# 11. TABLEAU DE BORD

Le tableau de bord doit afficher :

- Projets actifs.
- Projets en difficulté.
- Tâches du jour.
- Tâches en retard.
- Prochaines échéances.
- Dernières observations.
- Activités récentes.
- Tâches sans date.
- Accès rapide à la capture.

Les informations doivent être actualisées à partir de la base locale.

# 12. RECHERCHE GLOBALE

Une recherche accessible depuis toutes les pages doit permettre de retrouver :

- Projets.
- Notes.
- Observations.
- Tâches.
- Événements.
- Descriptions.
- Tags.

La recherche doit proposer des filtres par catégorie et par date.

Une recherche plein texte SQLite FTS5 est envisagée.

# 13. PIÈCES JOINTES

L'utilisateur doit pouvoir joindre :

- Images.
- Captures d'écran.
- PDF.
- Documents Word.
- Fichiers texte.
- Archives ZIP.
- Journaux techniques.

Les fichiers doivent être stockés localement.

La base de données doit conserver leurs métadonnées et leurs chemins relatifs.

Prévoir :

- Nom du fichier.
- Type MIME.
- Taille.
- Date d'ajout.
- Élément associé.
- Empreinte de contrôle facultative.

Les chemins doivent être validés pour empêcher les accès arbitraires au système de fichiers.

# 14. APPARENCE ET PERSONNALISATION

Deux thèmes doivent être disponibles.

## 14.1. Thème sombre

Interface sombre, lisible et moderne.

## 14.2. Thème clair

Interface claire, avec une bonne hiérarchie visuelle.

## 14.3. Personnalisation

- Changement de thème.
- Mémorisation du thème.
- Largeur de la barre latérale.
- Panneau contextuel rétractable.
- Taille du texte.
- Notifications configurables.
- Raccourcis clavier.

# 15. STOCKAGE ET ORGANISATION DES DONNÉES

Les données doivent être conservées dans un emplacement local propre à l'application.

Emplacement envisagé :

%APPDATA%/MonEspace/

Organisation :

- database/
- attachments/
- backups/
- exports/
- logs/
- config/

La base de données principale sera SQLite.

Les fichiers joints ne doivent pas être intégrés directement dans la base sous forme de gros blobs, sauf justification technique particulière.

Prévoir les migrations versionnées de la base.

Les sauvegardes doivent être cohérentes, y compris lorsque SQLite utilise le mode WAL.

# 16. SAUVEGARDES ET RESTAURATION

Fonctionnalités obligatoires :

- Sauvegarde automatique quotidienne configurable.
- Sauvegarde manuelle.
- Sauvegarde avant migration.
- Conservation de plusieurs versions.
- Vérification de l'intégrité.
- Restauration d'une sauvegarde.
- Export complet des données.

Une restauration doit être précédée d'une confirmation et ne doit pas écraser les données sans avertissement.

# 17. SÉCURITÉ DE L'APPLICATION

L'application doit respecter les bonnes pratiques Electron.

Exigences :

- contextIsolation activé.
- nodeIntegration désactivé.
- Preload limité.
- API IPC explicitement autorisée.
- Validation des entrées.
- Aucun accès arbitraire à la base depuis React.
- Aucun code distant exécuté dans le renderer.
- Protection des chemins de fichiers.
- Gestion sécurisée des jetons OAuth.
- Journalisation des opérations sensibles.
- Validation des propositions de l'IA.

Le serveur MCP doit avoir des permissions distinctes pour la lecture et l'écriture.

Il ne doit pas ouvrir de port réseau inutilement.

Préférer un transport local adapté au client MCP, sans exposition sur le réseau local.

# 18. ARCHITECTURE LOGICIELLE ENVISAGÉE

L'application doit être organisée en couches indépendantes.

## 18.1. Processus principal Electron

Responsabilités :

- Cycle de vie de l'application.
- Fenêtres.
- Base SQLite.
- Services métier.
- IPC.
- Sécurité.
- Sauvegardes.

## 18.2. Preload

Responsabilités :

- Exposer uniquement les fonctions autorisées.
- Valider les communications entre le renderer et le processus principal.

## 18.3. Renderer React

Responsabilités :

- Interface.
- Navigation.
- Composants.
- Pages.
- Formulaires.
- Affichage des données.
- Gestion de l'état visuel.

## 18.4. Services métier

Modules prévus :

- ProjectsService.
- NotesService.
- TasksService.
- CalendarService.
- SearchService.
- AttachmentService.
- BackupService.
- ExportService.
- SyncService.
- AIProposalService.

## 18.5. Serveur MCP

Module indépendant utilisant les services métier autorisés.

Il ne doit pas contourner les validations de sécurité de l'application.

# 19. MODÈLE DE DONNÉES ENVISAGÉ

Les entités principales sont :

| Entité | Description |
|---|---|
| projects | Projets |
| notes | Notes et observations |
| tasks | Tâches |
| events | Événements |
| attachments | Pièces jointes |
| categories | Catégories |
| tags | Étiquettes |
| activity_log | Historique |
| sync_accounts | Comptes Google |
| sync_mappings | Correspondances externes |
| ai_proposals | Propositions IA |
| settings | Paramètres |

Toutes les entités principales doivent disposer d'identifiants uniques et de dates de création et de modification.

Les relations doivent être documentées.

Prévoir des contraintes d'intégrité et des index adaptés.

L'architecte doit déterminer le schéma SQL définitif, les cardinalités, les clés étrangères et les stratégies de suppression.

# 20. TESTS ET QUALITÉ

Chaque module doit être testé.

## Tests fonctionnels

- Création de projet.
- Modification de projet.
- Archivage.
- Création de note.
- Modification de note.
- Création de tâche.
- Clôture d'une tâche.
- Création d'événement.
- Recherche.
- Export.
- Sauvegarde.
- Restauration.

## Tests de sécurité

- Permissions IPC.
- Isolation du renderer.
- Validation des entrées.
- Accès fichiers.
- Permissions MCP.
- Protection des jetons.

## Tests d'intégration

- SQLite.
- Services métier.
- Export.
- MCP.
- Google Calendar.
- Synchronisation.
- Gestion des conflits.

## Tests de robustesse

- Fermeture brutale.
- Redémarrage.
- Absence de connexion Internet.
- Base volumineuse.
- Fichier joint manquant.
- Sauvegarde interrompue.
- Conflit de synchronisation.

# 21. PHASAGE DU DÉVELOPPEMENT

Le développement doit être progressif.

## Phase 1 – Fondation technique

- Initialisation Electron.
- React.
- TypeScript.
- Configuration.
- Base SQLite.
- Migrations.
- IPC sécurisé.
- Navigation.
- Thèmes clair et sombre.

## Phase 2 – Projets et carnet de bord

- Gestion des projets.
- Fiches.
- Notes.
- Observations.
- Historique.
- Capture rapide.
- Pièces jointes.

## Phase 3 – Tâches et agenda

- Gestion des tâches.
- Calendrier local.
- Vues journalière, hebdomadaire et mensuelle.
- Priorités.
- Échéances.
- Rappels.

## Phase 4 – Recherche et exports

- Recherche globale.
- Filtres.
- Export Markdown.
- Export JSON.
- Dossiers de contexte pour Claude.

## Phase 5 – Intégration MCP

- Serveur MCP local.
- Outils de lecture.
- Propositions d'écriture.
- Validation utilisateur.
- Journalisation.
- Documentation de configuration Claude Code.

## Phase 6 – Google Calendar

- OAuth.
- Importation.
- Exportation.
- Synchronisation.
- Gestion des conflits.
- Tests.

## Phase 7 – Finalisation

- Audit de sécurité.
- Tests complets.
- Sauvegardes.
- Restauration.
- Documentation.
- Installation Windows.
- Vérification de la distribution.

Aucune phase ne doit être considérée comme terminée sans validation des tests correspondants.

# 22. CRITÈRES DE VALIDATION

La version finale devra satisfaire les exigences suivantes :

- L'application fonctionne sous Windows 11.
- Elle fonctionne sans Internet pour les fonctions locales.
- Les projets peuvent être créés et archivés.
- Chaque projet dispose d'un carnet de bord.
- Les notes sont datées.
- Les tâches sont indépendantes des observations.
- L'agenda local est fonctionnel.
- La recherche retrouve les informations.
- Les pièces jointes sont accessibles.
- Les thèmes sont mémorisés.
- Les sauvegardes peuvent être restaurées.
- Les exports sont lisibles par Claude.
- Le serveur MCP respecte les permissions.
- Les modifications IA sont contrôlées.
- Google Calendar peut être désactivé.
- Les conflits de synchronisation sont détectés.
- L'application peut être installée et désinstallée proprement.

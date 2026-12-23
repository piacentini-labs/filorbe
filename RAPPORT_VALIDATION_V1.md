# Rapport de validation automatique — MON ESPACE V1

Date : 13/11/2026 · Durée : 218 s · Application réelle (Electron), données jetables (le vrai dossier de données n'est pas touché).

**Résultat : 172 réussis · 0 échoués · 172 contrôles**

## 1. Démarrage et saisie via l'interface (clics réels)

- ✅ l'application démarre et affiche le tableau de bord
- ✅ dossiers de données créés (database, backups, exports, logs)
- ✅ thème par défaut suit le système (classe dark cohérente)
- ✅ capture rapide sans projet → rubrique « À trier »
- ✅ étiquettes enregistrées
- ✅ projet créé via le formulaire
- ✅ le projet apparaît dans la liste
- ✅ « À trier » liste la capture
- ✅ note rattachée au projet, catégorie posée, date de création conservée
- ✅ « À trier » est vide ensuite
- ✅ tâche créée avec échéance aujourd'hui → vue « Aujourd'hui »
- ✅ clôture d'une tâche (case à cocher) : statut terminée + date de réalisation
- ✅ la tâche terminée reste consultable (vue Terminées)
- ✅ observation → tâche : l'observation est intacte et liée
- ✅ événement créé via l'agenda
- ✅ calendrier rendu (FullCalendar)
- ✅ événement « toute la journée » : fin exclusive (lendemain)
- ✅ recherche globale trouve l'observation (barre du haut)
- ✅ recherche insensible aux accents (« idee » trouve « Idée »)
- ✅ thème sombre appliqué immédiatement
- ✅ export pour Claude : dossier et 9 fichiers
- ✅ export : observation présente, titres rétrogradés, identifiant tracé
- ✅ archivage d'un projet : ses notes restent intactes
- ✅ instantané de référence pris

## 2. Persistance après fermeture et redémarrage

- ✅ base saine après fermeture (integrity, clés étrangères, index de recherche cohérent)
- ✅ auto_vacuum incrémental actif
- ✅ toutes les données identiques après redémarrage (ids, titres, dates, versions)
- ✅ aucune perte ni duplication (mêmes effectifs)
- ✅ thème mémorisé (sombre) et appliqué dès le démarrage
- ✅ taille de texte mémorisée
- ✅ la corbeille a survécu au redémarrage
- ✅ recherche fonctionne après redémarrage
- ✅ aucun jeton de purge ne survit au redémarrage

## 3. Fermeture brutale (arrêt forcé du processus)

- ✅ données validées avant l'arrêt forcé toutes présentes
- ✅ note et projet créés juste avant le crash retrouvés
- ✅ base saine après arrêt brutal (integrity, FK, doublons, FTS)

## 4. Suppressions et restaurations (corbeille)

- ✅ boîte de confirmation propose les deux modes
- ✅ projet et contenu disparaissent des listes
- ✅ notes du projet introuvables à la recherche
- ✅ bouton « Annuler » proposé
- ✅ « Annuler » restaure tout à l'identique (sans perte ni doublon)
- ✅ recherche retrouve de nouveau les éléments
- ✅ page Archives → Corbeille liste le projet avec son contenu
- ✅ restauration depuis la corbeille identique (mêmes ids, titres, dates, rattachements)
- ✅ contenu du projet de nouveau lié au projet
- ✅ mode « garder le contenu » : toutes les notes du projet passent dans « À trier »
- ✅ projet restauré ; le contenu détaché reste détaché (pas de doublon)
- ✅ la note mise en corbeille avant les redémarrages y est toujours
- ✅ purge : aperçu irréversible + rappel sur les sauvegardes
- ✅ bouton de purge désactivé tant que la phrase n'est pas saisie
- ✅ phrase en minuscules refusée
- ✅ purge effectuée : la corbeille perd cet élément
- ✅ l'élément purgé est introuvable
- ✅ historique des opérations conservé après purge (trashed + purged)

## 5. Sauvegardes et restaurations

- ✅ sauvegarde manuelle créée et vérifiée (hash, intégrité, clés étrangères)
- ✅ fichiers de sauvegarde présents sur disque
- ✅ l'état a bien changé depuis la sauvegarde
- ✅ restauration refusée sans jeton valide
- ✅ restauration refusée sans la phrase RESTAURER
- ✅ préparation de restauration : jeton + avertissement d'écrasement
- ✅ après restauration : état identique à celui de la sauvegarde (rien de plus, rien de moins)
- ✅ les données créées après la sauvegarde ont disparu
- ✅ une sauvegarde de l'état précédent a été créée automatiquement avant l'écrasement
- ✅ jeton de restauration non rejouable
- ✅ retour arrière possible (la sauvegarde pré-restauration redonne l'état d'avant)
- ✅ sauvegarde altérée détectée (vérification en échec)
- ✅ restauration d'une sauvegarde altérée refusée
- ✅ identifiant de sauvegarde piégé (../) refusé
- ✅ base saine après restaurations successives
- ✅ sauvegarde automatique quotidienne déclenchée à l'heure réglée
- ✅ sauvegarde automatique valide

## 6. Lancement depuis « Lancer MON ESPACE.bat »

- ✅ le lanceur .bat ouvre MON ESPACE (fenêtre et interface chargées)
- ✅ le lanceur fonctionne depuis le dossier du projet (chemin avec espaces et tiret long)
- ✅ données saisies via le lanceur conservées après fermeture/relance
- ✅ les fichiers du lanceur existent (.bat de lancement et de validation)

## 7. Isolation et sécurité observables

- ✅ renderer sans Node ni IPC brut, API figée
- ✅ aucune requête réseau possible depuis l'interface
- ✅ champs inconnus refusés (validation stricte)
- ✅ injection SQL/FTS inoffensive
- ✅ script injecté refusé par la politique de sécurité (CSP)

## 8. Projet actif : navigation cohérente (sélecteur permanent)

- ✅ le sélecteur « Projet actif » est présent en haut de la barre latérale
- ✅ trois sortes de choix : Tous les projets, Sans projet (À trier), projets
- ✅ « Tous les projets » : les 3 tâches sont visibles
- ✅ projet Alpha : seulement ses tâches (Mes tâches)
- ✅ bandeau « Tâches : Alpha » affiché
- ✅ passage direct Alpha → Beta sans repasser par Mes projets
- ✅ « Sans projet (À trier) » ≠ « Tous les projets » : seulement la tâche sans projet
- ✅ Carnet de bord en « Sans projet » = À trier : la note libre est là, pas les observations de projet
- ✅ Carnet de bord filtré sur Alpha (changement depuis la page elle-même)
- ✅ Carnet de bord général : observations de tous les projets
- ✅ Agenda filtré sur Alpha
- ✅ Agenda général : les deux événements
- ✅ flèches du calendrier : police d'icônes chargée (plus de carrés vides)
- ✅ Tableau de bord reste général malgré un projet actif
- ✅ Archives : menu « Filtrer par projet » visible, grisé sur « Projets archivés » (liste générale)
- ✅ Notes archivées : menu actif, « Tous les projets » par défaut malgré le projet actif Alpha
- ✅ filtre « Tous les projets » : les notes archivées de tous les projets et sans projet
- ✅ filtre « Beta » : seulement ses notes archivées
- ✅ changer le filtre des Archives ne modifie PAS le projet actif de la barre latérale
- ✅ filtre « Sans projet (À trier) » : seulement les notes archivées sans projet
- ✅ le filtre est conservé en passant à l'onglet Tâches terminées
- ✅ Tâches terminées, « Tous les projets » : les trois tâches terminées
- ✅ Corbeille : menu grisé, annoncée générale
- ✅ à chaque nouvelle ouverture des Archives : retour à « Tous les projets »
- ✅ Mes projets : liste complète malgré le projet actif (Beta visible)
- ✅ cliquer un projet l'ouvre et en fait le projet actif
- ✅ depuis une fiche projet, le sélecteur change de fiche directement
- ✅ « Tous les projets » depuis une fiche ramène à la liste des projets
- ✅ panneau de droite absent tant que rien n'est sélectionné
- ✅ sélectionner un élément ouvre le panneau avec ses détails
- ✅ changer de rubrique masque le panneau (plus de projet « fantôme »)
- ✅ capture rapide : le projet actif est présélectionné
- ✅ capture rapide : explication de « À trier » affichée
- ✅ capture rapide sans projet actif : « Aucun » par défaut
- ✅ capture sans projet : message « Capturé dans À trier » avec lien Voir
- ✅ « Voir » ouvre À trier (projet actif = Sans projet) avec la note
- ✅ badge « À trier » sur Carnet de bord
- ✅ changer de projet actif n'a modifié, déplacé ni supprimé aucune donnée
- ✅ le projet actif est mémorisé après redémarrage (Beta)
- ✅ et les rubriques restent filtrées sur Beta
- ✅ projet actif mis à la corbeille → retour automatique à « Tous les projets »
- ✅ base saine après les tests de navigation

## 9. Dossiers de projets

- ✅ Mes projets : boutons « Nouveau dossier » et « Nouveau projet » visibles
- ✅ deux dossiers créés par l'interface, dans l'ordre
- ✅ doublon de nom refusé (casse ignorée)
- ✅ la page affiche les groupes distincts + « Sans dossier »
- ✅ « Projet ici » crée le projet directement dans le dossier
- ✅ un projet sans dossier apparaît dans « Sans dossier »
- ✅ glisser-déposer : le projet est rangé dans « DOSSIER BETA »
- ✅ sélecteur « Projet actif » groupé par dossier
- ✅ un dossier n'est jamais sélectionnable comme projet (« Tous » et « Sans projet » restent distincts)
- ✅ déplacement vers « Sans dossier »
- ✅ déplacer un dossier vers le bas change l'ordre
- ✅ dossier replié : ses projets ne sont plus affichés
- ✅ l'état replié est mémorisé après redémarrage
- ✅ et l'ordre des dossiers aussi
- ✅ dossier renommé par le menu
- ✅ archiver puis restaurer un projet conserve son dossier
- ✅ la confirmation précise qu'aucun projet n'est supprimé
- ✅ dossier supprimé
- ✅ son projet est conservé dans « Sans dossier »
- ✅ aucun projet, note, tâche ni événement perdu
- ✅ observations et tâches du projet intactes
- ✅ base saine après les opérations sur les dossiers (intégrité, clés étrangères)
- ✅ restauration : le dossier supprimé revient avec son projet rangé dedans
- ✅ base saine après restauration

## 10. Pièces jointes

- ✅ import : image et journal acceptés, exécutable refusé avec message
- ✅ liste : nom, type, taille et empreinte SHA-256
- ✅ fichiers copiés dans le magasin attachments/ (adressage par contenu)
- ✅ vérification d'intégrité : fichier intact
- ✅ mêmes contenus sur une autre observation : aucun doublon de fichier
- ✅ la fiche projet affiche la section Pièces jointes avec les fichiers
- ✅ pièce jointe mise à la corbeille : retirée de la liste, fichier conservé
- ✅ restauration depuis la corbeille
- ✅ la sauvegarde embarque les pièces jointes (copie incrémentale)
- ✅ fichier disparu : signalé « introuvable », jamais réparé silencieusement
- ✅ restauration : le fichier manquant est remis en place depuis la sauvegarde
- ✅ purge : fichier encore utilisé par une autre pièce conservé
- ✅ base saine après les opérations sur les pièces jointes

## 11. Assistant IA et serveur MCP

- ✅ la commande de connexion contient le chemin du serveur MCP et la portée utilisateur
- ✅ accès MCP désactivé par défaut : appel refusé
- ✅ accès activé : le projet est listé (lecture par défaut)
- ✅ projet en lecture seule : proposition refusée
- ✅ propositions créées en attente, aucune donnée modifiée
- ✅ la page Assistant IA affiche les propositions avec avant/après et boutons de décision
- ✅ acceptation dans l'interface : la tâche est terminée
- ✅ refus : aucune observation créée
- ✅ aucun outil de suppression, de purge ou de SQL n'est exposé
- ✅ révocation : effet immédiat
- ✅ jeton inconnu refusé
- ✅ journal des appels renseigné sans contenu libre
- ✅ base saine après les opérations MCP

## Non couvert par l'automatisation (à faire à la main — voir docs/PROCEDURE_TEST_V1.md)

- Glisser-déposer d'une tâche et d'un événement dans le calendrier (geste souris).
- Raccourcis clavier Ctrl+N et Ctrl+K (menu natif Windows).
- Lisibilité et ergonomie visuelles, thème clair, tailles de texte extrêmes.
- Lecture réelle de l'export par Claude Code.
- Lancement par double-clic dans l'Explorateur Windows (l'automatisation lance le .bat via un processus, pas par le shell graphique).
- Redémarrage de l'ordinateur / mise en veille prolongée.

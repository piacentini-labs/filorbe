# MON ESPACE V1 — Procédure de test utilisateur

**But :** vérifier à la main, en une heure environ, que la V1 fait ce qu'elle doit. Chaque test = quelques gestes simples + **résultat attendu**. Cochez ✅ ou ❌ et notez ce qui ne va pas.

**Avant de commencer**
- Ouvrez l'application par **double-clic sur `Lancer MON ESPACE.bat`** (dossier du projet). Une fenêtre noire apparaît une seconde puis disparaît : c'est normal.
- Vos vraies données seront dans `%APPDATA%\MonEspace\`. Pour tester sans risque, vous pouvez faire une sauvegarde d'abord (test F1).
- La colonne **Auto** indique si ce test est aussi vérifié automatiquement par `Valider MON ESPACE.bat` (rapport : `RAPPORT_VALIDATION_V1.md`). Les tests sans « Auto » sont **uniquement manuels**.

---

## A. Lancement et premier écran

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| A1 | Double-clic sur `Lancer MON ESPACE.bat` | La fenêtre MON ESPACE s'ouvre en quelques secondes sur le **Tableau de bord** ; menu à gauche, zone centrale, panneau de détails à droite | ✔ | ☐ |
| A2 | Fermez l'application (croix) puis relancez-la | Elle se rouvre normalement ; une seule fenêtre | ✔ | ☐ |
| A3 | Lancez le `.bat` **deux fois de suite** sans fermer | Pas de seconde fenêtre : la première passe au premier plan | | ☐ |
| A4 | Bouton « masquer le panneau » (icône en haut à droite) | Le panneau de détails disparaît / réapparaît ; l'état est retenu au redémarrage | partiel | ☐ |

## B. Projets

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| B1 | **Mes projets → Nouveau projet** : nom « Test 1 », priorité Haute → Enregistrer | Le projet apparaît dans la liste avec le badge « Haute » ; message « Projet créé » | ✔ | ☐ |
| B2 | Ouvrez le projet ; changez le statut dans la liste déroulante (En cours, En difficulté, Terminé) | Le badge change ; « Terminé » = avancement conservé ; le tableau de bord affiche les projets « en difficulté » | partiel | ☐ |
| B3 | Fiche projet → panneau **Détails → Archiver** | Le projet disparaît de « Mes projets » et apparaît dans **Archives → Projets archivés** ; **ses notes sont intactes** | ✔ | ☐ |
| B4 | Archives → ouvrez le projet archivé → Détails → **Désarchiver** | Il revient avec son statut d'avant | ✔ | ☐ |
| B5 | Fiche projet : onglets Présentation, Carnet de bord, Notes, Tâches, Événements, Historique | Chaque onglet s'affiche ; l'Historique liste vos actions (création, modifications…) | partiel | ☐ |

## C. Carnet de bord, notes, capture rapide

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| C1 | Appuyez sur **Ctrl+N** (ou bouton « Capture rapide ») ; saisissez un titre et un texte ; laissez le projet vide → Enregistrer | « Capturé ». La note est dans **Carnet de bord → À trier** (bouton « À trier ») | ✔ (clic) / ✖ (Ctrl+N) | ☐ |
| C2 | Dans « À trier », cliquez la note → panneau → **Modifier** → choisissez un projet et une catégorie → Enregistrer | La note quitte « À trier » et apparaît dans le carnet du projet ; **la date de création ne change pas** | ✔ | ☐ |
| C3 | Fiche projet → Carnet de bord → **Ajouter une observation** (catégorie « Problème rencontré ») | Elle s'affiche en haut (la plus récente d'abord), avec date et heure | ✔ | ☐ |
| C4 | Panneau de la note → **Marquer résolu** puis **Rouvrir** | Le badge « Résolu » apparaît / disparaît | ✔ (API) | ☐ |
| C5 | Modifiez le texte d'une note (Markdown : `# Titre`, `**gras**`, liste) ; cliquez **Aperçu** | Le rendu est mis en forme ; après enregistrement, « N révision(s) » est indiqué | ✔ | ☐ |
| C6 | Carnet de bord : filtrez par catégorie, par statut, par dates, par mot | La liste se restreint correctement ; « Charger plus ancien » apparaît au-delà de 30 notes | partiel | ☐ |
| C7 | Saisissez des étiquettes « urgent, Idée » | Elles s'affichent en `#urgent #Idée` ; la recherche « idee » retrouve la note | ✔ | ☐ |
| C8 | Panneau de la note → **Archiver** | La note disparaît du carnet, apparaît dans Archives → Notes archivées | ✔ (API) | ☐ |

## D. Tâches

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| D1 | **+ Tâche** (en haut) : titre, projet, échéance **aujourd'hui** | Tâche créée ; elle figure dans les vues « Toutes » et « Aujourd'hui » | ✔ | ☐ |
| D2 | Créez une tâche en retard (échéance d'hier), une sans date, une « en attente » | Vues « En retard », « Sans échéance », « En attente » : chaque tâche est dans la bonne vue et seulement celle-là | partiel | ☐ |
| D3 | Cliquez le cercle à gauche d'une tâche | Elle passe **Terminée** (barrée) ; visible dans la vue « Terminées » et dans Archives → Tâches terminées | ✔ | ☐ |
| D4 | Ouvrez une observation → **Transformer en tâche** | Une tâche apparaît, indiquant « Issue d'une observation » ; **l'observation reste intacte** | ✔ | ☐ |
| D5 | Tâche → Détails → **Planifier** : choisissez date et heure | Un événement apparaît dans l'Agenda ; la tâche affiche « planifiée » et disparaît de la liste « non planifiées » | partiel | ☐ |

## E. Agenda

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| E1 | **Agenda** : boutons Mois / Semaine / Jour, flèches, « Aujourd'hui » | Les trois vues fonctionnent, en français, semaine commençant le lundi | ✔ (rendu) | ☐ |
| E2 | **Nouvel événement** : titre, début, fin | L'événement apparaît à la bonne heure | ✔ | ☐ |
| E3 | Événement « toute la journée » sur un jour férié | Bandeau en haut du jour ; pas de glissement d'un jour | ✔ | ☐ |
| E4 | **Glissez** un événement vers un autre jour/heure | Il se déplace ; après changement de page puis retour, il est resté au nouvel endroit | ✖ manuel | ☐ |
| E5 | **Glissez** une tâche de la colonne « non planifiées » dans le calendrier | Un événement est créé ; la tâche quitte la colonne | ✖ manuel | ☐ |
| E6 | Cliquez-glissez sur une plage vide du calendrier | Le formulaire s'ouvre avec les heures sélectionnées | ✖ manuel | ☐ |
| E7 | Filtre « Tous les projets » → un projet | Seuls ses événements restent | partiel | ☐ |
| E8 | Naviguez vers un mois passé | Les événements passés sont consultables | | ☐ |

## F. Sauvegardes et restauration

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| F1 | **Paramètres → Sauvegarder maintenant** | « Sauvegarde créée et vérifiée » ; une ligne apparaît dans la liste | ✔ | ☐ |
| F2 | Cliquez **Vérifier** sur cette sauvegarde | « Sauvegarde valide » | ✔ | ☐ |
| F3 | Créez un projet « Après sauvegarde ». **Restaurer…** la sauvegarde F1 ; tapez RESTAURER | L'application **redémarre seule** ; « Après sauvegarde » a disparu ; tout le reste est comme au moment de F1 | ✔ | ☐ |
| F4 | Paramètres → liste : une sauvegarde « avant restauration » existe | Oui. La restaurer ramène « Après sauvegarde » | ✔ | ☐ |
| F5 | Tapez autre chose que RESTAURER | Le bouton reste grisé | ✔ (API) | ☐ |
| F6 | Cochez la sauvegarde automatique, réglez l'heure à **2 minutes avant maintenant**, redémarrez, attendez 30 s | Une sauvegarde « auto » apparaît | ✔ | ☐ |
| F7 | Dossier `%APPDATA%\MonEspace\backups` : une sauvegarde = un dossier horodaté contenant `monespace.db` et `manifest.json` | Oui | ✔ | ☐ |

## G. Corbeille : suppression et restauration

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| G1 | Panneau d'une **note** → **Corbeille** | Elle disparaît partout (carnet, recherche) ; message avec **Annuler** | ✔ | ☐ |
| G2 | Cliquez **Annuler** dans le message | La note revient exactement comme avant | ✔ | ☐ |
| G3 | Projet → Détails → **Corbeille** → « Avec son contenu » | Le projet **et** ses notes/tâches/événements disparaissent ; le menu **Archives** affiche un badge orange | ✔ | ☐ |
| G4 | **Archives → Corbeille** : cliquez **Restaurer** sur le projet | Le projet revient **avec tout son contenu**, sans doublon | ✔ | ☐ |
| G5 | Corbeille d'un projet en « Garder le contenu » | Le projet part seul ; ses notes sont dans « À trier » ; tâches/événements sans projet | ✔ | ☐ |
| G6 | Mettez une note en corbeille, puis son projet en corbeille ; essayez de restaurer la note seule | Le bouton propose « Restaurer dans À trier » (ou le projet doit être restauré d'abord) | ✔ (API) | ☐ |
| G7 | Corbeille → icône poubelle rouge → fenêtre de purge | Texte « irréversible », rappel sur les sauvegardes ; bouton grisé tant que **SUPPRIMER** n'est pas tapé (majuscules) | ✔ | ☐ |
| G8 | Tapez SUPPRIMER → confirmer | L'élément disparaît définitivement ; il n'est plus dans la corbeille | ✔ | ☐ |
| G9 | Après la purge, Historique du projet / Tableau de bord → activité | La trace « supprimé définitivement » existe (sans le contenu) | ✔ | ☐ |
| G10 | « Vider la corbeille » | Même confirmation forte ; efface tout ce qui y est | partiel | ☐ |
| G11 | Redémarrez l'application | Le contenu de la corbeille est toujours là (rien n'est purgé automatiquement) | ✔ | ☐ |

## H. Recherche

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| H1 | **Ctrl+K** (ou clic dans la barre du haut), tapez un mot d'une note, Entrée | Page de résultats avec le mot surligné ; clic = ouvre l'élément | ✔ (clic) / ✖ (Ctrl+K) | ☐ |
| H2 | Cherchez sans accents (« reunion » pour « réunion ») ; cherchez un début de mot (« docum ») | Les résultats apparaissent | ✔ | ☐ |
| H3 | Filtres de la page : type, catégorie, dates | Les résultats se restreignent | partiel | ☐ |
| H4 | Tapez des caractères bizarres : `" ) ( * -` | Aucune erreur affichée | ✔ | ☐ |
| H5 | Un élément en corbeille n'est **pas** trouvé | Vrai | ✔ | ☐ |

## I. Export pour Claude

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| I1 | Fiche projet → **Exporter pour Claude** | L'Explorateur s'ouvre sur `EXPORT_<NOM>` avec 9 fichiers (`README.md`, `PRESENTATION.md`, `ETAT_ACTUEL.md`, `HISTORIQUE.md`, `PROBLEMES.md`, `TACHES.md`, `DECISIONS.md`, `CONTEXTE_CLAUDE.md`, `manifest.json`) | ✔ | ☐ |
| I2 | Ouvrez `HISTORIQUE.md` dans le Bloc-notes | Observations en ordre chronologique, lisibles | ✔ | ☐ |
| I3 | Exportez deux fois le même projet | L'ancien export est rangé dans `exports\_archive` (rien d'écrasé) | ✔ | ☐ |
| I4 | Donnez le dossier à Claude Code (« lis CONTEXTE_CLAUDE.md ») | Claude comprend l'état du projet | ✖ manuel | ☐ |

## J. Persistance et fiabilité

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| J1 | Créez des données variées, fermez l'application, relancez | **Tout** est retrouvé identique (projets, notes, tâches, événements, corbeille, thème, taille du texte) | ✔ | ☐ |
| J2 | Créez une note puis **tuez** l'application (Gestionnaire des tâches → Fin de tâche sur « electron »), relancez | La note est là ; aucune erreur au démarrage | ✔ | ☐ |
| J3 | Redémarrez **l'ordinateur** puis relancez l'application | Tout est là | ✖ manuel | ☐ |
| J4 | Mettez le PC en veille 10 min, réveillez, continuez à utiliser | Aucune anomalie | ✖ manuel | ☐ |
| J5 | Comptez vos éléments avant/après chaque test ci-dessus | **Aucun doublon, aucun élément manquant** | ✔ | ☐ |

## K. Apparence

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| K1 | Paramètres → Thème : Clair, Sombre, Système | Le thème change immédiatement et reste après redémarrage, sans flash blanc gênant | partiel | ☐ |
| K2 | Taille du texte 80 % puis 150 % | Le texte change ; l'interface reste utilisable | partiel | ☐ |
| K3 | Largeur de la barre latérale | Elle change | | ☐ |
| K4 | Réduisez la fenêtre à sa taille minimale | Rien ne se chevauche, pas de contenu coupé | | ☐ |
| K5 | Navigation clavier : Tab, Entrée, Échap dans les fenêtres | On peut tout faire au clavier ; Échap ferme les fenêtres | | ☐ |

## L. Confidentialité et sécurité (constatations)

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| L1 | Coupez Internet (mode avion), utilisez tout | Tout fonctionne à l'identique | ✔ (aucune requête réseau) | ☐ |
| L2 | Dans une note, écrivez `<script>alert(1)</script>` et `[lien](https://example.com)` puis ouvrez l'aperçu | Le script n'est **pas** exécuté ; le lien demande confirmation avant de s'ouvrir dans le navigateur | ✔ (script) | ☐ |
| L3 | Dossier `%APPDATA%\MonEspace` | Contient `database`, `backups`, `exports`, `logs`, `config` | ✔ | ☐ |

---

## Bilan à remplir

| Section | Réussis | Échoués | Non faits |
|---|---|---|---|
| A. Lancement | | | |
| B. Projets | | | |
| C. Carnet / notes | | | |
| D. Tâches | | | |
| E. Agenda | | | |
| F. Sauvegardes | | | |
| G. Corbeille | | | |
| H. Recherche | | | |
| I. Export | | | |
| J. Persistance | | | |
| K. Apparence | | | |
| L. Sécurité | | | |

Pour tout ❌ : notez le numéro du test, ce que vous avez fait, ce que vous avez vu, et si possible une capture d'écran.

---

## M. Projet actif et navigation (ajouté après la V1)

| # | Étapes | Résultat attendu | Auto | OK ? |
|---|---|---|---|---|
| M1 | Regardez le haut de la barre latérale | Un sélecteur **Projet actif** : « Tous les projets », « Sans projet (À trier) », puis vos projets | ✔ | ☐ |
| M2 | Choisissez un projet, puis allez dans Mes tâches, Carnet de bord, Agenda | Chaque rubrique n'affiche que ce projet, avec un bandeau « … : NomDuProjet » et un lien « tous les projets » | ✔ | ☐ |
| M3 | Changez de projet **depuis le sélecteur**, sans repasser par Mes projets | La rubrique affichée se met à jour immédiatement | ✔ | ☐ |
| M4 | « Sans projet (À trier) » puis « Tous les projets » | Deux résultats **différents** : le premier ne montre que ce qui n'a aucun projet | ✔ | ☐ |
| M5 | Tableau de bord avec un projet actif | Reste général (tous vos projets) et le dit | ✔ | ☐ |
| M6 | Archives : les trois premiers onglets et la Corbeille | « Projets archivés » et « Corbeille » indiquent « général » ; « Notes archivées » et « Tâches terminées » suivent le projet actif | ✔ | ☐ |
| M7 | Mes projets avec un projet actif | Liste **complète** ; le projet actif est marqué ; cliquer un autre l'ouvre et l'active | ✔ | ☐ |
| M8 | Sur la fiche d'un projet, changez de projet dans le sélecteur | La fiche du nouveau projet s'ouvre ; « Tous les projets » ramène à la liste | ✔ | ☐ |
| M9 | Cliquez un élément (note, tâche) puis changez de rubrique | Le panneau de droite s'ouvre à la sélection et **disparaît** au changement de rubrique | ✔ | ☐ |
| M10 | Capture rapide avec un projet actif, puis sans | Projet présélectionné dans le premier cas ; sinon « Aucun : ira dans À trier » ; après enregistrement sans projet : message avec lien « Voir » | ✔ | ☐ |
| M11 | Fermez et relancez l'application | Le projet actif est conservé | ✔ | ☐ |
| M12 | Mettez le projet actif à la corbeille | Retour automatique à « Tous les projets » | ✔ | ☐ |
| M13 | Changez plusieurs fois de projet actif, comparez vos données | **Rien** n'est modifié, déplacé ou supprimé | ✔ | ☐ |
| M14 | Agenda : flèches ‹ › du calendrier ; bouton « tâches non planifiées » | Flèches visibles (plus de carrés) ; la colonne se replie pour laisser la place au calendrier | partiel | ☐ |

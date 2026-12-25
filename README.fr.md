# FILORBE – Personal Workspace

[English version](README.md)

![Logo FILORBE](resources/images/filorbe-logo.webp)

*Your Projects, Your Knowledge, Your Space.*

Anciennement **MON ESPACE – Project Desk** (nom utilisé jusqu'au 25 décembre 2026).

Application Windows locale de pilotage personnel : projets, carnet de bord, tâches, agenda, recherche, export pour Claude Code, corbeille, sauvegardes.
Aucune donnée ne quitte l'ordinateur (aucune requête réseau).

## Lancer

- **Sans installeur (recommandé tant que l'installeur n'est pas signé)** : double-clic sur `Lancer FILORBE.bat`, ou `npm start` après `npm run build`.
- L'ancien lanceur `Lancer MON ESPACE.bat` fonctionne toujours et ouvre la même application.
- Données : `%APPDATA%\MonEspace\` (emplacement conservé sous l'ancien nom pour rester compatible ; base, sauvegardes, exports, journaux). Variable `MONESPACE_DATA_DIR` pour les tests.

## Développer

```
npm install            # puis, si le binaire Electron manque : node node_modules/electron/install.js
npm run dev            # développement avec rechargement
npm run check          # types + tests
npm run dist           # installeur NSIS dans dist/ (SIGNING_MODE=none : non signé, voir docs/ARCHITECTURE.md §13.1)
```

Documentation d'architecture : `docs/` (ARCHITECTURE, DATABASE, IPC_CONTRACTS, SECURITY, RISKS, ROADMAP…).

## Windows 11 « Smart App Control »

Si Smart App Control est actif, Windows bloque les exécutables non signés (dont l'installeur de cette version). Utilisez le lanceur ci-dessus, ou signez l'installeur (guide : docs/ARCHITECTURE.md §13.1).

## Auteur

Jessy Piacentini (Piacentini Labs) — https://jessy-piacentini.com/

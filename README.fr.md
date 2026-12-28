# FILORBE – Personal Workspace

[English version](README.md)

![Logo FILORBE](resources/images/filorbe-logo.webp)

*Your Projects, Your Knowledge, Your Space.*

Anciennement **MON ESPACE – Project Desk** (nom utilisé jusqu'au 25 décembre 2026).

Application Windows locale de pilotage personnel : projets, carnet de bord, tâches, agenda, recherche, export pour Claude Code, corbeille, sauvegardes.
Aucune donnée ne quitte l'ordinateur (aucune requête réseau).

## Télécharger

Windows 11, 64 bits. Rien d'autre à installer.

1. Téléchargez `FILORBE-0.1.1-Windows-portable.zip` depuis la [dernière version](https://github.com/piacentini-labs/filorbe/releases/latest).
2. Clic droit sur le ZIP, **Extraire tout**, et gardez le dossier entier.
3. Ouvrez `FILORBE.exe`.

## Lancer depuis le code source

- Double-clic sur `Lancer FILORBE.bat`, ou `npm start` après `npm run build`.
- L'ancien lanceur `Lancer MON ESPACE.bat` fonctionne toujours et ouvre la même application.
- Données : `%APPDATA%\MonEspace\` (emplacement conservé sous l'ancien nom pour rester compatible ; base, sauvegardes, exports, journaux). Variable `MONESPACE_DATA_DIR` pour les tests.

## Développer

```
npm install            # puis, si le binaire Electron manque : node node_modules/electron/install.js
npm run dev            # développement avec rechargement
npm run check          # types + tests
npm run portable       # ZIP Windows prêt à l'emploi dans dist/
npm run dist           # installeur NSIS dans dist/ (SIGNING_MODE=none : non signé, voir docs/ARCHITECTURE.md §13.1)
```

Documentation d'architecture : `docs/` (ARCHITECTURE, DATABASE, IPC_CONTRACTS, SECURITY, RISKS, ROADMAP…).

## Windows 11 « Smart App Control »

Si Smart App Control est actif, Windows bloque les exécutables non signés (dont l'installeur de cette version). Le ZIP publié contient donc les fichiers officiels d'Electron, sans modification : `FILORBE.exe` est `electron.exe` renommé, et garde l'icône d'Electron dans l'Explorateur. Windows reconnaît ces fichiers, même s'ils ne portent pas de signature d'éditeur.

## Licence

FILORBE est un logiciel libre et open source, sous licence [GPL-3.0-only](LICENSE), sans aucune garantie. Les composants tiers gardent leur licence : [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). La licence ne couvre pas les noms et logos FILORBE et Piacentini Labs.

## Auteur

Jessy Piacentini (Piacentini Labs) — https://jessy-piacentini.com/

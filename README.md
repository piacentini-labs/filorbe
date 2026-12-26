# FILORBE – Personal Workspace

![FILORBE logo](resources/images/filorbe-logo.webp)

*Your Projects, Your Knowledge, Your Space.*

FILORBE is a local-first Windows desktop application that brings your projects, notes, tasks, calendar and documents together in one place. Your data stays on your computer: there is no account, no cloud service and no telemetry.

> **Status:** version 0.1.0, early development. The interface is currently **in French only**. No installer is published: run FILORBE from source.

[Documentation en français](README.fr.md) · [Guide d'utilisation (français)](GUIDE_UTILISATEUR.md)

## Features

- **Dashboard** with an overview of all your projects
- **Projects and folders**, with status, priority, drag and drop, and archiving
- **Logbook** for notes and observations, written in Markdown, with categories and tags
- **Quick capture** (`Ctrl+N`) and an inbox for anything not yet sorted
- **Tasks** with priorities, due dates and filtered views; a note can become a task
- **Calendar** with day, week and month views
- **Attachments** copied into the application, deduplicated and verified by SHA-256
- **Global search** (`Ctrl+K`), accent-insensitive
- **Reminders** through Windows notifications while the application is open
- **Trash**, with restore and explicit permanent deletion
- **Backups and restore**, automatic and manual
- **Exports** to JSON (complete, with attachments) and Markdown
- **Optional MCP server** for AI assistants such as Claude Code (see below)

### AI assistants stay under your control

The MCP connection is **disabled by default**. Once enabled, an assistant can read only the projects you allow, and can only *propose* changes. Nothing is written until you approve it in FILORBE. No tool can delete data.

FILORBE itself sends nothing over the network. However, an assistant you connect may send what it reads to its own provider.

## Technologies

Electron 45 · TypeScript 6 · React 19 · Tailwind CSS 4 · FullCalendar 6 · SQLite (better-sqlite3) · Zod · electron-vite · Vitest · electron-builder

## Requirements

- Windows 11, 64-bit
- [Node.js](https://nodejs.org/) 24 or later, with npm
- [Git](https://git-scm.com/)

## Installation

```powershell
git clone -c core.autocrlf=false https://github.com/piacentini-labs/filorbe.git
cd filorbe
npm ci
node node_modules/electron/install.js
npm run build
npm start
```

**Keep `-c core.autocrlf=false`.** FILORBE checks the exact content of its database migrations. If Git converts their line endings, a database created by another copy of FILORBE will be refused at startup.

`node node_modules/electron/install.js` downloads the Electron program if npm has not already done so. It is safe to run in every case.

After the first build, you can also double-click `Lancer FILORBE.bat`.

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Start in development mode with live reload |
| `npm run typecheck` | Check TypeScript types |
| `npm test` | Run the unit and integration tests |
| `npm run check` | Types, then tests |
| `npm run build` | Compile the application into `out/` |
| `npm run validate` | Drive the real application through a full scenario (windows open and close by themselves) |
| `npm run dist` | Build an unsigned Windows installer into `dist/` |

`npm run validate` uses temporary data, never your own, and rewrites `RAPPORT_VALIDATION_V1.md`.

To develop without touching your personal data, choose another data folder first:

```powershell
$env:MONESPACE_DATA_DIR = "$PWD\.dev-data"
npm run dev
```

### Windows Smart App Control

When Smart App Control is on, Windows blocks unsigned programs, including an installer you build yourself. Running FILORBE from source uses the official Electron program instead.

## Project structure

```
src/main/       Electron main process: database, services, IPC, MCP bridge
src/preload/    Secure bridge between the interface and the main process
src/renderer/   React interface
src/shared/     Types, schemas and contracts shared by both sides
mcp/            Local MCP server (stdio)
tests/          Integration tests and full application validation
scripts/        Build, signing and verification scripts
docs/           Architecture, database, security and roadmap (in French)
resources/      Logo
```

## Where your data is stored

Everything is in `%APPDATA%\MonEspace\`:

| Folder | Content |
|---|---|
| `database\` | SQLite database (`monespace.db`) |
| `attachments\` | Attached files |
| `backups\` | Backups |
| `exports\` | Exports |
| `logs\` | Logs |
| `config\` | Local configuration |

The folder keeps the application's former name, *MON ESPACE – Project Desk*, so that existing data remains compatible. For the same reason, some technical identifiers still use it.

The database is **not encrypted** by FILORBE. Protect your Windows session and your disk accordingly.

## Backups

- One automatic backup per day while the application is in use, and one before any database migration. The last 14 daily backups are kept.
- Manual backups and integrity checks are available in **Paramètres** (Settings).
- Before a restore, FILORBE shows a comparison and backs up the current state.
- Backups include attachments. They are stored **on the same disk**: copy them elsewhere to survive a disk failure.

## Security

- Everything stays on your computer: no account, no telemetry, no cloud service. The interface cannot make network requests.
- The window is sandboxed and isolated from Node.js. Every call to the main process is checked and validated.
- AI access is off by default. Assistants can read only the projects you allow, and every change waits for your approval.
- Restored backups are checked before use, because a backup may come from another computer.
- Data and backups are **not encrypted**. Protect your Windows account and consider BitLocker.
- As of December 26, 2026, dependency audits (`npm audit` and OSV) report no known vulnerability. Four published SQLite flaws have no fixed version yet; see [how FILORBE limits them](docs/SECURITY.md) (section 11.1, in French).

## Known limitations

- The interface and most of the documentation are in French.
- Reminders work only while FILORBE is open. There is no system tray icon yet.
- All-day events may be missing from, or wrongly included in, a displayed period around midnight, because dates are compared in UTC.
- Attached images have no built-in preview, and files cannot be dropped into the window.
- AI assistants can propose new events, but cannot propose changes to existing ones.
- The installer is not signed, and there are no automatic updates.
- Google Calendar synchronization, recurring events and other languages are not available. See the [roadmap](docs/ROADMAP.md).

## License

No license has been chosen yet. The source code is publicly visible, but no permission to reuse, modify or redistribute it is granted. All rights reserved.

## Author

Created by **Jessy Piacentini** · [Piacentini Labs](https://github.com/piacentini-labs) · [jessy-piacentini.com](https://jessy-piacentini.com/)

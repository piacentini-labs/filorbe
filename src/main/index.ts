import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, protocol, session, shell } from 'electron';
import { existsSync, mkdirSync, readFileSync, appendFileSync, statSync } from 'node:fs';
import { join, normalize, sep, resolve } from 'node:path';
import { openDatabase, SchemaTooNewError, APP_SCHEMA_VERSION, type Db } from './database/db';
import { computeDue, markNotified } from './services/reminders';
import { McpBridge } from './mcp/bridge';
import { AttachmentService, allowedExtensions } from './services/attachments';
import { TrashService } from './services/trash';
import { BackupService } from './services/backup';
import { reindexAll, indexIsConsistent } from './services/search';
import { getAllSettings } from './services/settings';
import { buildHandlers } from './ipc/registry';
import { makeGuard } from './ipc/guard';
import { localDevOrigin } from './dev-url';
import { CHANNELS, type Channel } from '@shared/channels';
import type { DataChanged } from '@shared/contract';

const APP_ORIGIN = 'app://renderer/';
const DEV_URL = localDevOrigin(process.env['ELECTRON_RENDERER_URL'], app.isPackaged);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; media-src 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.enableSandbox();

// ---------- dossier de données ----------
function resolveDataDir(): string {
  const dir = process.env['MONESPACE_DATA_DIR'] ? resolve(process.env['MONESPACE_DATA_DIR']) : join(app.getPath('appData'), 'MonEspace');
  if (/^\\\\/.test(dir) || /onedrive/i.test(dir)) throw new Error(`Dossier de données refusé (réseau ou OneDrive : le mode WAL y est dangereux) : ${dir}`);
  for (const sub of ['database', 'backups', 'exports', 'logs', 'config']) mkdirSync(join(dir, sub), { recursive: true });
  return dir;
}

let dataDir = '';
let db: Db;
let win: BrowserWindow | null = null;
let quitting = false;

function log(level: 'info' | 'warn' | 'error', msg: string, extra?: unknown): void {
  try {
    const safe = msg.replace(/[\r\n]+/g, ' ');
    appendFileSync(join(dataDir, 'logs', 'app.log'), `${new Date().toISOString()} ${level.toUpperCase()} ${safe}${extra ? ' ' + JSON.stringify(extra) : ''}\n`);
  } catch { /* journalisation best-effort */ }
}

function fatal(title: string, message: string): never {
  dialog.showErrorBox(title, message);
  app.exit(1);
  throw new Error(message);
}

function notify(e: DataChanged): void { win?.webContents.send('evt:data-changed', e); }

// ---------- sauvegarde quotidienne ----------
function startBackupScheduler(backups: BackupService): void {
  const tick = async () => {
    try {
      const s = getAllSettings(db);
      if (!s['backup.auto']) return;
      const today = new Date().toISOString().slice(0, 10);
      const last = backups.list().find((b) => b.kind === 'auto');
      const [h, m] = String(s['backup.timeLocal']).split(':').map(Number);
      const due = new Date(); due.setHours(h!, m!, 0, 0);
      const doneToday = last && last.createdAt.slice(0, 10) === today;
      if (!doneToday && Date.now() >= due.getTime()) { await backups.run('auto'); notify({ entity: 'backup', op: 'create' }); log('info', 'sauvegarde automatique effectuée'); }
    } catch (e) { log('error', 'sauvegarde automatique échouée', { m: (e as Error).message }); }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, 10 * 60_000);
}

// ---------- fenêtre ----------
function createWindow(): void {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600, show: false, title: 'FILORBE – Personal Workspace', icon: join(__dirname, '../renderer/filorbe.ico'),
    backgroundColor: '#111827',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
      sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, devTools: !app.isPackaged,
      safeDialogs: true, navigateOnDragDrop: false, spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => { win = null; });
  if (DEV_URL) void win.loadURL(DEV_URL); else void win.loadURL(APP_ORIGIN + 'index.html');
}

function hardenSession(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  ses.webRequest.onBeforeRequest((d, cb) => {
    const ok = /^(app:|devtools:|data:)/.test(d.url) || (!!DEV_URL && d.url.startsWith(DEV_URL)) || (!!DEV_URL && d.url.startsWith(DEV_URL.replace('http', 'ws')));
    cb({ cancel: !ok });
  });
  ses.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, ...(DEV_URL ? {} : { 'Content-Security-Policy': [CSP] }) } }));
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const block = (e: Electron.Event, url: string) => { if (!(url.startsWith(APP_ORIGIN) || (DEV_URL && url.startsWith(DEV_URL)))) e.preventDefault(); };
    wc.on('will-navigate', block); wc.on('will-redirect', block);
    wc.on('will-attach-webview', (e) => e.preventDefault());
  });
  app.on('certificate-error', (e, _wc, _url, _err, _c, cb) => { e.preventDefault(); cb(false); });
}

function registerAppProtocol(): void {
  const root = join(__dirname, '../renderer');
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    if (url.host !== 'renderer') return new Response('forbidden', { status: 403 });
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    if (rel.includes('..') || rel.includes('\0')) return new Response('forbidden', { status: 403 });
    let full = normalize(join(root, rel));
    if (!(full + sep).startsWith(root + sep) && full !== root) return new Response('forbidden', { status: 403 });
    if (!existsSync(full) || statSync(full).isDirectory()) full = join(root, 'index.html');
    const ext = full.slice(full.lastIndexOf('.')).toLowerCase();
    return new Response(readFileSync(full), { headers: { 'content-type': MIME[ext] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': CSP } });
  });
}

const trustedHosts = new Set<string>();
async function openExternal(raw: string): Promise<{ opened: boolean }> {
  let u: URL;
  try { u = new URL(raw); } catch { return { opened: false }; }
  if (!['http:', 'https:', 'mailto:'].includes(u.protocol) || u.username || u.password || raw.length > 2048) return { opened: false };
  if (u.protocol !== 'mailto:' && !trustedHosts.has(u.host) && win) {
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Ouvrir', 'Annuler'], defaultId: 1, cancelId: 1, title: 'Ouvrir un lien externe', message: 'Ouvrir ce lien dans votre navigateur ?', detail: u.href });
    if (r.response !== 0) return { opened: false };
    trustedHosts.add(u.host);
  }
  await shell.openExternal(u.href);
  return { opened: true };
}

function showNotification(title: string, body: string, route: string): boolean {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title, body });
  n.on('click', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send('evt:navigate', { route }); } });
  n.show();
  return true;
}

/** Rappels : vérification chaque minute (application réduite comprise) ; chaque rappel n'est émis qu'une fois. */
function startReminders(): void {
  const tick = () => {
    try {
      for (const r of computeDue(db)) { if (showNotification(r.title, r.body, r.route)) markNotified(db, r.key); }
    } catch (e) { log('warn', 'rappels', { m: (e as Error).message }); }
  };
  setTimeout(tick, 20_000); setInterval(tick, 60_000);
}

function buildMenu(): void {
  const send = (ch: 'evt:quick-capture-open' | 'evt:navigate', p?: unknown) => win?.webContents.send(ch, p);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Fichier', submenu: [
      { label: 'Capture rapide', accelerator: 'CmdOrCtrl+N', click: () => send('evt:quick-capture-open', {}) },
      { label: 'Recherche', accelerator: 'CmdOrCtrl+K', click: () => send('evt:navigate', { route: '/search' }) },
      { type: 'separator' }, { role: 'quit', label: 'Quitter' },
    ] },
    { label: 'Édition', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Affichage', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])] },
  ]));
}

async function main(): Promise<void> {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.setAppUserModelId('com.jessy-piacentini.filorbe');
  await app.whenReady();
  try { dataDir = resolveDataDir(); } catch (e) { fatal('Dossier de données', (e as Error).message); }
  const dbFile = join(dataDir, 'database', 'monespace.db');
  const attDir = join(dataDir, 'attachments');
  const backups = new BackupService(() => db, join(dataDir, 'backups'), attDir);
  try {
    db = await openDatabase({ file: dbFile, appVersion: app.getVersion(), beforeMigrate: async (d) => { await backups.run('premigration', undefined, d); } });
  } catch (e) {
    if (e instanceof SchemaTooNewError) fatal('Base trop récente', (e as Error).message + '\nMettez à jour FILORBE.');
    fatal('Base de données', `Impossible d'ouvrir la base : ${(e as Error).message}\nRestaurez une sauvegarde depuis le dossier backups.`);
  }
  if (!indexIsConsistent(db)) { reindexAll(db); log('warn', 'index de recherche reconstruit'); }
  const attachments = new AttachmentService(db, attDir, [join(dataDir, 'database'), join(dataDir, 'backups'), join(dataDir, 'config'), join(dataDir, 'logs')]);
  const trash = new TrashService(db, { onBlobsOrphaned: (p) => attachments.removeBlobs(p) });

  const bridge = new McpBridge(() => db, dataDir, app.getVersion(), () => notify({ entity: 'project', op: 'bulk' }));
  const platform = {
    info: () => ({ version: app.getVersion(), electron: process.versions.electron!, chrome: process.versions.chrome!, node: process.versions.node, schemaVersion: APP_SCHEMA_VERSION, platform: process.platform, dataDir }),
    openDataFolder: () => { void shell.openPath(dataDir); },
    openExternal,
    reveal: (p: string) => { shell.showItemInFolder(p); },
    pickFiles: async () => { if (!app.isPackaged && process.env.MONESPACE_TEST_PICK) return process.env.MONESPACE_TEST_PICK.split('|'); /* pilotage des tests automatisés uniquement */ if (!win) return []; const r = await dialog.showOpenDialog(win, { title: 'Ajouter une pièce jointe', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Formats acceptés', extensions: allowedExtensions() }] }); return r.canceled ? [] : r.filePaths; },
    openPath: (p: string) => shell.openPath(p),
    mcpServerPath: () => join(app.getAppPath(), 'mcp', 'mcp-server.cjs'),
    mcpDrop: () => bridge.dropAll(),
    mcpActive: () => true,
    notify: showNotification,
    settingChanged: (k: string, v: unknown) => { if (k === 'app.autoStart') app.setLoginItemSettings({ openAtLogin: v === true, path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] }); },
    exportsDir: join(dataDir, 'exports'),
    restoreAndRestart: async (id: string) => {
      await backups.run('prerestore'); // état courant sauvegardé avant tout remplacement
      db.pragma('wal_checkpoint(TRUNCATE)'); db.close();
      backups.restoreFiles(id, dbFile);
      log('info', `sauvegarde restaurée : ${id}`);
      app.relaunch(); quitting = true; app.exit(0);
    },
  };
  const handlers = buildHandlers({ db: () => db, trash, attachments, backups, platform });
  const guard = makeGuard(handlers, {
    allowedOrigins: [APP_ORIGIN, ...(DEV_URL ? [DEV_URL] : [])], log,
    notify: (c: Channel) => notify({ entity: (c.split(':')[0] === 'trash' ? 'trash' : 'project') as DataChanged['entity'], op: 'bulk' }),
  });
  for (const ch of CHANNELS) {
    ipcMain.handle(ch, (e, input) => guard(ch, { senderUrl: e.senderFrame?.url, isMainFrame: e.senderFrame === e.sender.mainFrame, isMainWindow: !!win && e.sender === win.webContents }, input));
  }

  hardenSession(); registerAppProtocol(); buildMenu(); createWindow(); startBackupScheduler(backups); bridge.start(); startReminders();
  app.on('activate', () => { if (!win) createWindow(); });
  app.on('before-quit', () => { if (quitting) return; quitting = true; try { bridge.stop(); db.pragma('wal_checkpoint(TRUNCATE)'); db.close(); } catch { /* déjà fermée */ } });
  app.on('window-all-closed', () => app.quit());
  log('info', `démarrage v${app.getVersion()}`);
}

main().catch((e) => { try { log('error', 'démarrage échoué', { m: (e as Error).message }); } catch { /* */ } dialog.showErrorBox('FILORBE', String((e as Error).message)); app.exit(1); });

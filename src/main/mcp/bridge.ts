import { createServer, type Server, type Socket } from 'node:net';
import { createHash } from 'node:crypto';
import { hostname, userInfo } from 'node:os';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../database/db';
import { AppError } from '../errors';
import { authenticate, logCall, readTool, READ_TOOLS, type McpClient } from '../services/mcp';
import { proposeTool, PROPOSE_TOOLS } from '../services/proposals';

export const PROTOCOL_VERSION = 1;
export const pipeName = (dataDir: string): string => `\\\\.\\pipe\\monespace-mcp-${createHash('sha256').update(`${userInfo().username}|${hostname()}|${dataDir.toLowerCase()}`).digest('hex').slice(0, 12)}`;

const MAX_LINE = 1024 * 1024; const PER_MIN = 60; const MAX_SOCKETS = 32; const HELLO_MS = 10_000;

/** Pont local (pipe nommé) entre le serveur MCP de Claude Code et l'application : authentification par jeton haché, portées, quotas, journal. */
export class McpBridge {
  private server?: Server; private sockets = new Set<Socket>(); private hits = new Map<string, number[]>();
  constructor(private db: () => Db, private dataDir: string, private appVersion: string, private onProposal: () => void) {}

  start(): void {
    const name = pipeName(this.dataDir);
    // un fichier laissé par un arrêt brutal pourrait désigner un pipe repris par un autre programme, qui recevrait le jeton
    this.clearEndpoint();
    this.server = createServer((s) => this.accept(s));
    this.server.on('error', () => { /* pipe déjà pris (autre instance) : le pont reste simplement inactif */ });
    this.server.listen(name, () => {
      const dir = join(this.dataDir, 'config'); mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'mcp-endpoint.json'), JSON.stringify({ pipeName: name, protocolVersion: PROTOCOL_VERSION, appVersion: this.appVersion, startedAt: new Date().toISOString() }, null, 2));
    });
  }
  stop(): void { for (const s of this.sockets) s.destroy(); this.server?.close(); this.clearEndpoint(); }
  private clearEndpoint(): void { try { rmSync(join(this.dataDir, 'config', 'mcp-endpoint.json'), { force: true }); } catch { /* */ } }
  /** Coupe immédiatement les connexions (interrupteur général ou révocation). */
  dropAll(): void { for (const s of this.sockets) s.destroy(); }

  private accept(sock: Socket): void {
    if (this.sockets.size >= MAX_SOCKETS) { sock.destroy(); return; }
    this.sockets.add(sock); sock.setEncoding('utf8');
    let buf = ''; let client: McpClient | null = null; let busy = 0;
    const send = (o: unknown) => { if (!sock.destroyed) sock.write(JSON.stringify(o) + '\n'); };
    const helloTimer = setTimeout(() => { if (!client) sock.destroy(); }, HELLO_MS); // connexion muette ou non identifiée
    sock.on('close', () => { clearTimeout(helloTimer); this.sockets.delete(sock); }); sock.on('error', () => sock.destroy());
    sock.on('data', async (chunk: string) => {
      buf += chunk;
      if (buf.length > MAX_LINE * 2) { sock.destroy(); return; }
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (!line.trim()) continue;
        let msg: any; try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: 'INVALID', message: 'JSON invalide.' } }); continue; }
        const reply = (result: unknown) => send({ jsonrpc: '2.0', id: msg.id, result });
        const fail = (code: string, message: string) => send({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
        try {
          if (msg.method === 'hello') {
            if (msg.params?.protocolVersion !== PROTOCOL_VERSION) { fail('INCOMPATIBLE', `Version de protocole incompatible (application : ${PROTOCOL_VERSION}).`); continue; }
            client = authenticate(this.db(), msg.params?.token);
            reply({ ok: true, clientLabel: client.label, scopes: client.scopes, appVersion: this.appVersion }); continue;
          }
          if (!client) { fail('UNAUTHENTICATED', 'Identifiez-vous d\'abord (hello).'); continue; }
          if (msg.method === 'ping') { reply({ pong: true }); continue; }
          if (typeof msg.method !== 'string' || !msg.method.startsWith('tool.')) { fail('INVALID', 'Méthode inconnue.'); continue; }
          if (busy >= 4) { fail('BUSY', 'Trop de requêtes simultanées.'); continue; }
          // quota : 60 appels / minute / client
          const now = Date.now(); const h = (this.hits.get(client.id) ?? []).filter((t) => now - t < 60_000); h.push(now); this.hits.set(client.id, h);
          const tool = msg.method.slice(5); const t0 = Date.now(); const db = this.db();
          if (h.length > PER_MIN) { logCall(db, client, tool, msg.params, 'rate_limited', 'RATE_LIMITED', 0); fail('RATE_LIMITED', 'Trop d\'appels : 60 par minute maximum.'); continue; }
          busy++;
          try {
            // révocation, expiration ou interrupteur coupé = effet immédiat, vérifié à chaque appel
            const live = db.prepare('SELECT revoked_at, expires_at FROM mcp_clients WHERE id = ?').get(client.id) as { revoked_at: string | null; expires_at: string | null } | undefined;
            if (!live || live.revoked_at || (live.expires_at && live.expires_at < new Date().toISOString())) { logCall(db, client, tool, msg.params, 'denied', 'FORBIDDEN', 0); fail('FORBIDDEN', 'Client MCP révoqué ou expiré.'); sock.destroy(); continue; }
            if (!(db.prepare("SELECT value FROM settings WHERE key = 'mcp.enabled'").get() as { value: string } | undefined)?.value?.includes('true')) { logCall(db, client, tool, msg.params, 'denied', 'DISABLED', 0); fail('DISABLED', "L'accès MCP est désactivé dans FILORBE."); sock.destroy(); continue; }
            let data: unknown;
            if ((READ_TOOLS as string[]).includes(tool)) data = readTool(db, client, tool, msg.params);
            else if (PROPOSE_TOOLS.includes(tool)) { data = proposeTool(db, client, tool, msg.params); this.onProposal(); }
            else { fail('INVALID', `Outil inconnu : ${tool}`); continue; }
            logCall(db, client, tool, msg.params, 'ok', null, Date.now() - t0); reply(data);
          } catch (e) {
            const code = e instanceof AppError ? e.code : (e as Error).name === 'ZodError' ? 'INVALID' : 'INTERNAL';
            logCall(db, client, tool, msg.params, code === 'FORBIDDEN' || code === 'NOT_FOUND' ? 'denied' : code === 'INVALID' || code === 'VALIDATION' ? 'invalid' : 'error', code, Date.now() - t0);
            fail(code === 'VALIDATION' ? 'INVALID' : code, e instanceof AppError ? e.message : code === 'INVALID' ? 'Paramètres invalides : ' + (e as any).issues?.map((i: any) => `${i.path.join('.')} ${i.message}`).join('; ').slice(0, 300) : 'Erreur interne.');
          } finally { busy--; }
        } catch (e) { fail(e instanceof AppError ? (e.code === 'FORBIDDEN' ? 'UNAUTHENTICATED' : e.code) : 'INTERNAL', e instanceof AppError ? e.message : 'Erreur interne.'); if (!client) sock.end(); }
      }
    });
  }
}

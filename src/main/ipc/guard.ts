import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { contract, CHANNELS, type Channel, type Result, type IpcError } from '@shared/contract';
import { AppError } from '../errors';
import { isReadChannel } from './registry';

export interface SenderInfo { senderUrl: string | undefined; isMainFrame: boolean; isMainWindow: boolean }

/** Seau à jetons par canal : protège contre une boucle de rendu défaillante. */
class Bucket {
  private buckets = new Map<string, { tokens: number; at: number }>();
  take(key: string, rate = 100, burst = 200): boolean {
    const now = Date.now(); const b = this.buckets.get(key) ?? { tokens: burst, at: now };
    b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate); b.at = now;
    this.buckets.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1; return true;
  }
}

export interface GuardOptions { allowedOrigins: string[]; log: (level: 'warn' | 'error', msg: string, extra?: unknown) => void; notify: (c: Channel) => void }

export function makeGuard(handlers: Record<Channel, (i: any) => unknown>, o: GuardOptions) {
  const bucket = new Bucket();
  return async (channel: Channel, sender: SenderInfo, raw: unknown): Promise<Result<unknown>> => {
    const requestId = randomUUID();
    const fail = (code: IpcError['code'], message: string, fieldErrors?: Record<string, string[]>): Result<never> => ({ ok: false, error: { code, message, fieldErrors, requestId } });
    // (1) expéditeur : cadre principal de la fenêtre principale, origine app://renderer/ (ou serveur de dev)
    const okOrigin = !!sender.senderUrl && o.allowedOrigins.some((p) => sender.senderUrl!.startsWith(p));
    if (!sender.isMainFrame || !sender.isMainWindow || !okOrigin) { o.log('warn', `IPC rejeté (expéditeur) ${channel}`, { requestId }); return fail('FORBIDDEN', 'Appel non autorisé.'); }
    if (!CHANNELS.includes(channel)) return fail('FORBIDDEN', 'Canal inconnu.');
    // (2) validation de confiance (Zod .strict())
    const parsed = contract[channel].safeParse(raw ?? {});
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const i of parsed.error.issues) (fieldErrors[i.path.join('.') || '_'] ??= []).push(i.message);
      return fail('VALIDATION', 'Saisie invalide.', fieldErrors);
    }
    // (3) débit
    if (!bucket.take(channel)) return fail('RATE_LIMITED', 'Trop de requêtes.');
    // (4) exécution + (5) mapping d'erreur
    try {
      const data = await handlers[channel](parsed.data);
      if (!isReadChannel(channel)) o.notify(channel);
      return { ok: true, data: data ?? null };
    } catch (e) {
      if (e instanceof AppError) return fail(e.code, e.message, e.fieldErrors);
      if (e instanceof ZodError) return fail('VALIDATION', 'Saisie invalide.');
      const msg = (e as Error)?.message ?? '';
      if (/FOREIGN KEY/i.test(msg)) return fail('PRECONDITION', 'Opération impossible : des éléments dépendants existent encore.');
      if (/is in trash|parent project/i.test(msg)) return fail('IN_TRASH', 'L\'élément ou son parent est dans la corbeille.');
      o.log('error', `IPC erreur interne ${channel}`, { requestId, message: msg });
      return fail('INTERNAL', 'Erreur interne. Référence : ' + requestId.slice(0, 8));
    }
  };
}

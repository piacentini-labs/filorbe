import { describe, it, expect } from 'vitest';
import { CHANNELS } from '../../src/shared/channels';
import { isReadChannel } from '../../src/main/ipc/registry';

describe('classification des canaux IPC (évite les boucles de rafraîchissement)', () => {
  it('toute lecture est classée « lecture » : elle ne déclenche aucun évènement de modification', () => {
    for (const c of ['mcp:get-state', 'attachments:list', 'attachments:verify', 'attachments:open', 'proposals:list', 'folders:list', 'reminders:test', 'projects:get', 'search:query', 'backups:list']) expect(isReadChannel(c), c).toBe(true);
  });
  it('toute écriture reste classée « écriture »', () => {
    for (const c of ['proposals:accept', 'proposals:reject', 'attachments:add', 'attachments:trash', 'folders:create', 'folders:delete', 'projects:set-folder', 'mcp:client-create', 'mcp:set-enabled', 'settings:set', 'trash:purge']) expect(isReadChannel(c), c).toBe(false);
  });
  it('aucun canal « get-… » ou « list-… » ne doit être traité comme une écriture', () => {
    for (const c of CHANNELS) if (/:(get|list)(-|$)/.test(c)) expect(isReadChannel(c), c).toBe(true);
  });
});

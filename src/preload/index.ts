import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, EVENT_CHANNELS, type Channel, type EventChannel } from '@shared/channels';
import type { Result } from '@shared/contract';

/** API figée construite depuis la liste blanche des canaux : aucun `invoke(channel)` générique n'est exposé. */
const api: Record<string, Record<string, (input?: unknown) => Promise<Result<unknown>>>> = {};
for (const channel of CHANNELS) {
  const [ns, ...rest] = channel.split(':');
  const method = rest.join(':').replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
  (api[ns!] ??= {})[method] = (input?: unknown) => ipcRenderer.invoke(channel, input ?? {}) as Promise<Result<unknown>>;
}

const on = (ch: EventChannel) => (cb: (payload: unknown) => void): (() => void) => {
  if (!EVENT_CHANNELS.includes(ch)) throw new Error('canal inconnu');
  const l = (_e: unknown, payload: unknown) => cb(payload);
  ipcRenderer.on(ch, l);
  return () => ipcRenderer.removeListener(ch, l);
};

const root = Object.freeze({
  ...Object.fromEntries(Object.entries(api).map(([k, v]) => [k, Object.freeze(v)])),
  on: Object.freeze({ dataChanged: on('evt:data-changed'), quickCaptureOpen: on('evt:quick-capture-open'), navigate: on('evt:navigate') }),
});
contextBridge.exposeInMainWorld('monEspace', root);
export type MonEspaceChannels = Channel;

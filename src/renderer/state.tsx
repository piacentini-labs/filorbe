import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/services/api';

export type Sel = { type: 'project' | 'note' | 'task' | 'event'; id: string } | null;
/** Projet actif : filtre commun à toutes les rubriques (jamais une modification de données). */
export type Scope = { kind: 'all' } | { kind: 'inbox' } | { kind: 'project'; id: string };
/** Valeur de filtre pour l'API : undefined = tous les projets, null = sans projet, chaîne = ce projet. */
export const scopeFilter = (s: Scope): string | null | undefined => (s.kind === 'all' ? undefined : s.kind === 'inbox' ? null : s.id);
export type EditorReq = { type: 'note' | 'task' | 'event' | 'project'; id?: string; initial?: Record<string, unknown> } | null;
interface Toast { id: number; msg: string; action?: { label: string; run: () => void } }

interface Ui {
  sel: Sel; selPath: string; select: (s: Sel, path?: string) => void;
  scope: Scope; setScope: (s: Scope) => void;
  panelOpen: boolean; setPanelOpen: (b: boolean) => void;
  capture: boolean; openCapture: (initial?: { projectId?: string }) => void; closeCapture: () => void; captureInitial?: { projectId?: string };
  editor: EditorReq; edit: (e: EditorReq) => void;
  toast: (msg: string, action?: Toast['action']) => void; toasts: Toast[];
  settings: Record<string, unknown>; setSetting: (k: string, v: unknown) => void;
}
const Ctx = createContext<Ui>(null as unknown as Ui);
export const useUi = () => useContext(Ctx);

export function errMsg(e: unknown): string { return e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e); }

function applyTheme(theme: string, scale: number) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.setProperty('--font-scale', String(scale));
  try { localStorage.setItem('theme', theme); } catch { /* stockage indisponible */ }
}

export function UiProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [sel, setSel] = useState<Sel>(null);
  const [selPath, setSelPath] = useState('');
  const currentPath = () => window.location.hash.replace(/^#/, '').split('?')[0] || '/';
  const select = useCallback((s: Sel, path?: string) => { setSel(s); setSelPath(path ?? currentPath()); }, []);
  const [scopeLocal, setScopeLocal] = useState<string | null>(null);
  const [capture, setCapture] = useState(false); const [captureInitial, setCaptureInitial] = useState<{ projectId?: string }>();
  const [editor, edit] = useState<EditorReq>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const settingsQ = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.getAll() });
  const settings = settingsQ.data ?? {};
  const [panelOpenLocal, setPanelLocal] = useState<boolean | null>(null);
  const panelOpen = panelOpenLocal ?? (settings['ui.contextPanelOpen'] as boolean | undefined) ?? true;
  const rawScope = scopeLocal ?? String(settings['ui.scope'] ?? 'all');
  const scope: Scope = rawScope === 'all' ? { kind: 'all' } : rawScope === 'inbox' ? { kind: 'inbox' } : { kind: 'project', id: rawScope };

  useEffect(() => { return api.on.dataChanged(() => { void qc.invalidateQueries(); }); }, [qc]);
  useEffect(() => { return api.on.quickCaptureOpen(() => { setCaptureInitial(undefined); setCapture(true); }); }, []);
  useEffect(() => {
    applyTheme(String(settings['ui.theme'] ?? 'system'), Number(settings['ui.fontScale'] ?? 1));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const h = () => applyTheme(String(settings['ui.theme'] ?? 'system'), Number(settings['ui.fontScale'] ?? 1));
    mq.addEventListener('change', h); return () => mq.removeEventListener('change', h);
  }, [settings]);

  const toast = useCallback((msg: string, action?: Toast['action']) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 9000 : 4000);
  }, []);
  const setSettingMut = useMutation({ mutationFn: (p: { k: string; v: unknown }) => api.settings.set({ key: p.k, value: p.v }), onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }), onError: (e) => toast(errMsg(e)) });

  const setScope = useCallback((s: Scope) => {
    const v = s.kind === 'project' ? s.id : s.kind;
    setScopeLocal(v); setSettingMut.mutate({ k: 'ui.scope', v });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<Ui>(() => ({
    sel, selPath, select, scope, setScope, panelOpen, setPanelOpen: (b) => { setPanelLocal(b); setSettingMut.mutate({ k: 'ui.contextPanelOpen', v: b }); },
    capture, captureInitial, openCapture: (i) => { setCaptureInitial(i); setCapture(true); }, closeCapture: () => setCapture(false),
    editor, edit, toast, toasts, settings, setSetting: (k, v) => setSettingMut.mutate({ k, v }),
  }), [sel, selPath, select, scope.kind, (scope as { id?: string }).id, setScope, panelOpen, capture, captureInitial, editor, toast, toasts, settings, setSettingMut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Mutation qui invalide tout le cache à la réussite et affiche l'erreur sinon. */
export function useAct<TIn, TOut>(fn: (i: TIn) => Promise<TOut>, opts?: { ok?: (r: TOut) => void; msg?: string }) {
  const qc = useQueryClient(); const ui = useUi();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => { void qc.invalidateQueries(); if (opts?.msg) ui.toast(opts.msg); opts?.ok?.(r); },
    onError: (e) => ui.toast(errMsg(e)),
  });
}

/** Mise à la corbeille avec bouton « Annuler » (restauration immédiate du lot). */
export function useTrash(kind: 'project' | 'note' | 'task' | 'event') {
  const ui = useUi(); const qc = useQueryClient();
  const label = { project: 'Projet', note: 'Note', task: 'Tâche', event: 'Événement' }[kind];
  return useMutation({
    mutationFn: (i: { id: string; v: number; mode?: 'with_content' | 'detach' }) => (kind === 'project' ? api.projects.trash(i) : kind === 'note' ? api.notes.trash(i) : kind === 'task' ? api.tasks.trash(i) : api.events.trash(i)),
    onSuccess: (r) => {
      void qc.invalidateQueries(); ui.select(null);
      ui.toast(`${label} mis à la corbeille`, { label: 'Annuler', run: () => { api.trash.restore({ batchId: r.batchId }).then(() => qc.invalidateQueries()).catch((e) => ui.toast(errMsg(e))); } });
    },
    onError: (e) => ui.toast(errMsg(e)),
  });
}

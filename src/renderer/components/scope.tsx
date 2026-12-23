import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Inbox, Layers, X } from 'lucide-react';
import { api } from '@/services/api';
import { scopeFilter, useUi } from '@/state';
import { ProjectOptions } from './folders';

/** Informations sur le projet actif (nom, filtre API). */
export function useScopeInfo() {
  const { scope } = useUi();
  const id = scope.kind === 'project' ? scope.id : null;
  const proj = useQuery({ queryKey: ['projects', 'get', id], queryFn: () => api.projects.get({ id: id! }), enabled: !!id, retry: false });
  const label = scope.kind === 'all' ? 'Tous les projets' : scope.kind === 'inbox' ? 'Sans projet (À trier)' : proj.data?.name ?? '…';
  return { scope, filter: scopeFilter(scope), projectId: id, label, project: proj.data, missing: !!id && proj.isError };
}

/** Sélecteur permanent (haut de la barre latérale) : change seulement le filtre d'affichage, jamais les données. */
export function ProjectSwitcher() {
  const ui = useUi(); const nav = useNavigate(); const loc = useLocation();
  const list = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.list({}) });
  const info = useScopeInfo();
  // projet actif supprimé (corbeille/purge) : retour automatique à « Tous les projets »
  useEffect(() => { if (info.missing) ui.setScope({ kind: 'all' }); }, [info.missing]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = ui.scope.kind === 'project' ? ui.scope.id : ui.scope.kind;
  const items = list.data?.items ?? [];
  const extra = info.project && !items.some((p) => p.id === info.project!.id) ? info.project : null; // ex. projet archivé ouvert depuis Archives
  const tone = ui.scope.kind === 'project' ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50' : ui.scope.kind === 'inbox' ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40' : 'border-slate-300 dark:border-slate-600';
  const change = (v: string) => {
    const s = v === 'all' ? ({ kind: 'all' } as const) : v === 'inbox' ? ({ kind: 'inbox' } as const) : ({ kind: 'project', id: v } as const);
    ui.setScope(s);
    if (loc.pathname.startsWith('/projects/')) nav(s.kind === 'project' ? `/projects/${s.id}` : '/projects'); // la fiche suit le sélecteur
  };
  return (
    <div className={`mb-3 rounded-lg border p-2 ${tone}`}>
      <label className="block">
        <span className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {ui.scope.kind === 'all' ? <Layers size={12} /> : ui.scope.kind === 'inbox' ? <Inbox size={12} /> : <FolderKanban size={12} />}Projet actif
        </span>
        <select aria-label="Projet actif" className="w-full cursor-pointer rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold outline-none dark:border-slate-600 dark:bg-slate-800" value={value} onChange={(e) => change(e.target.value)}>
          <option value="all">Tous les projets</option>
          <option value="inbox">Sans projet (À trier)</option>
          <ProjectOptions projects={items} extra={extra} />
        </select>
      </label>
      <p className="mt-1 text-[11px] leading-tight text-slate-500">
        {ui.scope.kind === 'all' ? 'Les rubriques montrent tous vos projets.' : ui.scope.kind === 'inbox' ? 'Les rubriques montrent ce qui n\'est rattaché à aucun projet.' : 'Les rubriques montrent uniquement ce projet.'}
      </p>
    </div>
  );
}

/** Bandeau en haut des pages filtrées : dit clairement ce qui est affiché. */
export function ScopeBanner({ what, note }: { what: string; note?: string }) {
  const ui = useUi(); const info = useScopeInfo();
  if (info.scope.kind === 'all') return <p className="text-xs text-slate-500">{what} — tous les projets{note ? ` · ${note}` : ''}</p>;
  const tone = info.scope.kind === 'inbox' ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200';
  return (
    <div className={`inline-flex flex-wrap items-center gap-2 rounded-full px-3 py-1 text-sm ${tone}`}>
      {info.scope.kind === 'inbox' ? <Inbox size={14} /> : <FolderKanban size={14} />}
      <span>{what} : <b>{info.label}</b></span>
      <button type="button" className="inline-flex items-center gap-1 rounded-full px-1.5 text-xs underline" onClick={() => ui.setScope({ kind: 'all' })} title="Revenir à tous les projets"><X size={12} />tous les projets</button>
    </div>
  );
}

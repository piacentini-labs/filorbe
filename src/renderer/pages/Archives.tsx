import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import { api } from '@/services/api';
import { useAct, useUi } from '@/state';
import { Badge, Button, Empty, Modal, card, fmtBytes, fmtDateTime, input } from '@/components/ui';
import { NoteCard, ProjectCard, TaskRow } from '@/components/entities';
import { ProjectOptions } from '@/components/folders';
import type { TrashItemDto } from '@shared/dto';

type Tab = 'projects' | 'notes' | 'tasks' | 'trash';

type Sel = { batchIds: string[] } | { all: true };
function PurgeDialog({ sel, onClose }: { sel: Sel; onClose: () => void }) {
  const ui = useUi();
  const prev = useQuery({ queryKey: ['trash', 'purgePreview', JSON.stringify(sel)], queryFn: () => api.trash.purgePreview(sel), gcTime: 0, staleTime: 0 });
  const [phrase, setPhrase] = useState('');
  const purge = useAct(() => api.trash.purge({ purgeToken: prev.data!.purgeToken, confirmation: 'SUPPRIMER' }), { ok: (r) => { ui.toast(`${r.purged.length} élément(s) supprimé(s) définitivement`); onClose(); } });
  const p = prev.data;
  return (
    <Modal title="Supprimer définitivement" onClose={onClose}>
      {prev.isError && <p className="text-sm text-red-600">{(prev.error as Error).message}</p>}
      {p && <>
        <p className="mb-2 text-sm"><b>Cette action est irréversible.</b> Seront effacés : {p.counts.roots} élément(s) racine, dont {p.counts.notes} note(s), {p.counts.tasks} tâche(s), {p.counts.events} événement(s)
          {p.counts.attachments ? `, ${p.counts.attachments} pièce(s) jointe(s) (${fmtBytes(p.totalBytes)})` : ''}.</p>
        {p.labels.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-slate-600 dark:text-slate-300">{p.labels.slice(0, 6).map((l, i) => <li key={i}>{l}</li>)}</ul>}
        <p className="mb-3 rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">Les sauvegardes déjà créées peuvent encore contenir ces données jusqu'à leur expiration. L'historique des opérations est conservé (sans le contenu).</p>
        <label className="block text-sm">Tapez <b>SUPPRIMER</b> pour confirmer<input className={input + ' mt-1'} value={phrase} onChange={(e) => setPhrase(e.target.value)} autoFocus /></label>
        <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button variant="danger" disabled={phrase !== 'SUPPRIMER' || purge.isPending} onClick={() => purge.mutate(undefined as never)}>Supprimer définitivement</Button></div>
      </>}
    </Modal>
  );
}

function TrashRow({ t, checked, onCheck, onPurge }: { t: TrashItemDto; checked: boolean; onCheck: () => void; onPurge: () => void }) {
  const ui = useUi();
  const restore = useAct((strategy: 'default' | 'to_inbox') => api.trash.restore({ batchId: t.batchId, strategy }), { msg: 'Restauré' });
  const type = { project: 'Projet', note: 'Note', task: 'Tâche', event: 'Événement', attachment: 'Pièce jointe' }[t.rootType];
  const c = t.counts; const extra = [c.notes && `${c.notes} note(s)`, c.tasks && `${c.tasks} tâche(s)`, c.events && `${c.events} événement(s)`].filter(Boolean).join(', ');
  const canInbox = t.parentInTrash && ['note', 'task', 'event'].includes(t.rootType);
  return (
    <div className={card + ' flex items-center gap-3 !p-3'}>
      <input type="checkbox" aria-label="Sélectionner" checked={checked} onChange={onCheck} />
      <div className="min-w-0 flex-1"><div className="truncate font-medium">{t.label}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500"><Badge>{type}</Badge>{t.mode === 'detach' && <Badge>contenu conservé</Badge>}{extra && <span>{extra} (parti{extra.includes(',') ? 's' : ''} avec lui)</span>}<span>supprimé le {fmtDateTime(t.deletedAt)}</span>{t.parentInTrash && <span className="text-amber-600">projet d'origine en corbeille</span>}</div></div>
      {canInbox ? <Button variant="outline" onClick={() => restore.mutate('to_inbox')}><RotateCcw size={14} />Restaurer dans « À trier »</Button> : <Button variant="outline" disabled={t.parentInTrash} onClick={() => restore.mutate('default')}><RotateCcw size={14} />Restaurer</Button>}
      <Button variant="ghost" aria-label="Supprimer définitivement" onClick={onPurge}><Trash2 size={15} className="text-red-600" /></Button>
      <span className="hidden">{ui.sel?.id}</span>
    </div>
  );
}

function Trash() {
  const list = useQuery({ queryKey: ['trash', 'list'], queryFn: () => api.trash.list({ limit: 200 }) });
  const stats = useQuery({ queryKey: ['trash', 'stats'], queryFn: () => api.trash.stats() });
  const [checked, setChecked] = useState<Set<string>>(new Set()); const [purge, setPurge] = useState<Sel | null>(null);
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-slate-500">{stats.data ? `${stats.data.batches} élément(s) — ${fmtBytes(stats.data.totalBytes)} de pièces jointes. ` : ''}Rien n'est supprimé automatiquement.</p>
        <div className="ml-auto flex gap-2"><Button variant="outline" disabled={!checked.size} onClick={() => setPurge({ batchIds: [...checked] })}>Supprimer la sélection</Button><Button variant="danger" disabled={!items.length} onClick={() => setPurge({ all: true })}>Vider la corbeille</Button></div></div>
      {items.length ? items.map((t) => <TrashRow key={t.batchId} t={t} checked={checked.has(t.batchId)} onCheck={() => setChecked((s) => { const n = new Set(s); n.has(t.batchId) ? n.delete(t.batchId) : n.add(t.batchId); return n; })} onPurge={() => setPurge({ batchIds: [t.batchId] })} />) : <Empty>La corbeille est vide.</Empty>}
      {purge && <PurgeDialog sel={purge} onClose={() => { setPurge(null); setChecked(new Set()); }} />}
    </div>
  );
}

export function ArchivesPage() {
  const [tab, setTab] = useState<Tab>('projects');
  // Filtre PROPRE aux Archives : indépendant du « Projet actif » de la barre latérale ; revient à « Tous les projets » à chaque ouverture de la page.
  const [filter, setFilter] = useState('all');
  const pf: string | null | undefined = filter === 'all' ? undefined : filter === 'inbox' ? null : filter;
  const live = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.list({}) });
  const archivedProjects = useQuery({ queryKey: ['projects', 'list', 'archived'], queryFn: () => api.projects.list({ archived: true }) });
  const filterable = tab === 'notes' || tab === 'tasks';
  const projects = useQuery({ queryKey: ['projects', 'list', 'archived'], queryFn: () => api.projects.list({ archived: true }), enabled: tab === 'projects' });
  const notes = useQuery({ queryKey: ['notes', 'list', 'archived', String(pf)], queryFn: () => api.notes.list({ archived: true, limit: 100, projectId: pf }), enabled: tab === 'notes' });
  const tasks = useQuery({ queryKey: ['tasks', 'list', 'done', String(pf)], queryFn: () => api.tasks.list({ view: 'done', projectId: pf }), enabled: tab === 'tasks' });
  const T: [Tab, string][] = [['projects', 'Projets archivés'], ['notes', 'Notes archivées'], ['tasks', 'Tâches terminées'], ['trash', 'Corbeille']];
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-2xl font-bold">Archives</h1>
      <div role="tablist" className="flex gap-1 border-b border-slate-200 dark:border-slate-700">{T.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-indigo-600 font-semibold text-indigo-600' : 'text-slate-500'}`}>{l}</button>)}</div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-medium">Filtrer par projet
          <select aria-label="Filtre des archives" disabled={!filterable} value={filterable ? filter : 'all'} onChange={(e) => setFilter(e.target.value)} className={input + ' w-64 font-semibold disabled:cursor-not-allowed disabled:opacity-50'}>
            <option value="all">Tous les projets</option><option value="inbox">Sans projet (À trier)</option>
            <ProjectOptions projects={live.data?.items ?? []} />
            {!!archivedProjects.data?.items.length && <optgroup label="Projets archivés">{archivedProjects.data.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
          </select>
        </label>
        <p className="text-xs text-slate-500">{tab === 'projects' ? 'Liste générale : tous les projets archivés (non filtrable).' : tab === 'trash' ? 'Corbeille générale : tous les projets (non filtrable).' : 'Ce filtre est propre aux Archives : il ne change pas le projet actif de la barre latérale.'}</p>
      </div>
      {tab === 'projects' && (projects.data?.items.length ? <div className="grid gap-4 sm:grid-cols-2">{projects.data.items.map((p) => <ProjectCard key={p.id} p={p} />)}</div> : <Empty>Aucun projet archivé.</Empty>)}
      {tab === 'notes' && (notes.data?.items.length ? <div className="space-y-2">{notes.data.items.map((n) => <NoteCard key={n.id} n={n} showProject={filter === 'all'} />)}</div> : <Empty>Aucune note archivée{filter !== 'all' ? ' pour ce filtre' : ''}.</Empty>)}
      {tab === 'tasks' && (tasks.data?.items.length ? <div className="space-y-2">{tasks.data.items.map((t) => <TaskRow key={t.id} t={t} showProject={filter === 'all'} />)}</div> : <Empty>Aucune tâche terminée{filter !== 'all' ? ' pour ce filtre' : ''}.</Empty>)}
      {tab === 'trash' && <Trash />}
    </div>
  );
}

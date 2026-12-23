import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ChevronRight, Download, Folder, FolderPlus, Layers, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '@/services/api';
import { useAct, useUi } from '@/state';
import { Badge, Button, Empty, L, Modal, PRIORITY_COLOR, fmtDateTime, input } from '@/components/ui';
import { NoteCard, ProjectCard, TaskRow } from '@/components/entities';
import { FolderSelect, groupByFolder, useFolders, type Group } from '@/components/folders';
import type { FolderDto, ProjectDto } from '@shared/dto';
import { Attachments } from '@/components/Attachments';
import { Markdown } from '@/components/Markdown';
import { fmtDate } from '@/components/ui';

function FolderNameDialog({ folder, onClose }: { folder?: FolderDto; onClose: () => void }) {
  const ui = useUi(); const [name, setName] = useState(folder?.name ?? '');
  const mut = useAct(() => (folder ? api.folders.rename({ id: folder.id, name }) : api.folders.create({ name })), { ok: () => { ui.toast(folder ? 'Dossier renommé' : 'Dossier créé'); onClose(); } });
  return (
    <Modal title={folder ? 'Renommer le dossier' : 'Nouveau dossier'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); mut.mutate(undefined as never); }} className="space-y-3">
        <label className="block text-sm font-medium">Nom du dossier<input className={input + ' mt-1'} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus required placeholder="Ex. : Développement, Documentation, Démonstration…" /></label>
        {mut.error && <p className="text-sm text-red-600">{(mut.error as Error).message}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" disabled={mut.isPending || !name.trim()}>{folder ? 'Renommer' : 'Créer le dossier'}</Button></div>
      </form>
    </Modal>
  );
}

function DeleteFolderDialog({ folder, onClose }: { folder: FolderDto; onClose: () => void }) {
  const ui = useUi();
  const mut = useAct(() => api.folders.delete({ id: folder.id }), { ok: (r) => { ui.toast(`Dossier supprimé — ${r.movedProjects} projet(s) conservé(s) dans « Sans dossier »`); onClose(); } });
  return (
    <Modal title="Supprimer le dossier" onClose={onClose}>
      <p className="mb-2 text-sm">Le dossier « <b>{folder.name}</b> » va être supprimé.</p>
      <p className="mb-4 rounded-md bg-emerald-50 p-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">Aucun projet n'est supprimé : ses projets (notes, tâches, événements compris) sont conservés et rangés dans « Sans dossier ».</p>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button variant="danger" disabled={mut.isPending} onClick={() => mut.mutate(undefined as never)}>Supprimer le dossier seulement</Button></div>
    </Modal>
  );
}

function FolderMenu({ onRename, onDelete, onClose }: { onRename: () => void; onDelete: () => void; onClose: () => void }) {
  useEffect(() => { const h = () => onClose(); window.addEventListener('click', h); window.addEventListener('keydown', (e) => e.key === 'Escape' && onClose(), { once: true }); return () => window.removeEventListener('click', h); }, [onClose]);
  const item = 'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800';
  return (
    <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <button role="menuitem" className={item} onClick={onRename}><Pencil size={13} />Renommer…</button>
      <button role="menuitem" className={item + ' text-red-600'} onClick={onDelete}><Trash2 size={13} />Supprimer le dossier…</button>
    </div>
  );
}

function ProjectTile({ p, active, folderId }: { p: ProjectDto; active: boolean; folderId: string | null }) {
  const move = useAct((f: string | null) => api.projects.setFolder({ id: p.id, folderId: f }), { msg: 'Projet déplacé' });
  return (
    <div draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-monespace-project', p.id); e.dataTransfer.effectAllowed = 'move'; }} className="space-y-1" data-project-tile={p.name}>
      <ProjectCard p={p} active={active} />
      <label className="flex items-center gap-1.5 px-1 text-xs text-slate-500"><span>Déplacer vers</span><FolderSelect label={`Déplacer « ${p.name} » vers un dossier`} value={folderId} onChange={(f) => move.mutate(f)} className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1 py-0.5 text-xs dark:border-slate-600 dark:bg-slate-800" /></label>
    </div>
  );
}

function FolderSection({ g, idx, total, activeId, onRename, onDelete }: { g: Group; idx: number; total: number; activeId: string | null; onRename: (f: FolderDto) => void; onDelete: (f: FolderDto) => void }) {
  const ui = useUi(); const f = g.folder; const [over, setOver] = useState(false); const [menu, setMenu] = useState(false);
  const loose = !f; const collapsed = f ? f.collapsed : ui.settings['ui.looseCollapsed'] === true;
  const toggle = useAct(async () => { if (f) await api.folders.setCollapsed({ id: f.id, collapsed: !f.collapsed }); else await api.settings.set({ key: 'ui.looseCollapsed', value: !collapsed }); });
  const move = useAct((d: 'up' | 'down') => api.folders.move({ id: f!.id, direction: d }));
  const drop = useAct((pid: string) => api.projects.setFolder({ id: pid, folderId: f?.id ?? null }), { msg: f ? `Projet rangé dans « ${f.name} »` : 'Projet rangé dans « Sans dossier »' });
  const name = f ? f.name : 'Sans dossier';
  const icon = 'rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700';
  return (
    <section data-folder={name} aria-label={`Dossier ${name}`} onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-monespace-project')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); const pid = e.dataTransfer.getData('application/x-monespace-project'); if (pid) { e.preventDefault(); drop.mutate(pid); } }}
      className={`rounded-xl border p-3 transition-colors ${over ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/40'}`}>
      <header className="relative flex items-center gap-2" onContextMenu={(e) => { if (f) { e.preventDefault(); setMenu(true); } }}>
        <button className={icon} aria-expanded={!collapsed} aria-label={`${collapsed ? 'Déplier' : 'Replier'} le dossier ${name}`} onClick={() => toggle.mutate(undefined as never)}>{collapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}</button>
        {loose ? <Layers size={17} className="text-slate-500" /> : <Folder size={17} className="text-indigo-600" />}
        <h2 className="text-base font-bold uppercase tracking-wide">{name}</h2>
        <Badge>{g.projects.length} projet{g.projects.length > 1 ? 's' : ''}</Badge>
        <div className="ml-auto flex items-center gap-1">
          {f && <>
            <button className={icon} aria-label={`Monter le dossier ${name}`} disabled={idx === 0} onClick={() => move.mutate('up')}><ArrowUp size={15} /></button>
            <button className={icon} aria-label={`Descendre le dossier ${name}`} disabled={idx === total - 1} onClick={() => move.mutate('down')}><ArrowDown size={15} /></button>
          </>}
          <Button variant="outline" onClick={() => ui.edit({ type: 'project', initial: { folderId: f?.id ?? null } })}><Plus size={14} />Projet ici</Button>
          {f && <div className="relative"><button className={icon} aria-label={`Actions du dossier ${name}`} aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); setMenu((m) => !m); }}><MoreHorizontal size={17} /></button>
            {menu && <FolderMenu onClose={() => setMenu(false)} onRename={() => { setMenu(false); onRename(f); }} onDelete={() => { setMenu(false); onDelete(f); }} />}</div>}
        </div>
      </header>
      {!collapsed && (g.projects.length
        ? <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{g.projects.map((p) => <ProjectTile key={p.id} p={p} folderId={f?.id ?? null} active={activeId === p.id} />)}</div>
        : <p className="mt-2 px-2 text-sm text-slate-500">{loose ? 'Aucun projet non classé.' : 'Dossier vide — glissez un projet ici, ou utilisez « Projet ici » pour en créer un.'}</p>)}
    </section>
  );
}

export function ProjectsPage() {
  const ui = useUi();
  const [status, setStatus] = useState(''); const [text, setText] = useState('');
  const [dlg, setDlg] = useState<{ kind: 'new' } | { kind: 'rename' | 'delete'; f: FolderDto } | null>(null);
  const q = useQuery({ queryKey: ['projects', 'list', status, text], queryFn: () => api.projects.list({ status: status ? [status] : undefined, text: text || undefined }) });
  const folders = useFolders();
  const filtering = !!status || !!text;
  const groups = groupByFolder(q.data?.items ?? [], folders.data ?? [], !filtering).filter((g) => g.folder || g.projects.length || !filtering);
  const activeId = ui.scope.kind === 'project' ? ui.scope.id : null;
  const total = q.data?.items.length ?? 0;
  const nFolders = folders.data?.length ?? 0;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Mes projets</h1>
        <input className={input + ' max-w-xs'} placeholder="Filtrer par nom" aria-label="Filtrer par nom" value={text} onChange={(e) => setText(e.target.value)} />
        <select className={input + ' max-w-[11rem]'} aria-label="Filtrer par statut" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous les statuts</option>{Object.entries(L.projectStatus).filter(([k]) => k !== 'archived').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={() => setDlg({ kind: 'new' })}><FolderPlus size={15} />Nouveau dossier</Button>
          <Button onClick={() => ui.edit({ type: 'project' })}><Plus size={15} />Nouveau projet</Button>
        </div>
      </div>
      <p className="text-xs text-slate-500">{total} projet(s) dans {nFolders} dossier(s). Glissez un projet sur un dossier pour le ranger (ou utilisez « Déplacer vers »). Cliquer sur un projet l'ouvre et le définit comme <b>projet actif</b>. Ranger ou déplacer un projet ne modifie pas son contenu.</p>
      {total === 0 && nFolders === 0 && !filtering ? <Empty>Aucun projet. Créez un dossier et un projet pour commencer.</Empty> : (
        <div className="space-y-4">{groups.map((g, i) => <FolderSection key={g.folder?.id ?? 'none'} g={g} idx={i} total={nFolders} activeId={activeId} onRename={(f) => setDlg({ kind: 'rename', f })} onDelete={(f) => setDlg({ kind: 'delete', f })} />)}</div>
      )}
      {dlg?.kind === 'new' && <FolderNameDialog onClose={() => setDlg(null)} />}
      {dlg?.kind === 'rename' && <FolderNameDialog folder={dlg.f} onClose={() => setDlg(null)} />}
      {dlg?.kind === 'delete' && <DeleteFolderDialog folder={dlg.f} onClose={() => setDlg(null)} />}
    </div>
  );
}

type Tab = 'overview' | 'journal' | 'notes' | 'tasks' | 'events' | 'history';
const TABS: [Tab, string][] = [['overview', 'Présentation'], ['journal', 'Carnet de bord'], ['notes', 'Notes'], ['tasks', 'Tâches'], ['events', 'Événements'], ['history', 'Historique']];

function NoteList({ projectId, kind }: { projectId: string; kind: 'observation' | 'note' }) {
  const [category, setCategory] = useState(''); const [text, setText] = useState(''); const [status, setStatus] = useState('');
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories.list() });
  const q = useInfiniteQuery({
    queryKey: ['notes', 'list', projectId, kind, category, text, status], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.notes.list({ projectId, kind, category: category || undefined, text: text || undefined, status: status || undefined, cursor: pageParam, limit: 30 }),
    getNextPageParam: (l) => l.nextCursor ?? undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input className={input + ' max-w-xs'} placeholder="Rechercher un mot…" value={text} onChange={(e) => setText(e.target.value)} />
        {kind === 'observation' && <select className={input + ' max-w-[12rem]'} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Toutes catégories</option>{cats.data?.filter((c) => c.scope === 'note').map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select>}
        <select className={input + ' max-w-[9rem]'} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous statuts</option><option value="open">Ouverts</option><option value="resolved">Résolus</option></select>
      </div>
      {items.length ? items.map((n) => <NoteCard key={n.id} n={n} />) : <Empty>Rien ici pour l'instant.</Empty>}
      {q.hasNextPage && <Button variant="outline" onClick={() => q.fetchNextPage()}>Charger plus ancien</Button>}
    </div>
  );
}

export function ProjectDetail() {
  const { id = '' } = useParams(); const ui = useUi();
  const [tab, setTab] = useState<Tab>('journal');
  useEffect(() => { if (!(ui.scope.kind === 'project' && ui.scope.id === id)) ui.setScope({ kind: 'project', id }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = useQuery({ queryKey: ['projects', 'get', id], queryFn: () => api.projects.get({ id }), retry: false });
  const tasks = useQuery({ queryKey: ['tasks', 'list', 'all', id], queryFn: () => api.tasks.list({ view: 'all', projectId: id }), enabled: tab === 'tasks' });
  const done = useQuery({ queryKey: ['tasks', 'list', 'done', id], queryFn: () => api.tasks.list({ view: 'done', projectId: id }), enabled: tab === 'tasks' });
  const events = useQuery({ queryKey: ['events', 'project', id], queryFn: () => api.events.listRange({ from: new Date(Date.now() - 365 * 864e5).toISOString(), to: new Date(Date.now() + 365 * 864e5).toISOString(), projectId: id }), enabled: tab === 'events' });
  const history = useQuery({ queryKey: ['activity', 'list', id], queryFn: () => api.activity.list({ projectId: id, limit: 100 }), enabled: tab === 'history' });
  const setStatus = useAct((status: string) => api.projects.setStatus({ id, v: p.data!.version, status }));
  const setAi = useAct((access: string) => api.projects.setAiAccess({ id, access }), { msg: 'Accès IA enregistré' });
  const exp = useAct((scope: 'full' | 'open_tasks') => api.exports.run({ projectId: id, scope }), { msg: 'Export créé (dossier ouvert dans l\'Explorateur)' });
  if (p.isError) return <Empty>Projet introuvable. <Link className="text-indigo-600 underline" to="/projects">Retour</Link></Empty>;
  const pr = p.data;
  if (!pr) return <Empty>Chargement…</Empty>;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to="/projects" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"><ArrowLeft size={14} />Mes projets</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-bold">{pr.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2"><Badge>{L.projectStatus[pr.status]}</Badge><Badge className={PRIORITY_COLOR[pr.priority]}>{L.priority[pr.priority]}</Badge>{pr.progress !== null && <Badge>{pr.progress} %</Badge>}</div></div>
        <div className="flex flex-wrap gap-2">
          {pr.status !== 'archived' && <select aria-label="Changer le statut" className={input + ' w-auto'} value={pr.status} onChange={(e) => setStatus.mutate(e.target.value)}>{Object.entries(L.projectStatus).filter(([k]) => k !== 'archived').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          <label className="flex items-center gap-1 text-xs text-slate-500">Accès IA<select aria-label="Accès IA du projet" className={input + ' w-auto'} value={pr.aiAccess} onChange={(e) => setAi.mutate(e.target.value)}><option value="none">Aucun (invisible)</option><option value="read">Lecture</option><option value="propose">Lecture + propositions</option></select></label>
          <Button variant="outline" onClick={() => ui.select({ type: 'project', id })}>Détails</Button>
          <Button variant="outline" onClick={() => exp.mutate('full')}><Download size={14} />Exporter pour Claude</Button>
        </div>
      </div>
      <div role="tablist" className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-indigo-600 font-semibold text-indigo-600' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>{l}</button>)}
      </div>
      {tab === 'overview' && <div className="space-y-4"><p>{pr.description || <em className="text-slate-500">Pas de description.</em>}</p><h3 className="font-semibold">Notes générales</h3><Markdown>{pr.notesMd || '*Aucune note générale.*'}</Markdown><Attachments ownerType="project" ownerId={id} /><p className="text-xs text-slate-500">Créé le {fmtDateTime(pr.createdAt)}</p></div>}
      {tab === 'journal' && <div className="space-y-3"><Button onClick={() => ui.edit({ type: 'note', initial: { projectId: id, kind: 'observation' } })}><Plus size={14} />Ajouter une observation</Button><NoteList projectId={id} kind="observation" /></div>}
      {tab === 'notes' && <div className="space-y-3"><Button onClick={() => ui.edit({ type: 'note', initial: { projectId: id, kind: 'note' } })}><Plus size={14} />Nouvelle note</Button><NoteList projectId={id} kind="note" /></div>}
      {tab === 'tasks' && <div className="space-y-3"><Button onClick={() => ui.edit({ type: 'task', initial: { projectId: id } })}><Plus size={14} />Nouvelle tâche</Button>
        {tasks.data?.items.length ? tasks.data.items.map((t) => <TaskRow key={t.id} t={t} />) : <Empty>Aucune tâche ouverte.</Empty>}
        {!!done.data?.items.length && <><h3 className="pt-2 text-sm font-semibold text-slate-500">Terminées</h3>{done.data.items.map((t) => <TaskRow key={t.id} t={t} />)}</>}</div>}
      {tab === 'events' && <div className="space-y-2"><Button onClick={() => ui.edit({ type: 'event', initial: { projectId: id } })}><Plus size={14} />Nouvel événement</Button>
        {events.data?.length ? events.data.map((e) => <button key={e.id} onClick={() => ui.select({ type: 'event', id: e.id })} className="flex w-full justify-between rounded-lg border border-slate-200 bg-white p-3 text-left text-sm dark:border-slate-700 dark:bg-slate-900"><span>{e.title}</span><span className="text-slate-500">{e.allDay ? fmtDate(e.startDate) : fmtDateTime(e.startAt)}</span></button>) : <Empty>Aucun événement.</Empty>}</div>}
      {tab === 'history' && (history.data?.items.length ? <ul className="space-y-1 text-sm">{history.data.items.map((a) => <li key={a.id} className="flex justify-between gap-3 border-b border-slate-100 py-1 dark:border-slate-800"><span>{a.summary}</span><span className="shrink-0 text-xs text-slate-500">{fmtDateTime(a.occurredAt)}</span></li>)}</ul> : <Empty>Aucune activité.</Empty>)}
    </div>
  );
}

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Archive, CalendarPlus, CheckCircle2, Circle, ListTodo, Pencil, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { api } from '@/services/api';
import { useAct, useTrash, useUi } from '@/state';
import { Badge, Button, Empty, L, PRIORITY_COLOR, fmtDate, fmtDateTime, Modal } from './ui';
import { Markdown } from './Markdown';
import { Attachments } from './Attachments';
import type { EventDto, NoteDto, ProjectDto, TaskDto } from '@shared/dto';

/** Libellé français d'une catégorie (le code technique reste en base). */
export function CategoryLabel({ code }: { code: string }) {
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories.list() });
  return <>{cats.data?.find((c) => c.scope === 'note' && c.code === code)?.label ?? code}</>;
}

export function NoteCard({ n, showProject }: { n: NoteDto; showProject?: boolean }) {
  const ui = useUi();
  const active = ui.sel?.type === 'note' && ui.sel.id === n.id;
  return (
    <button type="button" onClick={() => ui.select({ type: 'note', id: n.id })} className={`block w-full rounded-lg border p-3 text-left transition-colors ${active ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{n.title || n.bodyMd.slice(0, 70) || '(sans titre)'}</span>
        <Badge>{L.kind[n.kind]}</Badge>
        {n.category && <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200"><CategoryLabel code={n.category} /></Badge>}
        {n.status === 'resolved' && <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">Résolu</Badge>}
        {showProject && n.projectName && <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200">{n.projectName}</Badge>}
      </div>
      <div className="mt-1 text-xs text-slate-500">{fmtDateTime(n.createdAt)}{n.tags.length ? ' · ' + n.tags.map((t) => '#' + t).join(' ') : ''}</div>
      {n.title && n.bodyMd && <p className="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">{n.bodyMd}</p>}
    </button>
  );
}

export function TaskRow({ t, showProject = true }: { t: TaskDto; showProject?: boolean }) {
  const ui = useUi();
  const toggle = useAct((done: boolean) => api.tasks.setStatus({ id: t.id, v: t.version, status: done ? 'done' : 'todo' }));
  const overdue = t.dueDate && t.status !== 'done' && t.status !== 'cancelled' && t.dueDate < new Date().toLocaleDateString('sv-SE');
  return (
    <div className={`flex items-center gap-3 rounded-lg border p-2.5 ${ui.sel?.id === t.id ? 'border-indigo-500' : 'border-slate-200 dark:border-slate-700'} bg-white dark:bg-slate-900`}>
      <button type="button" aria-label={t.status === 'done' ? 'Rouvrir' : 'Terminer'} onClick={() => toggle.mutate(t.status !== 'done')} className="text-slate-400 hover:text-emerald-600">
        {t.status === 'done' ? <CheckCircle2 size={20} className="text-emerald-600" /> : <Circle size={20} />}
      </button>
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => ui.select({ type: 'task', id: t.id })}>
        <div className={`truncate font-medium ${t.status === 'done' || t.status === 'cancelled' ? 'text-slate-400 line-through' : ''}`}>{t.title}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {showProject && t.projectName && <span>{t.projectName}</span>}
          {t.dueDate && <span className={overdue ? 'font-semibold text-red-600' : ''}>{fmtDate(t.dueDate)}{t.dueTime ? ' ' + t.dueTime : ''}</span>}
          {t.status !== 'todo' && t.status !== 'done' && <Badge>{L.taskStatus[t.status]}</Badge>}
          {t.scheduled && <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200">planifiée</Badge>}
        </div>
      </button>
      <Badge className={PRIORITY_COLOR[t.priority]}>{L.priority[t.priority]}</Badge>
    </div>
  );
}

/** Ouvrir un projet = le choisir comme projet actif (filtre d'affichage uniquement) et ouvrir sa fiche. */
export function ProjectCard({ p, active }: { p: ProjectDto; active?: boolean }) {
  const ui = useUi();
  return (
    <a href={`#/projects/${p.id}`} onClick={() => ui.setScope({ kind: 'project', id: p.id })} className={`block rounded-lg border bg-white p-4 transition-colors hover:border-indigo-400 dark:bg-slate-900 ${active ? 'border-indigo-500 ring-2 ring-indigo-300 dark:ring-indigo-800' : 'border-slate-200 dark:border-slate-700'}`}>
      <div className="flex items-center justify-between gap-2"><h3 className="truncate font-semibold">{p.name}{active && <span className="ml-2 text-xs font-normal text-indigo-600">● projet actif</span>}</h3><Badge className={PRIORITY_COLOR[p.priority]}>{L.priority[p.priority]}</Badge></div>
      <div className="mt-1 text-xs text-slate-500">{L.projectStatus[p.status]} · {p.counts.openTasks} tâche(s) ouverte(s) · {p.counts.notes} note(s)</div>
      {p.progress !== null && <div className="mt-2 h-1.5 rounded bg-slate-200 dark:bg-slate-700"><div className="h-1.5 rounded bg-indigo-600" style={{ width: `${p.progress}%` }} /></div>}
    </a>
  );
}

function ConfirmTrashProject({ p, onClose }: { p: ProjectDto; onClose: () => void }) {
  const prev = useQuery({ queryKey: ['projects', 'trashPreview', p.id], queryFn: () => api.projects.trashPreview({ id: p.id }) });
  const trash = useTrash('project');
  const [mode, setMode] = useState<'with_content' | 'detach'>('with_content');
  const c = prev.data;
  return (
    <Modal title="Mettre le projet à la corbeille" onClose={onClose}>
      <p className="mb-3 text-sm">« {p.name} » sera placé dans la corbeille ; vous pourrez le restaurer.</p>
      {c && <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">{c.notes} note(s), {c.tasks} tâche(s), {c.events} événement(s).</p>}
      <div className="mb-4 space-y-2 text-sm">
        <label className="flex gap-2"><input type="radio" checked={mode === 'with_content'} onChange={() => setMode('with_content')} /><span><b>Avec son contenu</b> — tout part dans la corbeille et revient d'un bloc.</span></label>
        <label className="flex gap-2"><input type="radio" checked={mode === 'detach'} onChange={() => setMode('detach')} /><span><b>Garder le contenu</b> — notes dans « À trier », tâches et événements sans projet.</span></label>
      </div>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button variant="danger" onClick={() => trash.mutate({ id: p.id, v: p.version, mode }, { onSuccess: onClose })}>Mettre à la corbeille</Button></div>
    </Modal>
  );
}

/** Panneau contextuel droit : détail de l'élément sélectionné (§CdC 3.3). */
export function ContextPanel() {
  const ui = useUi();
  const s = ui.sel;
  const note = useQuery({ queryKey: ['notes', 'get', s?.id], queryFn: () => api.notes.get({ id: s!.id }), enabled: s?.type === 'note', retry: false });
  const task = useQuery({ queryKey: ['tasks', 'get', s?.id], queryFn: () => api.tasks.get({ id: s!.id }), enabled: s?.type === 'task', retry: false });
  const event = useQuery({ queryKey: ['events', 'get', s?.id], queryFn: () => api.events.get({ id: s!.id }), enabled: s?.type === 'event', retry: false });
  const project = useQuery({ queryKey: ['projects', 'get', s?.id], queryFn: () => api.projects.get({ id: s!.id }), enabled: s?.type === 'project', retry: false });
  const trashNote = useTrash('note'); const trashTask = useTrash('task'); const trashEvent = useTrash('event');
  const [confirmProject, setConfirmProject] = useState(false);
  const resolve = useAct((i: { n: NoteDto; status: 'open' | 'resolved' }) => api.notes.setStatus({ id: i.n.id, v: i.n.version, status: i.status }));
  const toTask = useAct((n: NoteDto) => api.tasks.createFromNote({ noteId: n.id }), { msg: 'Tâche créée depuis l\'observation' });
  const archiveNote = useAct((n: NoteDto) => (n.archivedAt ? api.notes.unarchive : api.notes.archive)({ id: n.id, v: n.version }));
  const setTaskStatus = useAct((i: { t: TaskDto; status: string }) => api.tasks.setStatus({ id: i.t.id, v: i.t.version, status: i.status }));
  const archiveProject = useAct((p: ProjectDto) => (p.status === 'archived' ? api.projects.restore : api.projects.archive)({ id: p.id, v: p.version }));
  const revisions = useQuery({ queryKey: ['notes', 'revisions', s?.id], queryFn: () => api.notes.revisions({ id: s!.id }), enabled: s?.type === 'note' && !!note.data });

  if (!s) return <Empty>Sélectionnez un élément pour en voir le détail.</Empty>;
  const gone = (s.type === 'note' && note.isError) || (s.type === 'task' && task.isError) || (s.type === 'event' && event.isError) || (s.type === 'project' && project.isError);
  if (gone) return <Empty>Cet élément n'est plus disponible.</Empty>;

  if (s.type === 'note' && note.data) {
    const n = note.data;
    return (
      <div className="space-y-3 p-4">
        <div><div className="text-xs uppercase text-slate-500">{L.kind[n.kind]} · {fmtDateTime(n.createdAt)}</div><h2 className="text-lg font-semibold">{n.title || '(sans titre)'}</h2></div>
        <div className="flex flex-wrap gap-1.5">
          {n.category && <Badge><CategoryLabel code={n.category} /></Badge>}<Badge>{L.noteStatus[n.status]}</Badge>
          {n.projectName ? <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200">{n.projectName}</Badge> : <Badge className="bg-amber-100 text-amber-800">À trier</Badge>}
          {n.tags.map((t) => <Badge key={t}>#{t}</Badge>)}
        </div>
        <Markdown>{n.bodyMd}</Markdown>
        <Attachments ownerType="note" ownerId={n.id} />
        {n.updatedAt !== n.createdAt && <p className="text-xs text-slate-500">Modifiée le {fmtDateTime(n.updatedAt)}{revisions.data?.length ? ` · ${revisions.data.length} révision(s)` : ''}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="outline" onClick={() => ui.edit({ type: 'note', id: n.id })}><Pencil size={14} />Modifier</Button>
          <Button variant="outline" onClick={() => resolve.mutate({ n, status: n.status === 'open' ? 'resolved' : 'open' })}><CheckCircle2 size={14} />{n.status === 'open' ? 'Marquer résolu' : 'Rouvrir'}</Button>
          <Button variant="outline" onClick={() => toTask.mutate(n)}><ListTodo size={14} />Transformer en tâche</Button>
          <Button variant="outline" onClick={() => archiveNote.mutate(n)}><Archive size={14} />{n.archivedAt ? 'Désarchiver' : 'Archiver'}</Button>
          <Button variant="ghost" onClick={() => trashNote.mutate({ id: n.id, v: n.version })}><Trash2 size={14} />Corbeille</Button>
        </div>
        {n.linkedTaskIds.length > 0 && <p className="text-xs text-slate-500">{n.linkedTaskIds.length} tâche(s) liée(s)</p>}
      </div>
    );
  }
  if (s.type === 'task' && task.data) {
    const t = task.data;
    return (
      <div className="space-y-3 p-4">
        <div><div className="text-xs uppercase text-slate-500">Tâche · {L.taskStatus[t.status]}</div><h2 className="text-lg font-semibold">{t.title}</h2></div>
        <div className="flex flex-wrap gap-1.5"><Badge className={PRIORITY_COLOR[t.priority]}>{L.priority[t.priority]}</Badge>{t.projectName && <Badge>{t.projectName}</Badge>}{t.dueDate && <Badge>échéance {fmtDate(t.dueDate)} {t.dueTime ?? ''}</Badge>}</div>
        <Markdown>{t.descriptionMd || '*Pas de description*'}</Markdown>
        <Attachments ownerType="task" ownerId={t.id} />
        {t.originNoteId && <p className="text-xs text-slate-500">Issue d'une observation <a className="text-indigo-600 underline" href="#/journal" onClick={() => { ui.setScope({ kind: 'all' }); ui.select({ type: 'note', id: t.originNoteId! }, '/journal'); }}>(voir)</a></p>}
        {t.completedAt && <p className="text-xs text-slate-500">Terminée le {fmtDateTime(t.completedAt)}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => ui.edit({ type: 'task', id: t.id })}><Pencil size={14} />Modifier</Button>
          {t.status !== 'done' ? <Button variant="outline" onClick={() => setTaskStatus.mutate({ t, status: 'done' })}><CheckCircle2 size={14} />Terminer</Button> : <Button variant="outline" onClick={() => setTaskStatus.mutate({ t, status: 'todo' })}><Undo2 size={14} />Rouvrir</Button>}
          {t.status === 'todo' && <Button variant="outline" onClick={() => setTaskStatus.mutate({ t, status: 'in_progress' })}>Démarrer</Button>}
          {(t.status === 'todo' || t.status === 'in_progress') && <Button variant="outline" onClick={() => setTaskStatus.mutate({ t, status: 'waiting' })}>Mettre en attente</Button>}
          {t.status !== 'cancelled' && t.status !== 'done' && <Button variant="outline" onClick={() => setTaskStatus.mutate({ t, status: 'cancelled' })}>Annuler</Button>}
          <Button variant="outline" onClick={() => ui.edit({ type: 'event', initial: { taskId: t.id, title: t.title, projectId: t.projectId, start: t.dueDate ? `${t.dueDate}T09:00` : '' } })}><CalendarPlus size={14} />Planifier</Button>
          <Button variant="ghost" onClick={() => trashTask.mutate({ id: t.id, v: t.version })}><Trash2 size={14} />Corbeille</Button>
        </div>
      </div>
    );
  }
  if (s.type === 'event' && event.data) {
    const e: EventDto = event.data;
    return (
      <div className="space-y-3 p-4">
        <div><div className="text-xs uppercase text-slate-500">Événement</div><h2 className="text-lg font-semibold">{e.title}</h2></div>
        <p className="text-sm">{e.allDay ? `${fmtDate(e.startDate)} → ${fmtDate(new Date(new Date(e.endDate + 'T12:00:00').getTime() - 864e5).toLocaleDateString('sv-SE'))}` : `${fmtDateTime(e.startAt)} → ${fmtDateTime(e.endAt)}`}</p>
        {e.location && <p className="text-sm text-slate-600 dark:text-slate-300">📍 {e.location}</p>}
        {e.projectName && <Badge>{e.projectName}</Badge>}
        <Markdown>{e.descriptionMd || '*Pas de description*'}</Markdown>
        <Attachments ownerType="event" ownerId={e.id} />
        <div className="flex gap-2"><Button variant="outline" onClick={() => ui.edit({ type: 'event', id: e.id })}><Pencil size={14} />Modifier</Button><Button variant="ghost" onClick={() => trashEvent.mutate({ id: e.id, v: e.version })}><Trash2 size={14} />Corbeille</Button></div>
      </div>
    );
  }
  if (s.type === 'project' && project.data) {
    const p = project.data;
    return (
      <div className="space-y-3 p-4">
        <div><div className="text-xs uppercase text-slate-500">Projet · {L.projectStatus[p.status]}</div><h2 className="text-lg font-semibold">{p.name}</h2></div>
        <p className="text-sm">{p.description || <em className="text-slate-500">Pas de description</em>}</p>
        <Attachments ownerType="project" ownerId={p.id} />
        <p className="text-xs text-slate-500">Créé le {fmtDateTime(p.createdAt)} · {p.counts.openTasks} tâche(s) ouverte(s) · {p.counts.notes} note(s) · {p.counts.events} événement(s)</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => ui.edit({ type: 'project', id: p.id })}><Pencil size={14} />Modifier</Button>
          <Button variant="outline" onClick={() => archiveProject.mutate(p)}>{p.status === 'archived' ? <><RotateCcw size={14} />Désarchiver</> : <><Archive size={14} />Archiver</>}</Button>
          <Button variant="ghost" onClick={() => setConfirmProject(true)}><Trash2 size={14} />Corbeille</Button>
        </div>
        {confirmProject && <ConfirmTrashProject p={p} onClose={() => setConfirmProject(false)} />}
      </div>
    );
  }
  return <Empty>Chargement…</Empty>;
}

export { ConfirmTrashProject };

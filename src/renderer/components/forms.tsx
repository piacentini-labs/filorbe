import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/services/api';
import { Button, Field, Modal, input } from './ui';
import { Markdown } from './Markdown';
import { useAct, useUi } from '@/state';
import { FolderSelect, ProjectOptions } from './folders';
import type { EventDto, NoteDto, ProjectDto, TaskDto } from '@shared/dto';

const PRIOS: [string, string][] = [['low', 'Basse'], ['normal', 'Normale'], ['high', 'Haute'], ['urgent', 'Urgente']];
const PSTAT: [string, string][] = [['idea', 'Idée'], ['to_start', 'À démarrer'], ['in_progress', 'En cours'], ['on_hold', 'En attente'], ['struggling', 'En difficulté'], ['done', 'Terminé']];

export function useProjectsOptions() {
  return useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.list({}) });
}
function ProjectSelect({ value, onChange, noneLabel = '— Aucun (À trier) —' }: { value: string | null; onChange: (v: string | null) => void; noneLabel?: string }) {
  const q = useProjectsOptions();
  return (
    <select className={input} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{noneLabel}</option>
      <ProjectOptions projects={q.data?.items ?? []} />
    </select>
  );
}
/** Projet proposé par défaut : celui passé explicitement, sinon le projet actif, sinon aucun. */
function defaultProject(ui: ReturnType<typeof useUi>, initial?: Record<string, unknown>): string | null {
  if (initial && 'projectId' in initial) return (initial.projectId as string | null | undefined) ?? null;
  return ui.scope.kind === 'project' ? ui.scope.id : null;
}
const fe = (e: unknown, k: string) => (e instanceof ApiError ? e.fieldErrors?.[k] : undefined);

// ---------- Note ----------
export function NoteForm({ note, initial, onClose, quick }: { note?: NoteDto; initial?: Record<string, unknown>; onClose: () => void; quick?: boolean }) {
  const ui = useUi(); const nav = useNavigate();
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories.list() });
  const [kind, setKind] = useState<'observation' | 'note'>(note?.kind ?? (initial?.kind as 'observation') ?? 'observation');
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.bodyMd ?? '');
  const [preview, setPreview] = useState(false);
  const [category, setCategory] = useState<string>(note?.category ?? '');
  const [tags, setTags] = useState((note?.tags ?? []).join(', '));
  const [projectId, setProjectId] = useState<string | null>(note ? note.projectId : defaultProject(ui, initial));
  const [due, setDue] = useState('');
  const mut = useAct(async () => {
    const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean);
    if (note) {
      let cur = await api.notes.update({ id: note.id, v: note.version, patch: { title, bodyMd: body, category: category || null, tags: tagList } });
      if (cur.projectId !== projectId) cur = await api.notes.assignProject({ id: note.id, v: cur.version, projectId });
      return cur;
    }
    const n = await api.notes.create({ title, bodyMd: body, kind, projectId, category: category || undefined, tags: tagList, origin: quick ? 'quick_capture' : 'manual' });
    if (quick && due) await api.tasks.createFromNote({ noteId: n.id, overrides: { dueDate: due } });
    return n;
  }, { ok: (n) => {
    if (quick && !n.projectId) ui.toast('Capturé dans « À trier »', { label: 'Voir', run: () => { ui.setScope({ kind: 'inbox' }); nav('/journal'); } });
    else ui.toast(note ? 'Note enregistrée' : quick ? `Capturé dans le projet « ${n.projectName ?? ''} »` : 'Note créée');
    onClose();
  } });
  const submit = (e: FormEvent) => { e.preventDefault(); mut.mutate(undefined as never); };
  return (
    <form onSubmit={submit} className="space-y-3">
      {quick && <p className="rounded-md bg-indigo-50 p-2 text-sm text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200">Notez l'idée maintenant, classez-la plus tard. Sans projet, elle ira dans <b>« À trier »</b> ; vous pourrez la rattacher à un projet ou la transformer en tâche ensuite.</p>}
      {!note && <div className="flex gap-2">{(['observation', 'note'] as const).map((k) => <Button key={k} variant={kind === k ? 'primary' : 'outline'} onClick={() => setKind(k)}>{k === 'observation' ? 'Observation' : 'Note libre'}</Button>)}</div>}
      <Field label="Titre" error={fe(mut.error, 'title')}><input className={input} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="Titre (facultatif si contenu)" /></Field>
      <div>
        <div className="mb-1 flex items-center justify-between text-sm font-medium text-slate-600 dark:text-slate-300">Contenu (Markdown)
          <Button variant="ghost" onClick={() => setPreview(!preview)}>{preview ? 'Éditer' : 'Aperçu'}</Button></div>
        {preview ? <div className="min-h-[9rem] rounded-md border border-slate-300 p-3 dark:border-slate-600"><Markdown>{body || '*vide*'}</Markdown></div>
          : <textarea className={input + ' min-h-[9rem] font-mono'} value={body} onChange={(e) => setBody(e.target.value)} />}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Projet"><ProjectSelect value={projectId} onChange={setProjectId} noneLabel="— Aucun : ira dans « À trier » —" /></Field>
        <Field label="Catégorie"><select className={input} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">—</option>{cats.data?.filter((c) => c.scope === 'note').map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></Field>
        <Field label="Étiquettes (séparées par des virgules)"><input className={input} value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
        {quick && <Field label="Créer aussi une tâche avec cette échéance (facultatif)"><input type="date" className={input} value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
      </div>
      {mut.error && !fe(mut.error, 'title') && <p className="text-sm text-red-600">{(mut.error as Error).message}</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" disabled={mut.isPending}>Enregistrer</Button></div>
    </form>
  );
}

// ---------- Tâche ----------
export function TaskForm({ task, initial, onClose }: { task?: TaskDto; initial?: Record<string, unknown>; onClose: () => void }) {
  const ui = useUi();
  const [title, setTitle] = useState(task?.title ?? ''); const [desc, setDesc] = useState(task?.descriptionMd ?? '');
  const [projectId, setProjectId] = useState<string | null>(task ? task.projectId : defaultProject(ui, initial));
  const [priority, setPriority] = useState(task?.priority ?? 'normal'); const [start, setStart] = useState(task?.startDate ?? '');
  const [due, setDue] = useState(task?.dueDate ?? (initial?.dueDate as string | undefined) ?? ''); const [time, setTime] = useState(task?.dueTime ?? '');
  const [tags, setTags] = useState((task?.tags ?? []).join(', '));
  const mut = useAct(async () => {
    const body = { title, descriptionMd: desc, projectId, priority, startDate: start || null, dueDate: due || null, dueTime: time || null, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) };
    return task ? api.tasks.update({ id: task.id, v: task.version, patch: body }) : api.tasks.create(body);
  }, { ok: () => { ui.toast(task ? 'Tâche enregistrée' : 'Tâche créée'); onClose(); } });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(undefined as never); }} className="space-y-3">
      <Field label="Titre" error={fe(mut.error, 'title')}><input className={input} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required /></Field>
      <Field label="Description"><textarea className={input + ' min-h-[5rem]'} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Projet"><ProjectSelect value={projectId} onChange={setProjectId} noneLabel="— Aucun —" /></Field>
        <Field label="Priorité"><select className={input} value={priority} onChange={(e) => setPriority(e.target.value as never)}>{PRIOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Début" error={fe(mut.error, 'startDate')}><input type="date" className={input} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Échéance"><input type="date" className={input} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Heure d'échéance" error={fe(mut.error, 'dueTime')}><input type="time" className={input} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Étiquettes"><input className={input} value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      </div>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" disabled={mut.isPending}>Enregistrer</Button></div>
    </form>
  );
}

// ---------- Événement ----------
const toLocalInput = (iso: string | null) => (iso ? new Date(iso.length === 10 ? iso + 'T09:00:00' : iso).toLocaleString('sv-SE', { hour12: false }).slice(0, 16).replace(' ', 'T') : '');
const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE'); };

export function EventForm({ event, initial, onClose }: { event?: EventDto; initial?: Record<string, unknown>; onClose: () => void }) {
  const ui = useUi();
  const [title, setTitle] = useState(event?.title ?? (initial?.title as string | undefined) ?? ''); const [desc, setDesc] = useState(event?.descriptionMd ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [allDay, setAllDay] = useState(event?.allDay ?? (initial?.allDay as boolean | undefined) ?? false);
  const [start, setStart] = useState(event ? (event.allDay ? event.startDate! : toLocalInput(event.startAt)) : ((initial?.start as string | undefined) ?? ''));
  const [end, setEnd] = useState(event ? (event.allDay ? addDays(event.endDate!, -1) : toLocalInput(event.endAt)) : ((initial?.end as string | undefined) ?? ''));
  const [projectId, setProjectId] = useState<string | null>(event ? event.projectId : defaultProject(ui, initial));
  const times = () => (allDay
    ? { allDay: true, startDate: start.slice(0, 10), endDate: addDays((end || start).slice(0, 10), 1) }
    : { allDay: false, startAt: new Date(start).toISOString(), endAt: end ? new Date(end).toISOString() : undefined });
  const mut = useAct(async () => {
    if (!start) throw new ApiError({ code: 'VALIDATION', message: 'Date de début requise.', requestId: '' });
    if (event) {
      let cur = await api.events.update({ id: event.id, v: event.version, patch: { title, descriptionMd: desc, location: location || null, projectId } });
      cur = await api.events.move({ id: cur.id, v: cur.version, ...times() });
      return cur;
    }
    if (initial?.taskId) return api.events.createFromTask({ taskId: initial.taskId, ...times() });
    return api.events.create({ title, descriptionMd: desc, location: location || undefined, projectId, ...times() });
  }, { ok: () => { ui.toast(event ? 'Événement enregistré' : 'Événement créé'); onClose(); } });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(undefined as never); }} className="space-y-3">
      <Field label="Titre"><input className={input} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allDay} onChange={(e) => { setAllDay(e.target.checked); setStart((s) => s.slice(0, 10)); setEnd((s) => s.slice(0, 10)); }} />Toute la journée</label>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Début"><input type={allDay ? 'date' : 'datetime-local'} className={input} value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
        <Field label={allDay ? 'Dernier jour' : 'Fin'}><input type={allDay ? 'date' : 'datetime-local'} className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label="Lieu"><input className={input} value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
        <Field label="Projet"><ProjectSelect value={projectId} onChange={setProjectId} noneLabel="— Aucun —" /></Field>
      </div>
      <Field label="Description"><textarea className={input + ' min-h-[4rem]'} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      {mut.error && <p className="text-sm text-red-600">{(mut.error as Error).message}</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" disabled={mut.isPending}>Enregistrer</Button></div>
    </form>
  );
}

// ---------- Projet ----------
export function ProjectForm({ project, initial, onClose }: { project?: ProjectDto; initial?: Record<string, unknown>; onClose: () => void }) {
  const ui = useUi();
  const [folderId, setFolderId] = useState<string | null>(project ? project.folderId : ((initial?.folderId as string | undefined) ?? null));
  const [name, setName] = useState(project?.name ?? ''); const [desc, setDesc] = useState(project?.description ?? '');
  const [priority, setPriority] = useState(project?.priority ?? 'normal'); const [status, setStatus] = useState(project?.status ?? 'to_start');
  const [notes, setNotes] = useState(project?.notesMd ?? '');
  const mut = useAct(async () => {
    if (project) {
      if (project.folderId !== folderId) await api.projects.setFolder({ id: project.id, folderId });
      project = { ...project, version: project.version + (project.folderId !== folderId ? 1 : 0) };
      let cur = await api.projects.update({ id: project.id, v: project.version, patch: { name, description: desc, priority, notesMd: notes } });
      if (cur.status !== status && status !== 'archived' && cur.status !== 'archived') cur = await api.projects.setStatus({ id: cur.id, v: cur.version, status });
      return cur;
    }
    return api.projects.create({ name, description: desc, priority, status, notesMd: notes, folderId });
  }, { ok: () => { ui.toast(project ? 'Projet enregistré' : 'Projet créé'); onClose(); } });
  return (
    <form onSubmit={(e) => { e.preventDefault(); mut.mutate(undefined as never); }} className="space-y-3">
      <Field label="Nom" error={fe(mut.error, 'name')}><input className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus required /></Field>
      <Field label="Description"><textarea className={input + ' min-h-[4rem]'} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Priorité"><select className={input} value={priority} onChange={(e) => setPriority(e.target.value as never)}>{PRIOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Dossier"><FolderSelect className={input} value={folderId} onChange={setFolderId} label="Dossier" /></Field>
        <Field label="Statut"><select className={input} value={status} disabled={project?.status === 'archived'} onChange={(e) => setStatus(e.target.value as never)}>{PSTAT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      </div>
      <Field label="Notes générales (Markdown)"><textarea className={input + ' min-h-[6rem] font-mono'} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {mut.error && !fe(mut.error, 'name') && <p className="text-sm text-red-600">{(mut.error as Error).message}</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" disabled={mut.isPending}>Enregistrer</Button></div>
    </form>
  );
}

// ---------- Hôte des modales (éditeurs + capture rapide) ----------
export function ModalHost() {
  const ui = useUi();
  const e = ui.editor;
  const close = () => ui.edit(null);
  const note = useQuery({ queryKey: ['notes', 'get', e?.id], queryFn: () => api.notes.get({ id: e!.id }), enabled: e?.type === 'note' && !!e.id });
  const task = useQuery({ queryKey: ['tasks', 'get', e?.id], queryFn: () => api.tasks.get({ id: e!.id }), enabled: e?.type === 'task' && !!e.id });
  const event = useQuery({ queryKey: ['events', 'get', e?.id], queryFn: () => api.events.get({ id: e!.id }), enabled: e?.type === 'event' && !!e.id });
  const project = useQuery({ queryKey: ['projects', 'get', e?.id], queryFn: () => api.projects.get({ id: e!.id }), enabled: e?.type === 'project' && !!e.id });
  return (
    <>
      {ui.capture && <Modal title="Capture rapide" onClose={ui.closeCapture}><NoteForm quick initial={ui.captureInitial} onClose={ui.closeCapture} /></Modal>}
      {e?.type === 'note' && (!e.id || note.data) && <Modal wide title={e.id ? 'Modifier la note' : 'Nouvelle note'} onClose={close}><NoteForm note={note.data} initial={e.initial} onClose={close} /></Modal>}
      {e?.type === 'task' && (!e.id || task.data) && <Modal title={e.id ? 'Modifier la tâche' : 'Nouvelle tâche'} onClose={close}><TaskForm task={task.data} initial={e.initial} onClose={close} /></Modal>}
      {e?.type === 'event' && (!e.id || event.data) && <Modal title={e.id ? "Modifier l'événement" : 'Nouvel événement'} onClose={close}><EventForm event={event.data} initial={e.initial} onClose={close} /></Modal>}
      {e?.type === 'project' && (!e.id || project.data) && <Modal title={e.id ? 'Modifier le projet' : 'Nouveau projet'} onClose={close}><ProjectForm project={project.data} initial={e.initial} onClose={close} /></Modal>}
    </>
  );
}

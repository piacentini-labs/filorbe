import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AlertTriangle, Inbox, Zap } from 'lucide-react';
import { api } from '@/services/api';
import { useUi } from '@/state';
import { useNavigate } from 'react-router';
import { Button, Empty, card, fmtDate, fmtDateTime } from '@/components/ui';
import { NoteCard, ProjectCard, TaskRow } from '@/components/entities';

function Block({ title, children, count, wide }: { title: string; children: React.ReactNode; count?: number; wide?: boolean }) {
  return <section className={card + (wide ? ' lg:col-span-2' : '')}><h2 className="mb-3 flex items-center justify-between text-sm font-semibold uppercase tracking-wide text-slate-500">{title}{count !== undefined && <span className="rounded-full bg-slate-200 px-2 text-xs dark:bg-slate-700">{count}</span>}</h2>{children}</section>;
}

export function Dashboard() {
  const ui = useUi(); const nav = useNavigate();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.dashboard.get() });
  const d = q.data;
  if (!d) return <Empty>Chargement…</Empty>;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex items-center justify-between"><div><h1 className="text-2xl font-bold">Tableau de bord</h1><p className="text-xs text-slate-500">Vue d'ensemble de <b>tous vos projets</b> — le projet actif ne s'applique pas ici.</p></div>
        <div className="flex gap-2">{d.inboxCount > 0 && <Button variant="outline" onClick={() => { ui.setScope({ kind: 'inbox' }); nav('/journal'); }}><Inbox size={15} />À trier ({d.inboxCount})</Button>}<Button onClick={() => ui.openCapture()}><Zap size={15} />Capture rapide</Button></div></div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Block wide title="Projets actifs" count={d.activeProjects.length}>
          {d.activeProjects.length === 0 ? <Empty>Aucun projet actif. <Link className="text-indigo-600 underline" to="/projects">Créer un projet</Link></Empty>
            : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{d.activeProjects.slice(0, 6).map((p) => <ProjectCard key={p.id} p={p} />)}</div>}
        </Block>
        <Block title="Projets en difficulté" count={d.strugglingProjects.length}>
          {d.strugglingProjects.length === 0 ? <Empty>Aucun.</Empty> : <div className="space-y-2">{d.strugglingProjects.map((p) => <div key={p.id} className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300"><AlertTriangle size={15} />{p.name}</div>)}</div>}
        </Block>
        <Block title="Tâches du jour" count={d.tasksToday.length}>{d.tasksToday.length ? <div className="space-y-2">{d.tasksToday.map((t) => <TaskRow key={t.id} t={t} />)}</div> : <Empty>Rien d'ici ce soir.</Empty>}</Block>
        <Block title="Tâches en retard" count={d.tasksOverdue.length}>{d.tasksOverdue.length ? <div className="space-y-2">{d.tasksOverdue.map((t) => <TaskRow key={t.id} t={t} />)}</div> : <Empty>Aucun retard.</Empty>}</Block>
        <Block title="Prochaines échéances">
          {d.upcoming.length ? <ul className="space-y-1.5 text-sm">{d.upcoming.map((u) => <li key={u.kind + u.id} className="flex justify-between gap-3"><span>{u.kind === 'event' ? '📅' : '✅'} {u.title}</span><span className="text-slate-500">{u.when.length > 10 ? fmtDateTime(u.when) : fmtDate(u.when)}</span></li>)}</ul> : <Empty>Aucune échéance à venir.</Empty>}
        </Block>
        <Block title="Tâches sans date" count={d.tasksNoDate.length}>{d.tasksNoDate.length ? <div className="space-y-2">{d.tasksNoDate.map((t) => <TaskRow key={t.id} t={t} />)}</div> : <Empty>Aucune.</Empty>}</Block>
        <Block title="Dernières observations">{d.latestObservations.length ? <div className="space-y-2">{d.latestObservations.slice(0, 5).map((n) => <NoteCard key={n.id} n={n} showProject />)}</div> : <Empty>Aucune observation pour l'instant.</Empty>}</Block>
        <Block title="Activité récente">
          {d.recentActivity.length ? <ul className="space-y-1 text-sm">{d.recentActivity.slice(0, 10).map((a) => <li key={a.id} className="flex justify-between gap-3"><span className="truncate">{a.summary}</span><span className="shrink-0 text-xs text-slate-500">{fmtDateTime(a.occurredAt)}</span></li>)}</ul> : <Empty>Aucune activité.</Empty>}
        </Block>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/services/api';
import { useUi } from '@/state';
import { Button, Empty, input } from '@/components/ui';
import { TaskRow } from '@/components/entities';
import { ScopeBanner, useScopeInfo } from '@/components/scope';

const VIEWS: [string, string][] = [['all', 'Toutes'], ['today', "Aujourd'hui"], ['week', 'Cette semaine'], ['overdue', 'En retard'], ['waiting', 'En attente'], ['no_due', 'Sans échéance'], ['done', 'Terminées']];

export function TasksPage() {
  const ui = useUi(); const info = useScopeInfo();
  const [view, setView] = useState('all'); const [text, setText] = useState('');
  const q = useQuery({ queryKey: ['tasks', 'list', view, text, info.filter ?? (info.filter === null ? 'none' : 'all')], queryFn: () => api.tasks.list({ view, text: text || undefined, projectId: info.filter }) });
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center gap-3"><h1 className="text-2xl font-bold">Mes tâches</h1><Button className="ml-auto" onClick={() => ui.edit({ type: 'task', initial: { projectId: info.projectId } })}><Plus size={14} />Nouvelle tâche</Button></div>
      <ScopeBanner what="Tâches" />
      <div className="flex flex-wrap gap-1.5" role="tablist">{VIEWS.map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`rounded-full px-3 py-1 text-sm ${view === k ? 'bg-indigo-600 text-white' : 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700'}`}>{l}</button>)}</div>
      <input className={input + ' max-w-xs'} placeholder="Filtrer par titre" value={text} onChange={(e) => setText(e.target.value)} />
      {q.data?.items.length ? <div className="space-y-2">{q.data.items.map((t) => <TaskRow key={t.id} t={t} showProject={info.scope.kind === 'all'} />)}</div> : <Empty>Aucune tâche dans cette vue{info.scope.kind !== 'all' ? ' pour ce filtre' : ''}.</Empty>}
    </div>
  );
}

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useUi } from '@/state';
import { Badge, Empty, fmtDate, input } from '@/components/ui';
import { ScopeBanner, useScopeInfo } from '@/components/scope';
import { Excerpt } from '@/components/Markdown';

const TYPES: [string, string][] = [['', 'Tout'], ['project', 'Projets'], ['note', 'Notes'], ['task', 'Tâches'], ['event', 'Événements']];

export function SearchPage() {
  const [sp] = useSearchParams(); const q = sp.get('q') ?? ''; const ui = useUi(); const nav = useNavigate();
  const info = useScopeInfo(); const [everywhere, setEverywhere] = useState(false);
  const projectId = everywhere ? undefined : info.filter;
  const [type, setType] = useState(''); const [category, setCategory] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories.list() });
  const res = useQuery({
    queryKey: ['search', q, type, category, from, to, String(projectId)], enabled: q.length > 0,
    queryFn: () => api.search.query({ q, projectId, types: type ? [type] : undefined, category: category || undefined, from: from || undefined, to: to || undefined, limit: 50 }),
  });
  const open = (h: { entityType: 'project' | 'note' | 'task' | 'event'; entityId: string }) => { ui.select({ type: h.entityType, id: h.entityId }); if (h.entityType === 'project') nav('/projects/' + h.entityId); };
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-2xl font-bold">Recherche{q && <span className="font-normal text-slate-500"> — « {q} »</span>}</h1>
      <div className="flex flex-wrap items-center gap-3"><ScopeBanner what="Recherche" />{info.scope.kind !== 'all' && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />Chercher dans tous les projets</label>}</div>
      <div className="flex flex-wrap gap-2">
        <select className={input + ' max-w-[10rem]'} value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className={input + ' max-w-[12rem]'} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Toutes catégories</option>{cats.data?.filter((c) => c.scope === 'note').map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select>
        <input type="date" aria-label="Du" className={input + ' max-w-[10rem]'} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" aria-label="Au" className={input + ' max-w-[10rem]'} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {!q ? <Empty>Saisissez un terme dans la barre de recherche (Ctrl+K).</Empty> : res.data?.length ? (
        <ul className="space-y-2">{res.data.map((h) => (
          <li key={h.entityType + h.entityId}><button className="block w-full rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900" onClick={() => open(h)}>
            <div className="flex items-center gap-2"><Badge>{{ project: 'Projet', note: 'Note', task: 'Tâche', event: 'Événement' }[h.entityType]}</Badge><span className="font-medium">{h.title || '(sans titre)'}</span><span className="ml-auto text-xs text-slate-500">{h.occurredAt ? fmtDate(h.occurredAt.slice(0, 10)) : ''}</span></div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300"><Excerpt text={h.excerpt} /></p>
          </button></li>
        ))}</ul>
      ) : <Empty>Aucun résultat.</Empty>}
    </div>
  );
}

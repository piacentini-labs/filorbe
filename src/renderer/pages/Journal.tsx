import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Inbox, Plus } from 'lucide-react';
import { api } from '@/services/api';
import { useUi } from '@/state';
import { Button, Empty, input } from '@/components/ui';
import { NoteCard } from '@/components/entities';
import { ScopeBanner, useScopeInfo } from '@/components/scope';

/** Carnet de bord : observations de tous les projets, d'un projet, ou « À trier » (notes sans projet) selon le projet actif. */
export function JournalPage() {
  const ui = useUi(); const info = useScopeInfo(); const [sp, setSp] = useSearchParams();
  // lien historique ?inbox=1 → active le choix « Sans projet (À trier) »
  useEffect(() => { if (sp.get('inbox') === '1') { ui.setScope({ kind: 'inbox' }); setSp({}, { replace: true }); } }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps
  const inbox = info.scope.kind === 'inbox';
  const [category, setCategory] = useState(''); const [text, setText] = useState(''); const [status, setStatus] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories.list() });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api.dashboard.get() });
  const q = useInfiniteQuery({
    queryKey: ['notes', 'list', 'journal', String(info.filter), category, text, status, from, to], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.notes.list({ projectId: info.filter, kind: inbox ? undefined : 'observation', category: category || undefined, text: text || undefined, status: status || undefined, from: from || undefined, to: to || undefined, cursor: pageParam, limit: 30 }),
    getNextPageParam: (l) => l.nextCursor ?? undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const title = inbox ? 'À trier' : 'Carnet de bord';
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{title}</h1>
        {info.scope.kind !== 'inbox' && (dash.data?.inboxCount ?? 0) > 0 && <Button variant="outline" onClick={() => ui.setScope({ kind: 'inbox' })}><Inbox size={14} />À trier ({dash.data!.inboxCount})</Button>}
        <Button className="ml-auto" onClick={() => ui.edit({ type: 'note', initial: { kind: 'observation', projectId: info.projectId } })}><Plus size={14} />Nouvelle observation</Button></div>
      <ScopeBanner what={inbox ? 'Notes' : 'Observations'} />
      {inbox && <p className="text-sm text-slate-500">Ce sont les notes saisies sans projet (par exemple avec la capture rapide). Ouvrez-en une puis « Modifier » pour la rattacher à un projet, ou « Transformer en tâche ».</p>}
      <div className="flex flex-wrap gap-2">
        <input className={input + ' max-w-xs'} placeholder="Rechercher un mot…" value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Catégorie" className={input + ' max-w-[12rem]'} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Toutes catégories</option>{cats.data?.filter((c) => c.scope === 'note').map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select>
        <select aria-label="Statut" className={input + ' max-w-[9rem]'} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous statuts</option><option value="open">Ouverts</option><option value="resolved">Résolus</option></select>
        <input type="date" aria-label="Du" className={input + ' max-w-[10rem]'} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" aria-label="Au" className={input + ' max-w-[10rem]'} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {items.length ? <div className="space-y-2">{items.map((n) => <NoteCard key={n.id} n={n} showProject={info.scope.kind === 'all'} />)}</div> : <Empty>{inbox ? 'Rien à trier.' : 'Aucune observation ici. Utilisez la capture rapide (Ctrl+N).'}</Empty>}
      {q.hasNextPage && <Button variant="outline" onClick={() => q.fetchNextPage()}>Charger plus ancien</Button>}
    </div>
  );
}

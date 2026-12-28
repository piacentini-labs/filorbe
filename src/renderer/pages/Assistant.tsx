import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, Check, ClipboardCopy, KeyRound, ShieldCheck, X } from 'lucide-react';
import { api } from '@/services/api';
import { useAct, useUi } from '@/state';
import { Badge, Button, Empty, L, Modal, card, fmtDateTime, input } from '@/components/ui';
import { CategoryLabel } from '@/components/entities';
import type { ProposalDto } from '@shared/dto';

const FIELD_LABEL: Record<string, string> = { title: 'Titre', bodyMd: 'Contenu', descriptionMd: 'Description', status: 'Statut', priority: 'Priorité', dueDate: 'Échéance', dueTime: 'Heure', category: 'Catégorie', name: 'Nom', notesMd: 'Notes générales', location: 'Lieu', startAt: 'Début', endAt: 'Fin', startDate: 'Date', endDate: 'Fin', allDay: 'Toute la journée' };
const TEXT_FIELDS = ['title', 'bodyMd', 'descriptionMd', 'name', 'notesMd'];
/** Valeur lisible : statuts, priorités, catégories et oui/non en français, jamais le code technique. */
function Val({ k, v, op }: { k: string; v: unknown; op: string }) {
  if (typeof v === 'boolean') return <>{v ? 'Oui' : 'Non'}</>;
  if (typeof v !== 'string') return <>{JSON.stringify(v)}</>;
  if (k === 'category') return <CategoryLabel code={v} />;
  if (k === 'priority') return <>{L.priority[v] ?? v}</>;
  if (k === 'status') return <>{(op.startsWith('project.') ? L.projectStatus : L.taskStatus)[v] ?? v}</>;
  return <>{v}</>;
}

function Diff({ p }: { p: ProposalDto }) {
  const eff = { ...p.payload, ...(p.editedPayload ?? {}) };
  if (p.operation === 'task.update' || p.operation === 'project.update') {
    const patch = eff.patch as Record<string, unknown>;
    return (
      <div className="space-y-1 text-sm">
        <div className="text-xs text-slate-500">Élément concerné : <b>{p.targetTitle ?? '(introuvable)'}</b></div>
        {Object.entries(patch).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[7rem_1fr] gap-2"><span className="text-slate-500">{FIELD_LABEL[k] ?? k}</span>
            <span><span className="rounded bg-red-50 px-1 text-red-800 line-through dark:bg-red-950 dark:text-red-200"><Val k={k} v={p.current?.[k] ?? '—'} op={p.operation} /></span> → <span className="rounded bg-emerald-50 px-1 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><Val k={k} v={v} op={p.operation} /></span></span></div>
        ))}
        {p.conflicts.length > 0 && <p className="rounded-md bg-amber-100 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200">⚠ L'élément a changé depuis la lecture de Claude ({p.conflicts.join(', ')}) : l'acceptation sera refusée. Refusez ou modifiez la proposition.</p>}
      </div>
    );
  }
  return (
    <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-sm">
      {Object.entries(eff).filter(([k, v]) => !['projectId', 'kind'].includes(k) && v !== null && v !== undefined && v !== '').map(([k, v]) => <><dt key={k + 'd'} className="text-slate-500">{FIELD_LABEL[k] ?? k}</dt><dd key={k} className="whitespace-pre-wrap break-words"><Val k={k} v={v} op={p.operation} /></dd></>)}
    </dl>
  );
}

function EditDialog({ p, onClose }: { p: ProposalDto; onClose: () => void }) {
  const ui = useUi(); const base = { ...p.payload, ...(p.editedPayload ?? {}) };
  const target = p.operation === 'task.update' || p.operation === 'project.update' ? base.patch : base;
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(Object.entries(target).filter(([k]) => TEXT_FIELDS.includes(k)).map(([k, v]) => [k, String(v)])));
  const accept = useAct(() => {
    const next = p.operation === 'task.update' || p.operation === 'project.update' ? { ...base, patch: { ...base.patch, ...vals } } : { ...base, ...vals };
    return api.proposals.accept({ id: p.id, editedPayload: next });
  }, { ok: () => { ui.toast('Proposition modifiée et appliquée'); onClose(); } });
  return (
    <Modal title="Modifier puis accepter" onClose={onClose}>
      <div className="space-y-3">
        {Object.keys(vals).map((k) => <label key={k} className="block text-sm font-medium">{FIELD_LABEL[k] ?? k}{k === 'title' || k === 'name' ? <input className={input + ' mt-1'} value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /> : <textarea className={input + ' mt-1 min-h-[8rem]'} value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />}</label>)}
        {!Object.keys(vals).length && <p className="text-sm text-slate-500">Cette proposition n'a pas de texte modifiable : acceptez-la ou refusez-la.</p>}
        {accept.error && <p className="text-sm text-red-600">{(accept.error as Error).message}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button disabled={accept.isPending || !Object.keys(vals).length} onClick={() => accept.mutate(undefined as never)}>Enregistrer et appliquer</Button></div>
      </div>
    </Modal>
  );
}

function ProposalCard({ p }: { p: ProposalDto }) {
  const ui = useUi(); const [edit, setEdit] = useState(false); const [reason, setReason] = useState(''); const [rejecting, setRejecting] = useState(false);
  const accept = useAct(() => api.proposals.accept({ id: p.id }), { msg: 'Proposition acceptée et appliquée' });
  const reject = useAct(() => api.proposals.reject({ id: p.id, reason: reason || undefined }), { msg: 'Proposition refusée', ok: () => setRejecting(false) });
  const open = p.status === 'pending' || p.status === 'error';
  return (
    <article className={card + ' space-y-2'} data-proposal={p.label}>
      <div className="flex flex-wrap items-center gap-2"><Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200">{p.label}</Badge>
        {p.projectName && <Badge>{p.projectName}</Badge>}<span className="text-xs text-slate-500">proposé par « {p.origin} » · {fmtDateTime(p.createdAt)}</span>
        {p.status !== 'pending' && <Badge className={p.status === 'applied' ? 'bg-emerald-100 text-emerald-800' : p.status === 'error' ? 'bg-red-100 text-red-800' : ''}>{{ applied: 'appliquée', rejected: 'refusée', cancelled: 'annulée', error: 'erreur' }[p.status] ?? p.status}</Badge>}</div>
      <Diff p={p} />
      {p.rationale && <p className="text-sm italic text-slate-600 dark:text-slate-300">Justification : {p.rationale}</p>}
      {p.errorMessage && <p className="text-sm text-red-600">{p.errorMessage}</p>}
      {open && (rejecting
        ? <div className="flex gap-2"><input className={input} placeholder="Motif (facultatif)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /><Button variant="danger" onClick={() => reject.mutate(undefined as never)}>Confirmer le refus</Button><Button variant="outline" onClick={() => setRejecting(false)}>Retour</Button></div>
        : <div className="flex flex-wrap gap-2"><Button onClick={() => accept.mutate(undefined as never)} disabled={accept.isPending}><Check size={14} />Accepter</Button><Button variant="outline" onClick={() => setEdit(true)}>Modifier puis accepter…</Button><Button variant="outline" onClick={() => setRejecting(true)}><X size={14} />Refuser</Button></div>)}
      {edit && <EditDialog p={p} onClose={() => setEdit(false)} />}
      {ui.sel === null && null}
    </article>
  );
}

function NewClient({ onClose }: { onClose: () => void }) {
  const [label, setLabel] = useState('Claude Code'); const [propose, setPropose] = useState(true); const [res, setRes] = useState<{ token: string; command: string } | null>(null);
  const ui = useUi();
  const create = useAct(() => api.mcp.clientCreate({ label, scopes: propose ? ['read', 'propose'] : ['read'] }), { ok: (r) => setRes(r) });
  return (
    <Modal title="Connecter Claude Code" onClose={onClose} wide>
      {!res ? (
        <div className="space-y-3">
          <label className="block text-sm font-medium">Nom de cette connexion<input className={input + ' mt-1'} value={label} onChange={(e) => setLabel(e.target.value)} autoFocus /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={propose} onChange={(e) => setPropose(e.target.checked)} />Autoriser Claude à <b>proposer</b> des modifications (vous les validez toujours). Sinon : lecture seule.</label>
          {create.error && <p className="text-sm text-red-600">{(create.error as Error).message}</p>}
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button onClick={() => create.mutate(undefined as never)} disabled={!label.trim() || create.isPending}>Créer la connexion</Button></div>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="rounded-md bg-amber-100 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200"><b>Ce jeton ne sera plus jamais affiché.</b> Copiez la commande maintenant et collez-la dans un terminal ; FILORBE n'en garde que l'empreinte.</p>
          <textarea readOnly className={input + ' h-28 font-mono text-xs'} value={res.command} onFocus={(e) => e.currentTarget.select()} />
          <div className="flex justify-between"><Button variant="outline" onClick={() => { void navigator.clipboard.writeText(res.command).then(() => ui.toast('Commande copiée'), () => ui.toast('Copie impossible : sélectionnez le texte')); }}><ClipboardCopy size={14} />Copier la commande</Button><Button onClick={onClose}>J'ai copié la commande</Button></div>
          <p className="text-xs text-slate-500">Node.js doit être installé (version 20 ou plus). L'option « --scope user » garde le jeton hors des fichiers de vos projets.</p>
        </div>
      )}
    </Modal>
  );
}

export function AssistantPage() {
  const ui = useUi(); const [newClient, setNewClient] = useState(false); const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const st = useQuery({ queryKey: ['mcp', 'state'], queryFn: () => api.mcp.getState() });
  const pending = useQuery({ queryKey: ['proposals', 'pending'], queryFn: async () => [...await api.proposals.list({ status: 'pending' }), ...await api.proposals.list({ status: 'error' })] });
  const history = useQuery({ queryKey: ['proposals', 'all'], queryFn: () => api.proposals.list({}), enabled: tab === 'history' });
  const setEnabled = useAct((v: { enabled: boolean; exposeInbox?: boolean; allowInboxProposals?: boolean }) => api.mcp.setEnabled(v), { msg: 'Réglage enregistré' });
  const revoke = useAct((id: string) => api.mcp.clientRevoke({ id }), { msg: 'Connexion révoquée' });
  const s = st.data;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center gap-2"><Bot size={26} className="text-indigo-600" /><h1 className="text-2xl font-bold">Assistant IA</h1></div>
      <p className="text-sm text-slate-600 dark:text-slate-300">Claude Code peut <b>lire</b> vos projets et <b>proposer</b> des observations, tâches ou changements de statut. <b>Rien n'est jamais modifié sans votre validation</b> : les propositions arrivent ici. Aucun outil ne peut supprimer quoi que ce soit.</p>

      <section className={card + ' space-y-3'} aria-label="Propositions">
        <div role="tablist" className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
          {([['pending', `À valider${pending.data?.length ? ` (${pending.data.length})` : ''}`], ['history', 'Historique']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-indigo-600 font-semibold text-indigo-600' : 'text-slate-500'}`}>{l}</button>)}
        </div>
        {tab === 'pending' && (pending.data?.length ? <div className="space-y-3">{pending.data.map((p) => <ProposalCard key={p.id} p={p} />)}</div> : <Empty>Aucune proposition en attente.</Empty>)}
        {tab === 'history' && (history.data?.length ? <div className="space-y-3">{history.data.map((p) => <ProposalCard key={p.id} p={p} />)}</div> : <Empty>Aucun historique.</Empty>)}
      </section>

      <section className={card + ' space-y-3'} aria-label="Accès MCP">
        <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck size={16} />Accès de Claude Code (MCP)</h2>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={!!s?.enabled} onChange={(e) => setEnabled.mutate({ enabled: e.target.checked })} />Autoriser l'accès MCP (désactivé par défaut)</label>
        <div className="ml-6 space-y-1 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!s?.enabled} checked={!!s?.exposeInbox} onChange={(e) => setEnabled.mutate({ enabled: true, exposeInbox: e.target.checked })} />Laisser Claude lire les éléments « À trier » (sans projet)</label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!s?.enabled} checked={!!s?.allowInboxProposals} onChange={(e) => setEnabled.mutate({ enabled: true, allowInboxProposals: e.target.checked })} />Autoriser des propositions sans projet</label>
        </div>
        <p className="text-xs text-slate-500">Chaque projet a son propre réglage « Accès IA » (aucun / lecture / lecture + propositions) dans sa fiche ; par défaut : lecture.</p>
        <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">Connexions</h3><Button className="ml-auto" onClick={() => setNewClient(true)} disabled={!s?.enabled}><KeyRound size={14} />Connecter Claude Code</Button></div>
        {s?.clients.length ? <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-700">{s.clients.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 py-2"><b>{c.label}</b><Badge>{c.scopes.includes('propose') ? 'lecture + propositions' : 'lecture seule'}</Badge>
            <span className="text-xs text-slate-500">créée {fmtDateTime(c.createdAt)}{c.lastUsedAt ? ` · dernier usage ${fmtDateTime(c.lastUsedAt)}` : ' · jamais utilisée'}</span>
            {c.revokedAt ? <Badge className="bg-red-100 text-red-800">révoquée</Badge> : <Button variant="outline" className="ml-auto" onClick={() => revoke.mutate(c.id)}>Révoquer</Button>}</li>
        ))}</ul> : <p className="text-sm text-slate-500">Aucune connexion.</p>}
        {s && <p className="text-xs text-slate-500">Serveur MCP : <code className="break-all">{s.serverPath}</code></p>}
        {!!s?.calls.length && <details className="text-xs"><summary className="cursor-pointer text-slate-600">Journal des appels récents ({s.calls.length})</summary><ul className="mt-1 space-y-0.5 text-slate-500">{s.calls.map((c) => <li key={c.id}>{fmtDateTime(c.at)} · {c.client} · <b>{c.tool}</b> · {c.result}{c.errorCode ? ` (${c.errorCode})` : ''} {c.summary ? `· ${c.summary}` : ''}</li>)}</ul></details>}
      </section>
      {newClient && <NewClient onClose={() => setNewClient(false)} />}
      {ui.sel === null && null}
    </div>
  );
}

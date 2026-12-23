import { useQuery } from '@tanstack/react-query';
import { FileText, ImageIcon, Paperclip, Plus, ShieldCheck, Trash2, FolderOpen, AlertTriangle } from 'lucide-react';
import { api } from '@/services/api';
import { useAct, useUi } from '@/state';
import { Badge, Button, fmtBytes } from './ui';
import type { AttachmentDto } from '@shared/dto';

type Owner = AttachmentDto['ownerType'];

function Row({ a }: { a: AttachmentDto }) {
  const ui = useUi();
  const open = useAct(() => api.attachments.open({ id: a.id }), { ok: (r) => { if (!r.opened) ui.toast('Archive : affichée dans l\'Explorateur (jamais ouverte automatiquement)'); } });
  const verify = useAct(() => api.attachments.verify({ id: a.id }), { ok: (r) => ui.toast(r.missing ? 'Fichier introuvable' : r.ok ? 'Intégrité vérifiée : fichier intact' : 'ATTENTION : le fichier a été altéré') });
  const trash = useAct(() => api.attachments.trash({ id: a.id }), { msg: 'Pièce jointe placée dans la corbeille' });
  const icon = a.mimeType.startsWith('image/') ? <ImageIcon size={15} /> : <FileText size={15} />;
  return (
    <li className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900" data-attachment={a.fileName}>
      <span className="text-slate-500">{icon}</span>
      <button className="min-w-0 flex-1 truncate text-left font-medium text-indigo-700 hover:underline disabled:text-slate-400 dark:text-indigo-300" title="Ouvrir" disabled={a.missing} onClick={() => open.mutate(undefined as never)}>{a.fileName}</button>
      {a.missing ? <Badge className="bg-red-100 text-red-800"><AlertTriangle size={11} className="mr-1 inline" />introuvable</Badge> : <span className="shrink-0 text-xs text-slate-500">{a.mimeType.split('/')[1]?.split('.').pop()?.toUpperCase()} · {fmtBytes(a.sizeBytes)}</span>}
      <button className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Vérifier l'intégrité de ${a.fileName}`} title="Vérifier l'intégrité" onClick={() => verify.mutate(undefined as never)}><ShieldCheck size={14} /></button>
      <button className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Mettre ${a.fileName} à la corbeille`} title="Corbeille" onClick={() => trash.mutate(undefined as never)}><Trash2 size={14} /></button>
    </li>
  );
}

/** Pièces jointes d'un projet, d'une observation, d'une tâche ou d'un événement (copie locale, intégrité SHA-256). */
export function Attachments({ ownerType, ownerId }: { ownerType: Owner; ownerId: string }) {
  const ui = useUi();
  const q = useQuery({ queryKey: ['attachments', 'list', ownerType, ownerId], queryFn: () => api.attachments.list({ ownerType, ownerId }) });
  const add = useAct(() => api.attachments.add({ ownerType, ownerId }), {
    ok: (r) => { if (r.cancelled) return; ui.toast(r.errors.length ? `${r.added.length} ajoutée(s) — refusée(s) : ${r.errors.join(' ; ')}` : `${r.added.length} pièce(s) jointe(s) ajoutée(s)`); },
  });
  return (
    <div className="space-y-2" data-attachments={ownerType}>
      <div className="flex items-center gap-2"><h3 className="flex items-center gap-1.5 text-sm font-semibold"><Paperclip size={14} />Pièces jointes{q.data?.length ? ` (${q.data.length})` : ''}</h3>
        <Button variant="outline" className="ml-auto" onClick={() => add.mutate(undefined as never)} disabled={add.isPending}><Plus size={13} />Ajouter un fichier</Button></div>
      {q.data?.length ? <ul className="space-y-1.5">{q.data.map((a) => <Row key={a.id} a={a} />)}</ul> : <p className="text-xs text-slate-500">Aucune pièce jointe. Images, PDF, documents Office, textes et journaux (100 Mo max) sont copiés dans MON ESPACE.</p>}
      {q.data?.some((a) => a.missing) && <p className="flex items-center gap-1 text-xs text-red-600"><FolderOpen size={12} />Un fichier est introuvable : restaurez une sauvegarde ou rajoutez-le.</p>}
    </div>
  );
}

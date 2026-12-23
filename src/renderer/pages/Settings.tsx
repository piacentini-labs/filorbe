import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DatabaseBackup, FolderOpen, ShieldCheck } from 'lucide-react';
import { api } from '@/services/api';
import { useAct, useUi } from '@/state';
import { Badge, Button, Modal, card, fmtBytes, fmtDateTime, input } from '@/components/ui';
import type { BackupDto } from '@shared/dto';

function Section({ title, children }: { title: string; children: React.ReactNode }) { return <section className={card}><h2 className="mb-3 font-semibold">{title}</h2>{children}</section>; }

function RestoreDialog({ b, onClose }: { b: BackupDto; onClose: () => void }) {
  const prep = useQuery({ queryKey: ['backups', 'prepare', b.id], queryFn: () => api.backups.restorePrepare({ backupId: b.id }), gcTime: 0, staleTime: 0, retry: false });
  const [phrase, setPhrase] = useState('');
  const confirm = useAct(() => api.backups.restoreConfirm({ restoreToken: prep.data!.restoreToken, confirmation: 'RESTAURER' }));
  return (
    <Modal title="Restaurer une sauvegarde" onClose={onClose}>
      {prep.isError && <p className="text-sm text-red-600">{(prep.error as Error).message}</p>}
      {prep.data && <>
        <p className="mb-2 text-sm">Sauvegarde du <b>{fmtDateTime(prep.data.summary.createdAt)}</b>. <b>Toutes les données actuelles seront remplacées</b> ; un état courant est sauvegardé automatiquement avant. L'application redémarrera.</p>
        <table className="mb-3 w-full text-sm"><thead><tr className="text-left text-xs text-slate-500"><th></th><th>Projets</th><th>Notes</th><th>Tâches</th><th>Événements</th><th>Fichiers</th></tr></thead><tbody>
          {([['Maintenant', prep.data.summary.current], ['Après restauration', prep.data.summary.backup]] as const).map(([l, c]) => <tr key={l} className="border-t border-slate-200 dark:border-slate-700"><td className="py-1 font-medium">{l}</td><td>{c.projects}</td><td>{c.notes}</td><td>{c.tasks}</td><td>{c.events}</td><td>{c.attachments}</td></tr>)}</tbody></table>
        <p className="mb-3 text-xs text-slate-500">Les éléments purgés depuis cette date peuvent réapparaître ; la corbeille reviendra dans l'état de la sauvegarde.</p>
        <label className="block text-sm">Tapez <b>RESTAURER</b> pour confirmer<input className={input + ' mt-1'} value={phrase} onChange={(e) => setPhrase(e.target.value)} autoFocus /></label>
        <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Annuler</Button><Button variant="danger" disabled={phrase !== 'RESTAURER' || confirm.isPending} onClick={() => confirm.mutate(undefined as never)}>Restaurer</Button></div>
      </>}
    </Modal>
  );
}

function ExportSection() {
  const ui = useUi(); const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.list({}) });
  const [format, setFormat] = useState<'json' | 'markdown'>('json'); const [withFiles, setWithFiles] = useState(true); const [sel, setSel] = useState<string[]>([]);
  const run = useAct(() => api.exportsBundle({ format, projectIds: sel.length ? sel : undefined, withFiles: format === 'json' ? withFiles : undefined }), { ok: (r) => ui.toast(`Export créé : ${r.projects} projet(s) — dossier ouvert dans l'Explorateur`) });
  return (
    <Section title="Exports">
      <div className="space-y-2 text-sm">
        <p className="text-xs text-slate-500">Sauvegarde portable lisible sans l'application, ou contexte pour Claude Code. La corbeille n'est jamais exportée. Pour un seul projet, utilisez « Exporter pour Claude » sur sa fiche.</p>
        <div className="flex flex-wrap items-center gap-3">
          <label>Format <select className={input + ' w-auto'} aria-label="Format d'export" value={format} onChange={(e) => setFormat(e.target.value as 'json' | 'markdown')}><option value="json">JSON complet (portable)</option><option value="markdown">Markdown pour Claude Code</option></select></label>
          {format === 'json' && <label className="flex items-center gap-2"><input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />Inclure les pièces jointes</label>}
        </div>
        <details className="rounded-md border border-slate-200 p-2 dark:border-slate-700"><summary className="cursor-pointer">{sel.length ? `${sel.length} projet(s) choisi(s)` : 'Tous les projets (cliquez pour en choisir)'}</summary>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">{projects.data?.items.map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} />{p.name}</label>)}</div></details>
        <Button onClick={() => run.mutate(undefined as never)} disabled={run.isPending}>Exporter</Button>
      </div>
    </Section>
  );
}

export function SettingsPage() {
  const ui = useUi();
  const info = useQuery({ queryKey: ['app', 'info'], queryFn: () => api.app.getInfo() });
  const backups = useQuery({ queryKey: ['backups', 'list'], queryFn: () => api.backups.list() });
  const run = useAct(() => api.backups.run({ label: 'manuelle' }), { msg: 'Sauvegarde créée et vérifiée' });
  const verify = useAct((id: string) => api.backups.verify({ backupId: id }), { ok: (r) => ui.toast(r.ok ? 'Sauvegarde valide' : 'Sauvegarde INVALIDE') });
  const [restore, setRestore] = useState<BackupDto | null>(null);
  const s = ui.settings;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">Paramètres</h1>
      <Section title="Apparence">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="text-sm">Thème<select className={input + ' mt-1'} value={String(s['ui.theme'] ?? 'system')} onChange={(e) => ui.setSetting('ui.theme', e.target.value)}><option value="system">Système</option><option value="light">Clair</option><option value="dark">Sombre</option></select></label>
          <label className="text-sm">Taille du texte ({Math.round(Number(s['ui.fontScale'] ?? 1) * 100)} %)<input type="range" min={0.8} max={1.5} step={0.05} className="mt-2 w-full" value={Number(s['ui.fontScale'] ?? 1)} onChange={(e) => ui.setSetting('ui.fontScale', Number(e.target.value))} /></label>
          <label className="text-sm">Largeur de la barre latérale ({Number(s['ui.sidebarWidth'] ?? 260)} px)<input type="range" min={200} max={420} step={10} className="mt-2 w-full" value={Number(s['ui.sidebarWidth'] ?? 260)} onChange={(e) => ui.setSetting('ui.sidebarWidth', Number(e.target.value))} /></label>
        </div>
      </Section>
      <Section title="Rappels et notifications">
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={s['reminders.enabled'] !== false} onChange={(e) => ui.setSetting('reminders.enabled', e.target.checked)} />Activer les rappels (notifications Windows, même application réduite)</label>
          <label className="flex flex-wrap items-center gap-2">Prévenir
            <select className={input + ' w-auto'} aria-label="Délai de rappel" value={Number(s['reminders.leadMinutes'] ?? 30)} onChange={(e) => ui.setSetting('reminders.leadMinutes', Number(e.target.value))}>{[[0, "à l'heure prévue"], [10, '10 minutes avant'], [30, '30 minutes avant'], [60, '1 heure avant'], [120, '2 heures avant'], [1440, '1 jour avant']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            les tâches avec heure d'échéance et les événements.</label>
          <label className="flex flex-wrap items-center gap-2"><input type="checkbox" checked={s['reminders.digest'] !== false} onChange={(e) => ui.setSetting('reminders.digest', e.target.checked)} />Résumé de la journée (tâches en retard, du jour, événements) à
            <input type="time" className={input + ' w-28'} aria-label="Heure du résumé" value={String(s['reminders.digestTime'] ?? '09:00')} onChange={(e) => e.target.value && ui.setSetting('reminders.digestTime', e.target.value)} /></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s['app.autoStart'] === true} onChange={(e) => ui.setSetting('app.autoStart', e.target.checked)} />Lancer MON ESPACE au démarrage de Windows <span className="text-xs text-slate-500">(facultatif, désactivé par défaut)</span></label>
          <Button variant="outline" onClick={() => api.reminders.test().then((r) => ui.toast(r.shown ? 'Notification envoyée' : 'Notifications indisponibles sur ce poste'))}>Tester une notification</Button>
          <p className="text-xs text-slate-500">Les rappels fonctionnent tant que MON ESPACE est ouvert (fenêtre réduite comprise). Chaque rappel n'est émis qu'une fois.</p>
        </div>
      </Section>
      <Section title="Sauvegardes">
        <div className="mb-3 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s['backup.auto']} onChange={(e) => ui.setSetting('backup.auto', e.target.checked)} />Sauvegarde automatique quotidienne</label>
          <label className="flex items-center gap-2 text-sm">à<input type="time" className={input + ' w-28'} value={String(s['backup.timeLocal'] ?? '12:30')} onChange={(e) => e.target.value && ui.setSetting('backup.timeLocal', e.target.value)} /></label>
          <Button className="ml-auto" onClick={() => run.mutate(undefined as never)} disabled={run.isPending}><DatabaseBackup size={15} />Sauvegarder maintenant</Button>
        </div>
        {backups.data?.length ? <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-700">{backups.data.slice(0, 15).map((b) => (
          <li key={b.id} className="flex items-center gap-3 py-2"><span className="flex-1">{fmtDateTime(b.createdAt)} <Badge>{{ auto: 'auto', manual: 'manuelle', premigration: 'avant migration', prerestore: 'avant restauration' }[b.kind]}</Badge> <span className="text-slate-500">{fmtBytes(b.sizeBytes)}</span></span>
            <Button variant="ghost" onClick={() => verify.mutate(b.id)}><ShieldCheck size={14} />Vérifier</Button><Button variant="outline" onClick={() => setRestore(b)}>Restaurer…</Button></li>
        ))}</ul> : <p className="text-sm text-slate-500">Aucune sauvegarde pour l'instant.</p>}
        <p className="mt-3 text-xs text-slate-500">14 sauvegardes automatiques sont conservées. Chaque sauvegarde est vérifiée avant d'être publiée. Elle contient aussi la corbeille.</p>
      </Section>
      <ExportSection />
      <Section title="Données et version">
        {info.data && <dl className="grid grid-cols-[10rem_1fr] gap-y-1 text-sm"><dt className="text-slate-500">Version</dt><dd>{info.data.version} — compilée le {new Date(__BUILD_TIME__).toLocaleString('fr-FR')}</dd><dt className="text-slate-500">Dossier de données</dt><dd className="break-all">{info.data.dataDir}</dd><dt className="text-slate-500">Schéma de base</dt><dd>v{info.data.schemaVersion}</dd><dt className="text-slate-500">Moteur</dt><dd>Electron {info.data.electron} · Chromium {info.data.chrome} · Node {info.data.node}</dd></dl>}
        <Button className="mt-3" variant="outline" onClick={() => api.app.openDataFolder()}><FolderOpen size={14} />Ouvrir le dossier de données</Button>
        <p className="mt-3 text-xs text-slate-500">Aucune donnée ne quitte cet ordinateur : l'application n'effectue aucune requête réseau.</p>
      </Section>
      {restore && <RestoreDialog b={restore} onClose={() => setRestore(null)} />}
    </div>
  );
}

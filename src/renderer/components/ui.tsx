import { useEffect, useRef, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { X } from 'lucide-react';

export const L = {
  projectStatus: { idea: 'Idée', to_start: 'À démarrer', in_progress: 'En cours', on_hold: 'En attente', struggling: 'En difficulté', done: 'Terminé', archived: 'Archivé' } as Record<string, string>,
  taskStatus: { todo: 'À faire', in_progress: 'En cours', waiting: 'En attente', done: 'Terminée', cancelled: 'Annulée' } as Record<string, string>,
  priority: { low: 'Basse', normal: 'Normale', high: 'Haute', urgent: 'Urgente' } as Record<string, string>,
  noteStatus: { open: 'Ouvert', resolved: 'Résolu' } as Record<string, string>,
  kind: { observation: 'Observation', note: 'Note' } as Record<string, string>,
};
export const PRIORITY_COLOR: Record<string, string> = { low: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200', normal: 'bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200', high: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200', urgent: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' };

export const input = 'w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800';
export const card = 'rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900';

export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'outline' }) {
  const v = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50',
    ghost: 'hover:bg-slate-200/70 dark:hover:bg-slate-700/60',
    outline: 'border border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800',
    danger: 'bg-red-600 text-white hover:bg-red-700 disabled:opacity-50',
  }[variant];
  return <button type="button" {...p} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${v} ${className}`} />;
}

export function Badge({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${className || 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}`}>{children}</span>;
}

export function Field({ label, error, children }: { label: string; error?: string[]; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{label}</span>
      {children}
      {error?.map((e) => <span key={e} className="mt-0.5 block text-xs text-red-600">{e}</span>)}
    </label>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>('input,textarea,select,button')?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/50 p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`mt-8 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl bg-white p-5 shadow-2xl dark:bg-slate-900`}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2><Button variant="ghost" aria-label="Fermer" onClick={onClose}><X size={16} /></Button></div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) { return <p className="py-8 text-center text-sm text-slate-500">{children}</p>; }

export function fmtDateTime(iso: string | null): string { return iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''; }
export function fmtDate(d: string | null): string { return d ? new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('fr-FR') : ''; }
export function fmtBytes(n: number): string { return n < 1024 ? `${n} o` : n < 1048576 ? `${(n / 1024).toFixed(1)} Ko` : `${(n / 1048576).toFixed(1)} Mo`; }

import { useEffect, useState, type FormEvent } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Archive, Bot, BookOpen, CalendarDays, FolderKanban, LayoutDashboard, ListChecks, PanelRightClose, PanelRightOpen, Plus, Search, Settings, X, Zap } from 'lucide-react';
import { api } from '@/services/api';
import { UiProvider, useUi } from '@/state';
import { Button, input } from '@/components/ui';
import { ModalHost } from '@/components/forms';
import { ContextPanel } from '@/components/entities';
import { ProjectSwitcher } from '@/components/scope';
import { Dashboard } from '@/pages/Dashboard';
import { ProjectsPage, ProjectDetail } from '@/pages/Projects';
import { JournalPage } from '@/pages/Journal';
import { TasksPage } from '@/pages/Tasks';
import { AgendaPage } from '@/pages/Agenda';
import { ArchivesPage } from '@/pages/Archives';
import { AssistantPage } from '@/pages/Assistant';
import { SearchPage } from '@/pages/Search';
import { SettingsPage } from '@/pages/Settings';

const NAV = [
  { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Mes projets', icon: FolderKanban },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/tasks', label: 'Mes tâches', icon: ListChecks },
  { to: '/journal', label: 'Carnet de bord', icon: BookOpen },
  { to: '/archives', label: 'Archives', icon: Archive },
  { to: '/assistant', label: 'Assistant IA', icon: Bot },
  { to: '/settings', label: 'Paramètres', icon: Settings },
];

function TopSearch() {
  const nav = useNavigate(); const [q, setQ] = useState('');
  useEffect(() => api.on.navigate((p) => { if (typeof p?.route === 'string' && p.route.startsWith('/')) nav(p.route); }), [nav]);
  const go = (e: FormEvent) => { e.preventDefault(); if (q.trim()) nav('/search?q=' + encodeURIComponent(q.trim())); };
  return (
    <form onSubmit={go} className="relative w-full max-w-md">
      <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
      <input id="global-search" className={input + ' pl-8'} placeholder="Rechercher partout… (Ctrl+K)" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

function Shell() {
  const ui = useUi();
  const trash = useQuery({ queryKey: ['trash', 'stats'], queryFn: () => api.trash.stats() });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api.dashboard.get() });
  const mcpSt = useQuery({ queryKey: ['mcp', 'state'], queryFn: () => api.mcp.getState() });
  const loc = useLocation();
  // Le panneau de droite ne montre que l'élément sélectionné DANS la page courante : changer de rubrique l'efface.
  useEffect(() => { if (ui.sel && ui.selPath !== loc.pathname) ui.select(null); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const scopeProjectId = ui.scope.kind === 'project' ? ui.scope.id : null;
  const width = Number(ui.settings['ui.sidebarWidth'] ?? 240);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('global-search')?.focus(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="flex h-screen overflow-hidden">
      <nav aria-label="Navigation principale" style={{ width }} className="flex shrink-0 flex-col border-r border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2 px-2 text-lg font-bold leading-tight tracking-tight"><img src="./filorbe.png" alt="" className="h-11 w-11 shrink-0" /><div>FILORBE<div className="text-xs font-normal text-slate-500">Personal Workspace</div></div></div>
        <ProjectSwitcher />
        <Button className="mb-3 w-full justify-center" onClick={() => ui.openCapture()}><Zap size={16} />Capture rapide<span className="ml-1 text-xs opacity-70">Ctrl+N</span></Button>
        <ul className="space-y-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}><NavLink to={to} end={end} className={({ isActive }) => `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm ${isActive ? 'bg-indigo-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
              <Icon size={17} />{label}{to === '/archives' && (trash.data?.batches ?? 0) > 0 && <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-xs text-white" title="Éléments en corbeille">{trash.data!.batches}</span>}{to === '/assistant' && (mcpSt.data?.pending ?? 0) > 0 && <span className="ml-auto rounded-full bg-indigo-600 px-1.5 text-xs text-white" title="Propositions de Claude à valider">{mcpSt.data!.pending}</span>}{to === '/journal' && (dash.data?.inboxCount ?? 0) > 0 && <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-xs text-white" title="Notes à trier (sans projet)">{dash.data!.inboxCount}</span>}
            </NavLink></li>
          ))}
        </ul>
        <p className="mt-auto px-2 pt-3 text-[11px] leading-tight text-slate-400" title="Date et heure de compilation de la version affichée">Version compilée le {new Date(__BUILD_TIME__).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</p>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900">
          <TopSearch />
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={() => ui.edit({ type: 'task', initial: { projectId: scopeProjectId } })}><Plus size={14} />Tâche</Button>
            <Button variant="ghost" title="Panneau de détails : s'ouvre quand vous sélectionnez un élément" aria-label={ui.panelOpen ? 'Désactiver le panneau de détails' : 'Activer le panneau de détails'} onClick={() => ui.setPanelOpen(!ui.panelOpen)}>{ui.panelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}</Button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-auto p-5">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/:id" element={<ProjectDetail />} />
              <Route path="/agenda" element={<AgendaPage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/journal" element={<JournalPage />} />
              <Route path="/archives" element={<ArchivesPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/assistant" element={<AssistantPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Dashboard />} />
            </Routes>
          </main>
          {ui.panelOpen && ui.sel && (
            <aside aria-label="Détails" className="w-[22rem] shrink-0 overflow-auto border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800">Détails de l'élément sélectionné<Button variant="ghost" aria-label="Fermer le panneau" onClick={() => ui.select(null)}><X size={14} /></Button></div>
              <ContextPanel />
            </aside>
          )}
        </div>
      </div>
      <ModalHost />
      <div className="fixed bottom-4 right-4 z-[60] space-y-2" role="status" aria-live="polite">
        {ui.toasts.map((t) => (
          <div key={t.id} className="flex items-center gap-3 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
            {t.msg}{t.action && <button className="font-semibold underline" onClick={t.action.run}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5_000, refetchOnWindowFocus: false } } });

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <UiProvider><HashRouter><Shell /></HashRouter></UiProvider>
    </QueryClientProvider>
  );
}

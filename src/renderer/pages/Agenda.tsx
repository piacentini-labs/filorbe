import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { Draggable } from '@fullcalendar/interaction';
import frLocale from '@fullcalendar/core/locales/fr';
import type { EventDropArg, EventInput } from '@fullcalendar/core';
import { Plus } from 'lucide-react';
import { api } from '@/services/api';
import { errMsg, useUi } from '@/state';
import { Button, Empty, card } from '@/components/ui';
import { ScopeBanner, useScopeInfo } from '@/components/scope';

const pad = (n: number) => String(n).padStart(2, '0');
/** Décale de n jours civils (une journée peut durer 23 ou 25 h aux changements d'heure). */
const shiftDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function AgendaPage() {
  const ui = useUi(); const cal = useRef<FullCalendar>(null); const side = useRef<HTMLDivElement>(null);
  const info = useScopeInfo(); const projectId = info.filter; const scopeKey = String(projectId);
  const [showSide, setShowSide] = useState(() => window.innerWidth >= 1500); // colonne repliable : laisse la place au calendrier
  const unscheduled = useQuery({ queryKey: ['tasks', 'unscheduled', scopeKey], queryFn: () => api.tasks.listUnscheduled({ projectId }) });

  useEffect(() => api.on.dataChanged(() => cal.current?.getApi().refetchEvents()), []);
  useEffect(() => { cal.current?.getApi().refetchEvents(); }, [scopeKey]);
  useEffect(() => {
    if (!side.current || !showSide) return;
    const d = new Draggable(side.current, { itemSelector: '.task-drag', eventData: (el) => ({ title: el.dataset['title'] ?? '', duration: '01:00', extendedProps: { taskId: el.dataset['id'] }, create: true }) });
    return () => d.destroy();
  }, [showSide]);

  const load = async (info: { start: Date; end: Date }, ok: (e: EventInput[]) => void, ko: (e: Error) => void) => {
    try {
      const list = await api.events.listRange({ from: info.start.toISOString(), to: info.end.toISOString(), projectId });
      ok(list.map((e) => ({
        id: e.id, title: e.title, allDay: e.allDay, start: e.allDay ? e.startDate! : e.startAt!, end: e.allDay ? e.endDate! : e.endAt!,
        editable: !e.isReadOnly, classNames: e.status === 'cancelled' ? ['opacity-50'] : [], extendedProps: { version: e.version },
      })));
    } catch (e) { ko(e as Error); }
  };

  const moved = async (arg: EventDropArg | { event: EventDropArg['event']; revert: () => void }) => {
    const ev = arg.event;
    try {
      const v = ev.extendedProps['version'] as number;
      if (ev.allDay) await api.events.move({ id: ev.id, v, allDay: true, startDate: localDate(ev.start!), endDate: localDate(ev.end ?? shiftDays(ev.start!, 1)) });
      else await api.events.move({ id: ev.id, v, allDay: false, startAt: ev.start!.toISOString(), endAt: (ev.end ?? new Date(ev.start!.getTime() + 36e5)).toISOString() });
    } catch (e) { ui.toast(errMsg(e)); arg.revert(); cal.current?.getApi().refetchEvents(); }
  };

  return (
    <div className="mx-auto flex max-w-7xl gap-5">
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">Agenda</h1>
          <Button variant="outline" onClick={() => setShowSide(!showSide)}>{showSide ? 'Masquer' : 'Afficher'} les tâches non planifiées ({unscheduled.data?.length ?? 0})</Button>
          <Button className="ml-auto" onClick={() => ui.edit({ type: 'event', initial: { projectId: info.projectId } })}><Plus size={14} />Nouvel événement</Button></div>
        <ScopeBanner what="Événements" />
        <div className={card}>
          <FullCalendar
            ref={cal} plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]} locales={[frLocale]} locale="fr" firstDay={1} height="auto" nowIndicator
            initialView="dayGridMonth" headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay' }}
            buttonText={{ month: 'Mois', week: 'Semaine', day: 'Jour', today: "Aujourd'hui" }}
            events={load} editable selectable droppable
            select={(s) => { ui.edit({ type: 'event', initial: s.allDay ? { projectId: info.projectId, allDay: true, start: s.startStr.slice(0, 10), end: localDate(shiftDays(s.end, -1)) } : { projectId: info.projectId, start: `${localDate(s.start)}T${pad(s.start.getHours())}:${pad(s.start.getMinutes())}`, end: `${localDate(s.end)}T${pad(s.end.getHours())}:${pad(s.end.getMinutes())}` } }); }}
            eventClick={(i) => ui.select({ type: 'event', id: i.event.id })}
            eventDrop={moved} eventResize={moved as never}
            eventReceive={async (i) => {
              const taskId = i.event.extendedProps['taskId'] as string; const s = i.event.start!;
              i.event.remove();
              try {
                if (i.event.allDay) await api.events.createFromTask({ taskId, allDay: true, startDate: localDate(s) });
                else await api.events.createFromTask({ taskId, allDay: false, startAt: s.toISOString(), endAt: (i.event.end ?? new Date(s.getTime() + 36e5)).toISOString() });
                ui.toast('Tâche planifiée');
              } catch (e) { ui.toast(errMsg(e)); }
              cal.current?.getApi().refetchEvents();
            }}
          />
        </div>
      </div>
      {showSide && <aside ref={side} className="w-56 shrink-0 space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Tâches non planifiées</h2>
        <p className="text-xs text-slate-500">Glissez une tâche dans le calendrier pour la planifier.</p>
        {unscheduled.data?.length ? unscheduled.data.map((t) => (
          <div key={t.id} data-id={t.id} data-title={t.title} className="task-drag cursor-grab rounded-md border border-slate-200 bg-white p-2 text-sm shadow-sm active:cursor-grabbing dark:border-slate-700 dark:bg-slate-900">
            <div className="truncate font-medium">{t.title}</div>{t.dueDate && <div className="text-xs text-slate-500">échéance {t.dueDate}</div>}
          </div>
        )) : <Empty>Tout est planifié.</Empty>}
      </aside>}
    </div>
  );
}

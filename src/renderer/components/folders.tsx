import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import type { FolderDto, ProjectDto } from '@shared/dto';

export function useFolders() {
  return useQuery({ queryKey: ['folders', 'list'], queryFn: () => api.folders.list() });
}

export interface Group { folder: FolderDto | null; projects: ProjectDto[] }

/** Regroupe les projets par dossier (ordre des dossiers), « Sans dossier » en dernier. Un dossier vide n'apparaît que si `keepEmpty`. */
export function groupByFolder(projects: ProjectDto[], folders: FolderDto[], keepEmpty = false): Group[] {
  const known = new Set(folders.map((f) => f.id));
  const out: Group[] = folders.map((f) => ({ folder: f, projects: projects.filter((p) => p.folderId === f.id) }));
  const loose = projects.filter((p) => !p.folderId || !known.has(p.folderId));
  const groups = keepEmpty ? out : out.filter((g) => g.projects.length);
  return [...groups, { folder: null, projects: loose }];
}

/** Options d'un <select> de projets, groupées par dossier (ne jamais confondre dossier et projet : un dossier n'est pas sélectionnable). */
export function ProjectOptions({ projects, extra }: { projects: ProjectDto[]; extra?: ProjectDto | null }) {
  const folders = useFolders();
  const groups = groupByFolder(projects, folders.data ?? []);
  const onlyLoose = groups.length === 1;
  return (
    <>
      {groups.filter((g) => g.projects.length).map((g) => (
        <optgroup key={g.folder?.id ?? 'none'} label={onlyLoose ? 'Projets' : g.folder ? `Dossier : ${g.folder.name}` : 'Sans dossier'}>
          {g.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </optgroup>
      ))}
      {extra && <optgroup label="Archivé"><option value={extra.id}>{extra.name} (archivé)</option></optgroup>}
    </>
  );
}

/** Sélecteur de dossier d'un projet. */
export function FolderSelect({ value, onChange, className, label = 'Dossier du projet' }: { value: string | null; onChange: (v: string | null) => void; className?: string; label?: string }) {
  const folders = useFolders();
  return (
    <select aria-label={label} className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Sans dossier</option>
      {folders.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
  );
}

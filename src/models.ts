export const UT_NAMES = ['UT 5001', 'UT 5101', 'UT 5201', 'UT 5401', 'UT 5501', 'UT 5901'] as const;
export const ACTION_TYPES = ['Eléctrico', 'Mecánico', 'Programación', 'Mantenimiento'] as const;
export const DEFAULT_PROJECT_ID = 'proyecto-principal';
export const DEFAULT_PROJECT_NAME = 'Proyecto principal';

export type ActionType = (typeof ACTION_TYPES)[number];

export interface Project {
  id: string;
  name: string;
  order: number;
  isDefault: boolean;
}

export interface UtRecord {
  id: string;
  projectId: string;
  date: string;
  utName: string;
  actionType: ActionType;
  title: string;
  whatHappened: string;
  howResolved: string;
  content?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface RecordsRepository {
  listProjects(): Promise<Project[]>;
  createProject(name: string): Promise<void>;
  renameProject(id: string, name: string): Promise<void>;
  deleteProject(id: string): Promise<void>;
  reorderProjects(projectIds: string[]): Promise<void>;
  setDefaultProject(id: string): Promise<void>;
  listRecords(): Promise<UtRecord[]>;
  saveRecord(record: UtRecord): Promise<void>;
  deleteRecord(id: string): Promise<void>;
  listUTs(projectId: string): Promise<string[]>;
  createUT(projectId: string, name: string): Promise<void>;
  renameUT(projectId: string, currentName: string, newName: string): Promise<void>;
  deleteUT(projectId: string, name: string): Promise<number>;
}

export function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
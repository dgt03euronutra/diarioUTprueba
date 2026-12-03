import { DEFAULT_PROJECT_ID, DEFAULT_PROJECT_NAME, UT_NAMES } from './models';
import type { Project, RecordsRepository, UtRecord } from './models';

const DATABASE_NAME = 'diario-uts-local';
const DATABASE_VERSION = 3;
const RECORD_STORE = 'records';
const UT_STORE = 'uts';
const PROJECT_STORE = 'projects';

const waitForTransaction = (transaction: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onerror = () => reject(transaction.error);
  transaction.onabort = () => reject(transaction.error);
});

export class IndexedDbRecordsRepository implements RecordsRepository {
  private databasePromise: Promise<IDBDatabase> | null = null;

  async listProjects(): Promise<Project[]> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(PROJECT_STORE, 'readonly').objectStore(PROJECT_STORE).getAll();
      request.onsuccess = () => resolve((request.result as Project[]).sort((first, second) => first.order - second.order));
      request.onerror = () => reject(request.error);
    });
  }

  async createProject(name: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(PROJECT_STORE, 'readwrite');
    const projects = transaction.objectStore(PROJECT_STORE);
    const request = projects.getAll();
    request.onsuccess = () => projects.add({
      id: crypto.randomUUID(),
      name,
      order: request.result.length,
      isDefault: request.result.length === 0,
    } satisfies Project);
    await waitForTransaction(transaction);
  }

  async renameProject(id: string, name: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(PROJECT_STORE, 'readwrite');
    const projects = transaction.objectStore(PROJECT_STORE);
    const request = projects.get(id);
    request.onsuccess = () => {
      if (request.result) projects.put({ ...request.result, name });
    };
    await waitForTransaction(transaction);
  }

  async deleteProject(id: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction([PROJECT_STORE, UT_STORE, RECORD_STORE], 'readwrite');
    const projects = transaction.objectStore(PROJECT_STORE);
    const projectRequest = projects.get(id);
    projectRequest.onsuccess = () => {
      if (projectRequest.result?.isDefault) {
        transaction.abort();
        return;
      }
      projects.delete(id);
      const remainingProjects = projects.getAll();
      remainingProjects.onsuccess = () => {
        (remainingProjects.result as Project[])
          .sort((first, second) => first.order - second.order)
          .forEach((project, order) => projects.put({ ...project, order }));
      };
      const units = transaction.objectStore(UT_STORE);
      const unitRequest = units.getAll();
      unitRequest.onsuccess = () => {
        (unitRequest.result as { projectId: string; name: string }[])
          .filter((unit) => unit.projectId === id)
          .forEach((unit) => units.delete([id, unit.name]));
      };
      const records = transaction.objectStore(RECORD_STORE);
      const recordRequest = records.getAll();
      recordRequest.onsuccess = () => {
        (recordRequest.result as UtRecord[])
          .filter((record) => record.projectId === id)
          .forEach((record) => records.delete(record.id));
      };
    };
    await waitForTransaction(transaction);
  }

  async reorderProjects(projectIds: string[]): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(PROJECT_STORE, 'readwrite');
    const projects = transaction.objectStore(PROJECT_STORE);
    const request = projects.getAll();
    request.onsuccess = () => {
      const existing = request.result as Project[];
      if (projectIds.length !== existing.length || new Set(projectIds).size !== existing.length
        || existing.some((project) => !projectIds.includes(project.id))) {
        transaction.abort();
        return;
      }
      projectIds.forEach((id, order) => {
        const project = existing.find((item) => item.id === id);
        if (project) projects.put({ ...project, order });
      });
    };
    await waitForTransaction(transaction);
  }

  async setDefaultProject(id: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(PROJECT_STORE, 'readwrite');
    const projects = transaction.objectStore(PROJECT_STORE);
    const request = projects.getAll();
    request.onsuccess = () => {
      const listed = request.result as Project[];
      if (!listed.some((project) => project.id === id)) {
        transaction.abort();
        return;
      }
      listed.forEach((project) => projects.put({ ...project, isDefault: project.id === id }));
    };
    await waitForTransaction(transaction);
  }

  async listRecords(): Promise<UtRecord[]> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(RECORD_STORE, 'readonly').objectStore(RECORD_STORE).getAll();
      request.onsuccess = () => resolve(request.result as UtRecord[]);
      request.onerror = () => reject(request.error);
    });
  }

  async saveRecord(record: UtRecord): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(RECORD_STORE, 'readwrite');
    transaction.objectStore(RECORD_STORE).put(record);
    await waitForTransaction(transaction);
  }

  async deleteRecord(id: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(RECORD_STORE, 'readwrite');
    transaction.objectStore(RECORD_STORE).delete(id);
    await waitForTransaction(transaction);
  }

  async listUTs(projectId: string): Promise<string[]> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(UT_STORE, 'readonly').objectStore(UT_STORE).getAll();
      request.onsuccess = () => resolve((request.result as { projectId: string; name: string }[])
        .filter((unit) => unit.projectId === projectId)
        .map((unit) => unit.name)
        .sort((first, second) => first.localeCompare(second, 'es', { numeric: true })));
      request.onerror = () => reject(request.error);
    });
  }

  async createUT(projectId: string, name: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(UT_STORE, 'readwrite');
    transaction.objectStore(UT_STORE).add({ projectId, name });
    await waitForTransaction(transaction);
  }

  async renameUT(projectId: string, currentName: string, newName: string): Promise<void> {
    if (currentName === newName) return;
    const database = await this.openDatabase();
    const transaction = database.transaction([UT_STORE, RECORD_STORE], 'readwrite');
    const units = transaction.objectStore(UT_STORE);
    const existing = units.get([projectId, currentName]);
    existing.onsuccess = () => {
      if (!existing.result) {
        transaction.abort();
        return;
      }
      units.delete([projectId, currentName]);
      units.add({ projectId, name: newName });
      const records = transaction.objectStore(RECORD_STORE);
      const allRecords = records.getAll();
      allRecords.onsuccess = () => {
        (allRecords.result as UtRecord[])
          .filter((record) => record.projectId === projectId && record.utName === currentName)
          .forEach((record) => records.put({ ...record, utName: newName }));
      };
    };
    await waitForTransaction(transaction);
  }

  async deleteUT(projectId: string, name: string): Promise<number> {
    const database = await this.openDatabase();
    const transaction = database.transaction([UT_STORE, RECORD_STORE], 'readwrite');
    const records = transaction.objectStore(RECORD_STORE);
    const allRecords = records.getAll();
    let deletedCount = 0;
    allRecords.onsuccess = () => {
      (allRecords.result as UtRecord[])
        .filter((record) => record.projectId === projectId && record.utName === name)
        .forEach((record) => {
          records.delete(record.id);
          deletedCount += 1;
        });
      transaction.objectStore(UT_STORE).delete([projectId, name]);
    };
    await waitForTransaction(transaction);
    return deletedCount;
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (!this.databasePromise) {
      this.databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = (event) => {
          const database = request.result;
          const transaction = request.transaction!;
          if (!database.objectStoreNames.contains(RECORD_STORE)) {
            database.createObjectStore(RECORD_STORE, { keyPath: 'id' });
          }

          if (event.oldVersion === 0) {
            const projects = database.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
            projects.add({ id: DEFAULT_PROJECT_ID, name: DEFAULT_PROJECT_NAME, order: 0, isDefault: true } satisfies Project);
            const units = database.createObjectStore(UT_STORE, { keyPath: ['projectId', 'name'] });
            UT_NAMES.forEach((name) => units.add({ projectId: DEFAULT_PROJECT_ID, name }));
            return;
          }

          const existingRecords = transaction.objectStore(RECORD_STORE).getAll();
          const hasUnitStore = database.objectStoreNames.contains(UT_STORE);
          const existingUnits = hasUnitStore ? transaction.objectStore(UT_STORE).getAll() : null;
          let units: { name: string }[] | null = hasUnitStore
            ? null
            : [...UT_NAMES].map((name) => ({ name }));
          let records: UtRecord[] | null = null;
          const migrate = (): void => {
            if (!units || !records) return;
            const projects = database.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
            projects.add({ id: DEFAULT_PROJECT_ID, name: DEFAULT_PROJECT_NAME, order: 0, isDefault: true } satisfies Project);
            if (hasUnitStore) database.deleteObjectStore(UT_STORE);
            const migratedUnits = database.createObjectStore(UT_STORE, { keyPath: ['projectId', 'name'] });
            units.forEach((unit) => migratedUnits.add({ projectId: DEFAULT_PROJECT_ID, name: unit.name }));
            const recordStore = transaction.objectStore(RECORD_STORE);
            records.forEach((record) => recordStore.put({ ...record, projectId: DEFAULT_PROJECT_ID }));
          };
          if (existingUnits) existingUnits.onsuccess = () => {
            units = existingUnits.result as { name: string }[];
            migrate();
          };
          existingRecords.onsuccess = () => {
            records = existingRecords.result as UtRecord[];
            migrate();
          };
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    return this.databasePromise;
  }
}

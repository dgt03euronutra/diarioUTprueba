import { beforeEach, describe, expect, it } from 'vitest';
import { initDiary } from './diary';
import { DEFAULT_PROJECT_ID, DEFAULT_PROJECT_NAME, UT_NAMES } from './models';
import type { Project, RecordsRepository, UtRecord } from './models';

class MemoryRepository implements RecordsRepository {
  records: UtRecord[] = [];
  projects: Project[] = [{ id: DEFAULT_PROJECT_ID, name: DEFAULT_PROJECT_NAME, order: 0, isDefault: true }];
  units = new Map<string, string[]>([[DEFAULT_PROJECT_ID, [...UT_NAMES]]]);

  async listProjects(): Promise<Project[]> {
    return structuredClone(this.projects);
  }

  async createProject(name: string): Promise<void> {
    const id = crypto.randomUUID();
    this.projects.push({ id, name, order: this.projects.length, isDefault: false });
    this.units.set(id, []);
  }

  async renameProject(id: string, name: string): Promise<void> {
    this.projects = this.projects.map((project) => project.id === id ? { ...project, name } : project);
  }

  async deleteProject(id: string): Promise<void> {
    if (this.projects.find((project) => project.id === id)?.isDefault) throw new Error('No se puede eliminar el proyecto predeterminado.');
    this.projects = this.projects.filter((project) => project.id !== id).map((project, order) => ({ ...project, order }));
    this.units.delete(id);
    this.records = this.records.filter((record) => record.projectId !== id);
  }

  async reorderProjects(projectIds: string[]): Promise<void> {
    this.projects = projectIds.map((id, order) => ({ ...this.projects.find((project) => project.id === id)!, order }));
  }

  async setDefaultProject(id: string): Promise<void> {
    this.projects = this.projects.map((project) => ({ ...project, isDefault: project.id === id }));
  }

  async listRecords(): Promise<UtRecord[]> {
    return structuredClone(this.records);
  }

  async saveRecord(record: UtRecord): Promise<void> {
    const index = this.records.findIndex((item) => item.id === record.id);
    if (index < 0) this.records.push(structuredClone(record));
    else this.records[index] = structuredClone(record);
  }

  async deleteRecord(id: string): Promise<void> {
    this.records = this.records.filter((record) => record.id !== id);
  }

  async listUTs(projectId: string): Promise<string[]> {
    return [...(this.units.get(projectId) ?? [])];
  }

  async createUT(projectId: string, name: string): Promise<void> {
    this.units.get(projectId)!.push(name);
  }

  async renameUT(projectId: string, currentName: string, newName: string): Promise<void> {
    this.units.set(projectId, this.units.get(projectId)!.map((name) => name === currentName ? newName : name));
    this.records = this.records.map((record) => record.projectId === projectId && record.utName === currentName
      ? { ...record, utName: newName }
      : record);
  }

  async deleteUT(projectId: string, name: string): Promise<number> {
    const matching = this.records.filter((record) => record.projectId === projectId && record.utName === name);
    this.records = this.records.filter((record) => record.projectId !== projectId || record.utName !== name);
    this.units.set(projectId, this.units.get(projectId)!.filter((unit) => unit !== name));
    return matching.length;
  }
}

describe('diario de intervenciones', () => {
  let repository: MemoryRepository;
  let container: HTMLElement;

  const waitForUi = async (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));

  beforeEach(async () => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
    }
    repository = new MemoryRepository();
    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector('#app')!;
  });

  it('muestra todas las UT y permite guardar un registro obligatorio', async () => {
    initDiary(container, repository);
    await waitForUi();
    expect(container.querySelectorAll('.ut-section')).toHaveLength(6);
    expect(container.querySelectorAll('.record-list:not([hidden])')).toHaveLength(0);
    expect(container.querySelector('.ut-toggle__chevron')).toBeNull();
    container.querySelector('[data-action="new-record"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const form = container.querySelector<HTMLFormElement>('.record-form')!;
    expect(form.querySelector<HTMLInputElement>('[name="date"]')!.value).not.toBe('');
    form.querySelector<HTMLSelectElement>('[name="utName"]')!.value = 'UT 5001';
    form.querySelector<HTMLSelectElement>('[name="actionType"]')!.value = 'Eléctrico';
    form.querySelector<HTMLInputElement>('[name="title"]')!.value = 'Revisión de cuadro';
    form.querySelector<HTMLTextAreaElement>('[name="whatHappened"]')!.value = 'Se soltó una conexión.';
    form.querySelector<HTMLTextAreaElement>('[name="howResolved"]')!.value = 'Se fijó y se comprobó el funcionamiento.';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitForUi();

    expect(repository.records).toHaveLength(1);
    expect(repository.records[0].projectId).toBe(DEFAULT_PROJECT_ID);
    expect(repository.records[0].utName).toBe('UT 5001');
    expect(repository.records[0].whatHappened).toBe('Se soltó una conexión.');
    expect(repository.records[0].howResolved).toBe('Se fijó y se comprobó el funcionamiento.');
    expect(container.querySelector('.record-row__title')?.textContent).toBe('Revisión de cuadro');
    expect(container.querySelector('.record-row')?.textContent).not.toContain('Se soltó una conexión.');
  });

  it('muestra los dos apartados en detalle y conserva el texto plano antiguo', async () => {
    repository.records.push({
      id: 'entry-1', projectId: DEFAULT_PROJECT_ID, date: '2026-10-05', utName: 'UT 5001', actionType: 'Programación',
      title: '<img src=x onerror=alert(1)>', content: '<script>alert(1)</script>\nDetalle', createdAt: 1,
    } as UtRecord);
    initDiary(container, repository);
    await waitForUi();
    container.querySelector('[data-action="detail"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(container.querySelector('.record-row img')).toBeNull();
    expect(container.querySelector('.detail-content__section h3')?.textContent).toBe('¿Qué ha ocurrido?');
    expect(container.querySelector('.detail-content__section p')?.textContent).toBe('<script>alert(1)</script>\nDetalle');
    expect(container.querySelectorAll('.detail-content__section h3')[1].textContent).toBe('¿Cómo se ha solucionado?');
    expect(container.querySelector<HTMLDialogElement>('.dialog')?.open).toBe(true);
    container.querySelector('[data-action="close"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.dialog')).toBeNull();
  });

  it('edita un registro tras una confirmación llamativa', async () => {
    repository.records = [{
      id: 'editable', projectId: DEFAULT_PROJECT_ID, date: '2026-10-05', utName: 'UT 5001', actionType: 'Mecánico',
      title: 'Título original', whatHappened: 'Ocurrió algo', howResolved: 'Se reparó', createdAt: 1,
    }];
    initDiary(container, repository);
    await waitForUi();
    container.querySelector('[data-action="detail"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector('[data-action="edit-record"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const form = container.querySelector<HTMLFormElement>('.record-form')!;
    expect(form.querySelector<HTMLInputElement>('[name="title"]')!.value).toBe('Título original');
    form.querySelector<HTMLInputElement>('[name="title"]')!.value = 'Título corregido';
    form.querySelector<HTMLTextAreaElement>('[name="whatHappened"]')!.value = 'Descripción corregida';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(repository.records[0].title).toBe('Título original');
    expect(container.querySelector('.confirmation-mark')).toBeTruthy();
    container.querySelector('[data-action="confirm-save"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();

    expect(repository.records).toHaveLength(1);
    expect(repository.records[0].title).toBe('Título corregido');
    expect(repository.records[0].whatHappened).toBe('Descripción corregida');
    expect(container.querySelector('#detail-heading')?.textContent).toBe('Título corregido');
  });

  it('elimina un registro con una confirmación explícita', async () => {
    repository.records = [{
      id: 'deletable', projectId: DEFAULT_PROJECT_ID, date: '2026-10-05', utName: 'UT 5001', actionType: 'Mecánico',
      title: 'Registro a eliminar', whatHappened: 'Incidencia', howResolved: 'Solución', createdAt: 1,
    }];
    initDiary(container, repository);
    await waitForUi();
    container.querySelector('[data-action="detail"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector('[data-action="delete-record"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(repository.records).toHaveLength(1);
    expect(container.querySelector('.confirmation-mark')?.textContent).toBe('!');
    container.querySelector('[data-action="confirm-delete"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();

    expect(repository.records).toHaveLength(0);
    expect(container.querySelector('.dialog')).toBeNull();
  });

  it('crea, renombra y elimina UT conservando los registros al renombrar', async () => {
    repository.records = [{
      id: 'unit-record', projectId: DEFAULT_PROJECT_ID, date: '2026-10-05', utName: 'UT 5001', actionType: 'Mecánico',
      title: 'Asociado a UT', whatHappened: 'Incidencia', howResolved: 'Reparado', createdAt: 1,
    }];
    initDiary(container, repository);
    await waitForUi();

    expect(container.querySelector('.list-heading [data-action="manage-units"]')).toBeNull();
    const menuOptions = container.querySelectorAll<HTMLButtonElement>('.footer-menu__option');
    expect(menuOptions[0].dataset.action).toBe('manage-projects');
    expect(menuOptions[1].dataset.action).toBe('export');
    container.querySelector('[data-action="manage-projects"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector(`[data-action="manage-project-units"][data-project="${DEFAULT_PROJECT_ID}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector('[data-action="new-unit"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector<HTMLInputElement>('[name="unitName"]')!.value = 'UT 6001';
    container.querySelector<HTMLFormElement>('.unit-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitForUi();
    expect(repository.units.get(DEFAULT_PROJECT_ID)).toContain('UT 6001');

    container.querySelector('[data-action="edit-unit"][data-ut="UT 5001"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector<HTMLInputElement>('[name="unitName"]')!.value = 'UT 5002';
    container.querySelector<HTMLFormElement>('.unit-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(repository.records[0].utName).toBe('UT 5001');
    container.querySelector('[data-action="confirm-save"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    expect(repository.units.get(DEFAULT_PROJECT_ID)).toContain('UT 5002');
    expect(repository.units.get(DEFAULT_PROJECT_ID)).not.toContain('UT 5001');
    expect(repository.records[0].utName).toBe('UT 5002');

    container.querySelector('[data-action="delete-unit"][data-ut="UT 5002"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(repository.records).toHaveLength(1);
    expect(container.querySelector('#confirmation-heading')?.textContent).toBe('¿Eliminar esta UT?');
    expect(container.querySelector('.confirmation-copy')?.textContent).toBe('También se eliminará el registro asociado.');
    container.querySelector('[data-action="confirm-delete"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    expect(repository.units.get(DEFAULT_PROJECT_ID)).not.toContain('UT 5002');
    expect(repository.records).toHaveLength(0);
  });

  it('mantiene proyectos aislados, navega en ciclo y gestiona orden, proyecto por defecto y borrado', async () => {
    initDiary(container, repository);
    await waitForUi();

    container.querySelector('[data-action="manage-projects"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector('[data-action="new-project"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector<HTMLInputElement>('[name="projectName"]')!.value = 'Proyecto B';
    container.querySelector<HTMLFormElement>('.project-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitForUi();

    const projectB = repository.projects.find((project) => project.name === 'Proyecto B')!;
    expect(projectB).toBeTruthy();
    container.querySelector(`[data-action="manage-project-units"][data-project="${projectB.id}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector('[data-action="new-unit"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector<HTMLInputElement>('[name="unitName"]')!.value = 'UT 5001';
    container.querySelector<HTMLFormElement>('.unit-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitForUi();
    expect(repository.units.get(projectB.id)).toEqual(['UT 5001']);
    expect(repository.units.get(DEFAULT_PROJECT_ID)).toContain('UT 5001');

    container.querySelector('[data-action="back-project-manager"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector(`[data-action="move-project-up"][data-project="${projectB.id}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    expect(repository.projects[0].id).toBe(projectB.id);
    container.querySelector(`[data-action="set-default-project"][data-project="${projectB.id}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    expect(repository.projects.find((project) => project.id === projectB.id)?.isDefault).toBe(true);

    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector('#app')!;
    initDiary(container, repository);
    await waitForUi();
    expect(container.querySelector('.project-switcher__identity strong')?.textContent).toBe('Proyecto B');
    expect(container.querySelectorAll('.ut-section')).toHaveLength(1);
    container.querySelector('[data-action="previous-project"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.project-switcher__identity strong')?.textContent).toBe(DEFAULT_PROJECT_NAME);
    container.querySelector('[data-action="next-project"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.project-switcher__identity strong')?.textContent).toBe('Proyecto B');
    container.querySelector('[data-action="new-record"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const form = container.querySelector<HTMLFormElement>('.record-form')!;
    form.querySelector<HTMLSelectElement>('[name="utName"]')!.value = 'UT 5001';
    form.querySelector<HTMLSelectElement>('[name="actionType"]')!.value = 'Eléctrico';
    form.querySelector<HTMLInputElement>('[name="title"]')!.value = 'Registro de proyecto B';
    form.querySelector<HTMLTextAreaElement>('[name="whatHappened"]')!.value = 'Incidencia.';
    form.querySelector<HTMLTextAreaElement>('[name="howResolved"]')!.value = 'Resuelta.';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitForUi();
    expect(repository.records[0].projectId).toBe(projectB.id);

    container.querySelector('[data-action="previous-project"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.project-switcher__identity strong')?.textContent).toBe(DEFAULT_PROJECT_NAME);
    expect(container.querySelector('.record-row__title')).toBeNull();
    container.querySelector('[data-action="manage-projects"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const defaultProject = repository.projects.find((project) => project.id === DEFAULT_PROJECT_ID)!;
    container.querySelector(`[data-action="set-default-project"][data-project="${DEFAULT_PROJECT_ID}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    container.querySelector(`[data-action="edit-project"][data-project="${projectB.id}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    container.querySelector<HTMLInputElement>('[name="projectName"]')!.value = 'Proyecto B editado';
    container.querySelector<HTMLFormElement>('.project-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    container.querySelector('[data-action="confirm-save"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    expect(repository.projects.find((project) => project.id === projectB.id)?.name).toBe('Proyecto B editado');

    container.querySelector(`[data-action="delete-project"][data-project="${projectB.id}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.confirmation-copy')?.textContent).toContain('1 UT y 1 registro');
    container.querySelector('[data-action="confirm-delete"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitForUi();
    expect(repository.projects.map((project) => project.id)).toEqual([defaultProject.id]);
    expect(repository.records).toHaveLength(0);
    expect(repository.units.has(projectB.id)).toBe(false);
  });

  it('pliega unidades y permite ordenarlas por número, registros y cambios recientes', async () => {
    repository.records = [
      { id: 'a', projectId: DEFAULT_PROJECT_ID, date: '2026-10-03', utName: 'UT 5001', actionType: 'Mecánico', title: 'A', whatHappened: '', howResolved: '', createdAt: 1, updatedAt: 10 },
      { id: 'b', projectId: DEFAULT_PROJECT_ID, date: '2026-10-04', utName: 'UT 5001', actionType: 'Eléctrico', title: 'B', whatHappened: '', howResolved: '', createdAt: 2, updatedAt: 20 },
      { id: 'c', projectId: DEFAULT_PROJECT_ID, date: '2026-10-05', utName: 'UT 5001', actionType: 'Programación', title: 'C', whatHappened: '', howResolved: '', createdAt: 3, updatedAt: 30 },
      { id: 'd', projectId: DEFAULT_PROJECT_ID, date: '2026-10-04', utName: 'UT 5101', actionType: 'Mantenimiento', title: 'D', whatHappened: '', howResolved: '', createdAt: 4, updatedAt: 100 },
      { id: 'e', projectId: DEFAULT_PROJECT_ID, date: '2026-10-04', utName: 'UT 5201', actionType: 'Eléctrico', title: 'E', whatHappened: '', howResolved: '', createdAt: 5, updatedAt: 60 },
      { id: 'f', projectId: DEFAULT_PROJECT_ID, date: '2026-10-05', utName: 'UT 5201', actionType: 'Programación', title: 'F', whatHappened: '', howResolved: '', createdAt: 6, updatedAt: 80 },
    ];
    initDiary(container, repository);
    await waitForUi();
    const listedUnits = (): string[] => Array.from(container.querySelectorAll<HTMLElement>('.ut-toggle__name'))
      .map((element) => element.textContent ?? '');
    expect(container.querySelectorAll('.list-heading [data-action="sort"]')).toHaveLength(4);
    expect(container.querySelectorAll('.sort-menu__option')).toHaveLength(4);
    expect(listedUnits()).toEqual(['UT 5001', 'UT 5101', 'UT 5201', 'UT 5401', 'UT 5501', 'UT 5901']);
    expect(container.querySelector('.ut-section [data-action="sort"]')).toBeNull();
    expect(container.querySelector('.record-list[data-ut="UT 5001"]')?.hasAttribute('hidden')).toBe(true);
    container.querySelector('[data-action="toggle"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.record-list[data-ut="UT 5001"]')?.hasAttribute('hidden')).toBe(false);
    container.querySelector('[data-action="toggle"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container.querySelector('.record-list[data-ut="UT 5001"]')?.hasAttribute('hidden')).toBe(true);
    let sortMenu = container.querySelector<HTMLDetailsElement>('.sort-menu')!;
    sortMenu.querySelector('summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(sortMenu.open).toBe(true);
    expect(sortMenu.querySelector('.sort-menu__value')?.textContent).toBe('Numeración creciente');
    container.querySelector<HTMLButtonElement>('[data-sort-mode="number-desc"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    sortMenu = container.querySelector<HTMLDetailsElement>('.sort-menu')!;
    expect(sortMenu.open).toBe(false);
    expect(listedUnits()).toEqual(['UT 5901', 'UT 5501', 'UT 5401', 'UT 5201', 'UT 5101', 'UT 5001']);
    container.querySelector<HTMLButtonElement>('[data-sort-mode="count"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(listedUnits()).toEqual(['UT 5001', 'UT 5201', 'UT 5101', 'UT 5401', 'UT 5501', 'UT 5901']);
    container.querySelector<HTMLButtonElement>('[data-sort-mode="recent"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    sortMenu = container.querySelector<HTMLDetailsElement>('.sort-menu')!;
    expect(sortMenu.querySelector('.sort-menu__value')?.textContent).toBe('Cambios recientes');
    expect(listedUnits()).toEqual(['UT 5101', 'UT 5201', 'UT 5001', 'UT 5401', 'UT 5501', 'UT 5901']);
    container.querySelector<HTMLButtonElement>('[data-sort-mode="number-asc"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(listedUnits()).toEqual(['UT 5001', 'UT 5101', 'UT 5201', 'UT 5401', 'UT 5501', 'UT 5901']);
    expect(container.querySelector('.record-list[data-ut="UT 5001"] .record-row__title')?.textContent).toBe('C');
  });
});
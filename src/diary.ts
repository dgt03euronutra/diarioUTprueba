import { IndexedDbRecordsRepository } from './database';
import { ACTION_TYPES, localDateString } from './models';
import type { Project, RecordsRepository, UtRecord } from './models';

type SortMode = 'number-asc' | 'number-desc' | 'count' | 'recent';
type DialogState = 'record-form' | 'record-detail' | 'record-confirm-update' | 'record-confirm-delete'
  | 'project-manager' | 'project-form' | 'project-confirm-rename' | 'project-confirm-delete'
  | 'unit-manager' | 'unit-form' | 'unit-confirm-rename' | 'unit-confirm-delete' | null;

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const formatDate = (value: string): string => {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })
    .format(new Date(year, month - 1, day));
};

const unitId = (name: string): string => Array.from(name)
  .map((character) => character.codePointAt(0)!.toString(16))
  .join('-');

const unitKey = (projectId: string, name: string): string => `${projectId}:${name}`;

export function initDiary(container: HTMLElement, repository: RecordsRepository = new IndexedDbRecordsRepository()): void {
  let records: UtRecord[] = [];
  let projects: Project[] = [];
  let projectUnits = new Map<string, string[]>();
  let activeProjectId: string | null = null;
  let managedProjectId: string | null = null;
  let expanded = new Set<string>();
  let sortMode: SortMode = 'number-asc';
  let activeDialog: DialogState = null;
  let selectedRecordId: string | null = null;
  let editingRecordId: string | null = null;
  let pendingRecord: UtRecord | null = null;
  let editingUnitName: string | null = null;
  let pendingUnitName: string | null = null;
  let unitFormError: string | null = null;
  let editingProjectId: string | null = null;
  let pendingProjectName: string | null = null;
  let projectFormError: string | null = null;
  let operationError: string | null = null;

  const activeProject = (): Project | null => projects.find((project) => project.id === activeProjectId) ?? null;
  const visibleUnits = (): string[] => activeProjectId ? projectUnits.get(activeProjectId) ?? [] : [];
  const managedProject = (): Project | null => projects.find((project) => project.id === managedProjectId) ?? null;
  const projectUnitsFor = (projectId: string): string[] => projectUnits.get(projectId) ?? [];
  const recordsForProject = (projectId: string): UtRecord[] => records.filter((record) => record.projectId === projectId);

  const sortModes: Record<SortMode, string> = {
    'number-asc': 'Numeración creciente',
    'number-desc': 'Numeración decreciente',
    count: 'Cantidad de registros',
    recent: 'Cambios recientes',
  };

  const getSortedUnits = (): string[] => {
    const units = [...visibleUnits()];
    const compareNames = (first: string, second: string): number =>
      first.localeCompare(second, 'es', { numeric: true, sensitivity: 'base' });
    const projectRecords = recordsForProject(activeProjectId ?? '');
    const countFor = (name: string): number => projectRecords.filter((record) => record.utName === name).length;
    const latestChangeFor = (name: string): number => projectRecords
      .filter((record) => record.utName === name)
      .reduce((latest, record) => Math.max(latest, record.updatedAt ?? record.createdAt), 0);

    return units.sort((first, second) => {
      if (sortMode === 'number-desc') return compareNames(second, first);
      if (sortMode === 'count') return countFor(second) - countFor(first) || compareNames(first, second);
      if (sortMode === 'recent') return latestChangeFor(second) - latestChangeFor(first) || compareNames(first, second);
      return compareNames(first, second);
    });
  };

  const getSortedRecords = (utName: string): UtRecord[] => records
    .filter((record) => record.projectId === activeProjectId && record.utName === utName)
    .sort((first, second) => second.date.localeCompare(first.date) || second.createdAt - first.createdAt);

  const renderRecordRows = (utName: string): string => {
    const entries = getSortedRecords(utName);
    return entries.length ? entries.map((record) => `<button class="record-row" type="button" data-action="detail" data-id="${escapeHtml(record.id)}" aria-label="Ver ${escapeHtml(record.title)}">
      <time class="record-row__date" datetime="${escapeHtml(record.date)}">${escapeHtml(formatDate(record.date))}</time>
      <span class="action-tag action-tag--${ACTION_TYPES.indexOf(record.actionType)}">${escapeHtml(record.actionType)}</span>
      <span class="record-row__title">${escapeHtml(record.title)}</span>
      <span class="record-row__open" aria-hidden="true">↗</span>
    </button>`).join('') : '<p class="record-list__empty">Sin registros todavía</p>';
  };

  const render = (): void => {
    const units = getSortedUnits();
    const counts = new Map(units.map((name) => [name, recordsForProject(activeProjectId ?? '').filter((record) => record.utName === name).length]));
    const sections = units.map((name, index) => {
      const isExpanded = expanded.has(unitKey(activeProjectId ?? '', name));
      const recordsId = `records-${unitId(name)}`;
      return `<section class="ut-section" style="--section-index:${index}">
        <div class="ut-section__heading">
          <button class="ut-toggle" type="button" data-action="toggle" data-ut="${escapeHtml(name)}" aria-expanded="${isExpanded}" aria-controls="${recordsId}" aria-label="${isExpanded ? 'Contraer' : 'Desplegar'} ${escapeHtml(name)}, ${counts.get(name)} ${counts.get(name) === 1 ? 'registro' : 'registros'}">
            <span class="ut-toggle__name">${escapeHtml(name)}</span>
            <span class="ut-toggle__count">${counts.get(name)} ${counts.get(name) === 1 ? 'registro' : 'registros'}</span>
          </button>
        </div>
        <div class="record-list" id="${recordsId}" data-ut="${escapeHtml(name)}" ${isExpanded ? '' : 'hidden'}>${renderRecordRows(name)}</div>
      </section>`;
    }).join('');

    let dialog = '';
    const recordBeingEdited = editingRecordId
      ? pendingRecord ?? records.find((record) => record.id === editingRecordId) ?? null
      : null;
    const recordInDetail = records.find((record) => record.id === selectedRecordId && record.projectId === activeProjectId) ?? null;

    if (activeDialog === 'record-form') {
      dialog = `<dialog class="dialog" aria-labelledby="form-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <p class="eyebrow">${recordBeingEdited ? 'EDITAR ENTRADA' : 'NUEVA ENTRADA'}</p>
        <h2 id="form-heading">${recordBeingEdited ? 'Corregir intervención' : 'Registrar intervención'}</h2>
        ${operationError ? `<p class="field-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
        <form class="record-form">
          <label>Fecha<input name="date" type="date" value="${escapeHtml(recordBeingEdited?.date ?? localDateString())}" required></label>
          <div class="form-grid">
            <label>Nombre de UT<select name="utName" required><option value="" disabled ${recordBeingEdited ? '' : 'selected'}>Selecciona una UT</option>${units.map((name) => `<option value="${escapeHtml(name)}" ${recordBeingEdited?.utName === name ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}</select></label>
            <label>Tipo de acción<select name="actionType" required><option value="" disabled ${recordBeingEdited ? '' : 'selected'}>Selecciona un tipo</option>${ACTION_TYPES.map((type) => `<option value="${escapeHtml(type)}" ${recordBeingEdited?.actionType === type ? 'selected' : ''}>${escapeHtml(type)}</option>`).join('')}</select></label>
          </div>
          <label>Título<input name="title" type="text" maxlength="120" value="${escapeHtml(recordBeingEdited?.title ?? '')}" placeholder="Resumen de la intervención" required autocomplete="off"></label>
          <label>¿Qué ha ocurrido?<textarea name="whatHappened" rows="4" maxlength="5000" placeholder="Describe qué ha ocurrido..." required>${escapeHtml(recordBeingEdited?.whatHappened ?? recordBeingEdited?.content ?? '')}</textarea></label>
          <label>¿Cómo se ha solucionado?<textarea name="howResolved" rows="4" maxlength="5000" placeholder="Describe cómo se ha solucionado..." required>${escapeHtml(recordBeingEdited?.howResolved ?? '')}</textarea></label>
          <div class="dialog__actions"><button class="button button--quiet" type="button" data-action="close">Cancelar</button><button class="button button--primary" type="submit">${recordBeingEdited ? 'Guardar cambios' : 'Guardar registro'} <span aria-hidden="true">↗</span></button></div>
        </form>
      </dialog>`;
    } else if (activeDialog === 'record-detail' && recordInDetail) {
      const whatHappened = recordInDetail.whatHappened ?? recordInDetail.content ?? '';
      const howResolved = recordInDetail.howResolved ?? '';
      dialog = `<dialog class="dialog dialog--detail" aria-labelledby="detail-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <p class="eyebrow">${escapeHtml(recordInDetail.utName)} <span>·</span> ${escapeHtml(formatDate(recordInDetail.date))}</p>
        <span class="action-tag action-tag--${ACTION_TYPES.indexOf(recordInDetail.actionType)}">${escapeHtml(recordInDetail.actionType)}</span>
        <h2 id="detail-heading">${escapeHtml(recordInDetail.title)}</h2>
        <div class="detail-content">
          <section class="detail-content__section"><h3>¿Qué ha ocurrido?</h3><p>${escapeHtml(whatHappened) || 'Sin información registrada.'}</p></section>
          <section class="detail-content__section"><h3>¿Cómo se ha solucionado?</h3><p>${escapeHtml(howResolved) || 'Sin información registrada.'}</p></section>
        </div>
        <div class="dialog__actions dialog__actions--spread"><button class="button button--danger" type="button" data-action="delete-record">Eliminar</button><span class="dialog__actions-group"><button class="button button--quiet" type="button" data-action="edit-record">Editar</button><button class="button button--primary" type="button" data-action="close">Cerrar</button></span></div>
      </dialog>`;
    } else if (activeDialog === 'project-manager') {
      dialog = `<dialog class="dialog dialog--projects" aria-labelledby="projects-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <p class="eyebrow">CONFIGURACIÓN</p><h2 id="projects-heading">Gestionar proyectos</h2>
        <p class="project-manager-help">Ajusta el orden con las flechas. El proyecto predeterminado se abre al iniciar; cámbialo antes de eliminarlo.</p>
        ${operationError ? `<p class="field-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
        <div class="project-manager-list">${projects.map((project, index) => {
          const projectUnits = projectUnitsFor(project.id);
          const projectRecords = recordsForProject(project.id).length;
          return `<div class="project-manager-row">
            <div class="project-manager-row__identity"><strong>${escapeHtml(project.name)}${project.isDefault ? ' <span class="project-default-tag">Por defecto</span>' : ''}</strong><span>${projectUnits.length} UT · ${projectRecords} ${projectRecords === 1 ? 'registro' : 'registros'}</span></div>
            <div class="project-manager-row__actions">
              <button class="icon-button" type="button" data-action="move-project-up" data-project="${escapeHtml(project.id)}" aria-label="Subir ${escapeHtml(project.name)}" title="Subir" ${index === 0 ? 'disabled' : ''}>↑</button>
              <button class="icon-button" type="button" data-action="move-project-down" data-project="${escapeHtml(project.id)}" aria-label="Bajar ${escapeHtml(project.name)}" title="Bajar" ${index === projects.length - 1 ? 'disabled' : ''}>↓</button>
              <button class="icon-button" type="button" data-action="set-default-project" data-project="${escapeHtml(project.id)}" aria-label="Mostrar ${escapeHtml(project.name)} por defecto" title="Establecer por defecto" ${project.isDefault ? 'disabled' : ''}>★</button>
              <button class="icon-button" type="button" data-action="manage-project-units" data-project="${escapeHtml(project.id)}" aria-label="Gestionar UT de ${escapeHtml(project.name)}" title="Gestionar UT">UT</button>
              <button class="icon-button" type="button" data-action="edit-project" data-project="${escapeHtml(project.id)}" aria-label="Editar ${escapeHtml(project.name)}" title="Editar proyecto">✎</button>
              <button class="icon-button icon-button--danger" type="button" data-action="delete-project" data-project="${escapeHtml(project.id)}" aria-label="Eliminar ${escapeHtml(project.name)}" title="Eliminar proyecto" ${project.isDefault ? 'disabled' : ''}>×</button>
            </div>
          </div>`;
        }).join('')}</div>
        <div class="dialog__actions"><button class="button button--quiet" type="button" data-action="close">Cerrar</button><button class="button button--primary" type="button" data-action="new-project">Añadir proyecto <span aria-hidden="true">＋</span></button></div>
      </dialog>`;
    } else if (activeDialog === 'project-form') {
      const isEditingProject = editingProjectId !== null;
      const editedProject = projects.find((project) => project.id === editingProjectId);
      dialog = `<dialog class="dialog" aria-labelledby="project-form-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <p class="eyebrow">PROYECTOS</p><h2 id="project-form-heading">${isEditingProject ? 'Editar proyecto' : 'Añadir proyecto'}</h2>
        <form class="project-form"><label>Nombre del proyecto<input name="projectName" type="text" maxlength="60" value="${escapeHtml(pendingProjectName ?? editedProject?.name ?? '')}" placeholder="Ej. Instalación norte" required></label>
          ${projectFormError ? `<p class="field-error" role="alert">${escapeHtml(projectFormError)}</p>` : ''}
          ${operationError ? `<p class="field-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
          <div class="dialog__actions"><button class="button button--quiet" type="button" data-action="close">Cancelar</button><button class="button button--primary" type="submit">${isEditingProject ? 'Guardar cambios' : 'Crear proyecto'}</button></div>
        </form>
      </dialog>`;
    } else if (activeDialog === 'unit-manager') {
      const currentManagedProject = managedProject();
      const managedUnits = currentManagedProject ? projectUnitsFor(currentManagedProject.id) : [];
      const managedCounts = new Map(managedUnits.map((name) => [name, recordsForProject(currentManagedProject?.id ?? '').filter((record) => record.utName === name).length]));
      dialog = `<dialog class="dialog dialog--units" aria-labelledby="units-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <p class="eyebrow">PROYECTO · ${escapeHtml(currentManagedProject?.name ?? '')}</p><h2 id="units-heading">Gestionar UT</h2>
        ${operationError ? `<p class="field-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
        <div class="unit-manager-list">${managedUnits.map((name) => `<div class="unit-manager-row">
          <div class="unit-manager-row__identity"><strong>${escapeHtml(name)}</strong><span>${managedCounts.get(name)} ${managedCounts.get(name) === 1 ? 'registro' : 'registros'}</span></div>
          <div class="unit-manager-row__actions"><button class="icon-button" type="button" data-action="edit-unit" data-ut="${escapeHtml(name)}" aria-label="Editar ${escapeHtml(name)}" title="Editar UT">✎</button><button class="icon-button icon-button--danger" type="button" data-action="delete-unit" data-ut="${escapeHtml(name)}" aria-label="Eliminar ${escapeHtml(name)}" title="Eliminar UT">×</button></div>
        </div>`).join('')}</div>
        <div class="dialog__actions"><button class="button button--quiet" type="button" data-action="back-project-manager">Proyectos</button><button class="button button--primary" type="button" data-action="new-unit">Añadir UT <span aria-hidden="true">＋</span></button></div>
      </dialog>`;
    } else if (activeDialog === 'unit-form') {
      const isEditingUnit = editingUnitName !== null;
      dialog = `<dialog class="dialog" aria-labelledby="unit-form-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <p class="eyebrow">UNIDADES DE TRABAJO</p><h2 id="unit-form-heading">${isEditingUnit ? 'Editar UT' : 'Añadir UT'}</h2>
        <form class="unit-form"><label>Nombre de UT<input name="unitName" type="text" maxlength="40" value="${escapeHtml(pendingUnitName ?? editingUnitName ?? '')}" placeholder="Ej. UT 6001" required></label>
          ${unitFormError ? `<p class="field-error" role="alert">${escapeHtml(unitFormError)}</p>` : ''}
          ${operationError ? `<p class="field-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
          <div class="dialog__actions"><button class="button button--quiet" type="button" data-action="close">Cancelar</button><button class="button button--primary" type="submit">${isEditingUnit ? 'Guardar cambios' : 'Crear UT'}</button></div>
        </form>
      </dialog>`;
    } else if (activeDialog?.includes('-confirm-')) {
      const isDelete = activeDialog === 'record-confirm-delete' || activeDialog === 'unit-confirm-delete' || activeDialog === 'project-confirm-delete';
      const heading = activeDialog === 'record-confirm-update' ? '¿Guardar estos cambios?'
        : activeDialog === 'record-confirm-delete' ? '¿Eliminar este registro?'
          : activeDialog === 'unit-confirm-rename' || activeDialog === 'project-confirm-rename' ? '¿Guardar el nuevo nombre?'
            : activeDialog === 'project-confirm-delete' ? '¿Eliminar este proyecto?' : '¿Eliminar esta UT?';
      const action = isDelete ? 'confirm-delete' : 'confirm-save';
      const subject = activeDialog === 'record-confirm-update' || activeDialog === 'record-confirm-delete'
        ? pendingRecord?.title ?? recordInDetail?.title ?? ''
        : activeDialog === 'project-confirm-delete' || activeDialog === 'project-confirm-rename'
          ? pendingProjectName ?? ''
          : pendingUnitName ?? '';
      const unitRecordCount = recordsForProject(managedProjectId ?? '')
        .filter((record) => record.utName === pendingUnitName).length;
      const projectUnitCount = projectUnitsFor(editingProjectId ?? '').length;
      const projectRecordCount = recordsForProject(editingProjectId ?? '').length;
      const description = activeDialog === 'unit-confirm-delete'
        ? unitRecordCount === 1 ? 'También se eliminará el registro asociado.' : `También se eliminarán ${unitRecordCount} registros asociados.`
        : activeDialog === 'project-confirm-delete'
          ? `Se eliminarán ${projectUnitCount} UT y ${projectRecordCount} ${projectRecordCount === 1 ? 'registro' : 'registros'} asociados. Esta acción no se puede deshacer.`
          : isDelete ? 'Esta acción no se puede deshacer.' : 'Se actualizará la información guardada.';
      const confirmationLabel = isDelete
        ? activeDialog === 'unit-confirm-delete' ? 'Eliminar UT y registros'
          : activeDialog === 'project-confirm-delete' ? 'Eliminar proyecto y datos' : 'Eliminar registro'
        : activeDialog === 'unit-confirm-rename' || activeDialog === 'project-confirm-rename' ? 'Guardar nombre' : 'Guardar cambios';
      dialog = `<dialog class="dialog dialog--confirmation ${isDelete ? 'dialog--confirmation-danger' : ''}" aria-labelledby="confirmation-heading">
        <button class="dialog__close" type="button" data-action="close" aria-label="Cerrar">×</button>
        <div class="confirmation-mark" aria-hidden="true">${isDelete ? '!' : '✓'}</div>
        <p class="eyebrow">CONFIRMA LA ACCIÓN</p><h2 id="confirmation-heading">${heading}</h2>
        ${operationError ? `<p class="field-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
        <p class="confirmation-copy">${description}</p><p class="confirmation-record">${escapeHtml(subject)}</p>
        <div class="dialog__actions"><button class="button button--quiet" type="button" data-action="cancel-confirmation">Volver</button><button class="button ${isDelete ? 'button--danger' : 'button--primary'}" type="button" data-action="${action}">${confirmationLabel}</button></div>
      </dialog>`;
    }

    container.innerHTML = `<div class="diary-shell">
      <header class="topbar">
        <a class="brand" href="#" aria-label="Diario UT, inicio"><span class="brand__mark" aria-hidden="true">D</span><span>diario<span class="brand__accent">UT</span></span></a>
        <span class="topbar__context">REGISTRO DE INTERVENCIONES</span>
        <button class="button button--primary create-button" type="button" data-action="new-record"><span aria-hidden="true">＋</span> Nuevo registro</button>
      </header>
      <nav class="project-switcher" aria-label="Cambiar de proyecto">
        <button class="project-switcher__arrow" type="button" data-action="previous-project" aria-label="Proyecto anterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5-7 7 7 7" /></svg></button>
        <div class="project-switcher__identity"><span class="eyebrow">PROYECTO ACTUAL</span><strong>${escapeHtml(activeProject()?.name ?? 'Sin proyectos')}</strong></div>
        <button class="project-switcher__arrow" type="button" data-action="next-project" aria-label="Proyecto siguiente"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5 7 7-7 7" /></svg></button>
      </nav>
      ${operationError && !activeDialog ? `<p class="app-error" role="alert">${escapeHtml(operationError)}</p>` : ''}
      <main>
        <div class="list-heading"><span>UNIDADES DE TRABAJO</span><div class="list-heading__actions">
          <details class="sort-menu"><summary class="sort-menu__trigger"><span>Ordenar</span><strong class="sort-menu__value">${sortModes[sortMode]}</strong><span class="sort-menu__caret" aria-hidden="true">⌄</span></summary>
            <div class="sort-menu__options" aria-label="Ordenar unidades de trabajo">
              <button class="sort-menu__option" type="button" data-action="sort" data-sort-mode="number-asc" aria-pressed="${sortMode === 'number-asc'}">${sortModes['number-asc']}</button>
              <button class="sort-menu__option" type="button" data-action="sort" data-sort-mode="number-desc" aria-pressed="${sortMode === 'number-desc'}">${sortModes['number-desc']}</button>
              <button class="sort-menu__option" type="button" data-action="sort" data-sort-mode="count" aria-pressed="${sortMode === 'count'}">${sortModes.count}</button>
              <button class="sort-menu__option" type="button" data-action="sort" data-sort-mode="recent" aria-pressed="${sortMode === 'recent'}">${sortModes.recent}</button>
            </div>
          </details>
        </div></div>
          <div class="ut-list">${sections || '<p class="record-list__empty">Este proyecto todavía no tiene UT.</p>'}</div>
      </main>
      <footer class="app-footer"><span>DIARIO UT <span>·</span> DATOS LOCALES</span><div class="app-footer__tools"><span class="app-footer__status"><i aria-hidden="true"></i> Guardado localmente</span><details class="footer-menu">
        <summary class="button button--quiet footer-menu__trigger">Opciones <span aria-hidden="true">⌄</span></summary>
        <div class="footer-menu__options" aria-label="Herramientas">
          <button class="footer-menu__option" type="button" data-action="manage-projects">Gestionar proyectos y UT</button>
          <button class="footer-menu__option" type="button" data-action="export">Exportar datos en JSON</button>
        </div>
      </details></div></footer>
      ${dialog}
    </div>`;
    if (activeDialog) container.querySelector<HTMLDialogElement>('.dialog')?.showModal();
  };

  const refresh = async (): Promise<void> => {
    const [listedRecords, listedProjects] = await Promise.all([repository.listRecords(), repository.listProjects()]);
    records = listedRecords;
    projects = listedProjects;
    projectUnits = new Map(await Promise.all(projects.map(async (project) => [project.id, await repository.listUTs(project.id)] as const)));
    if (!projects.some((project) => project.id === activeProjectId)) {
      activeProjectId = projects.find((project) => project.isDefault)?.id ?? projects[0]?.id ?? null;
    }
    if (!projects.some((project) => project.id === managedProjectId)) managedProjectId = activeProjectId;
    render();
  };

  const exportJson = async (): Promise<void> => {
    const projectsWithUnits = await Promise.all(projects.map(async (project) => ({
      ...project,
      units: await repository.listUTs(project.id),
    })));
    const payload = JSON.stringify({ format: 'diario-ut', version: 2, exportedAt: new Date().toISOString(), projects: projectsWithUnits, records }, null, 2);
    const blobUrl = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `diario-ut-${localDateString()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);
  };

  const closeDialog = (): void => {
    if (activeDialog === 'record-confirm-update') activeDialog = 'record-form';
    else if (activeDialog === 'record-confirm-delete') activeDialog = 'record-detail';
    else if (activeDialog === 'unit-confirm-rename') activeDialog = 'unit-form';
    else if (activeDialog === 'unit-confirm-delete') activeDialog = 'unit-manager';
    else if (activeDialog === 'project-confirm-rename') activeDialog = 'project-form';
    else if (activeDialog === 'project-confirm-delete') activeDialog = 'project-manager';
    else if (activeDialog === 'record-form') { activeDialog = editingRecordId ? 'record-detail' : null; editingRecordId = null; pendingRecord = null; }
    else if (activeDialog === 'unit-form') { activeDialog = 'unit-manager'; editingUnitName = null; pendingUnitName = null; unitFormError = null; }
    else if (activeDialog === 'project-form') { activeDialog = 'project-manager'; editingProjectId = null; pendingProjectName = null; projectFormError = null; }
    else if (activeDialog === 'unit-manager') activeDialog = 'project-manager';
    else { activeDialog = null; selectedRecordId = null; editingRecordId = null; pendingRecord = null; editingUnitName = null; pendingUnitName = null; unitFormError = null; editingProjectId = null; pendingProjectName = null; projectFormError = null; }
    operationError = null;
    render();
  };

  const confirmAction = async (): Promise<void> => {
    if (activeDialog === 'record-confirm-update' && pendingRecord) {
      await repository.saveRecord(pendingRecord);
      selectedRecordId = pendingRecord.id;
      editingRecordId = null;
      pendingRecord = null;
      activeDialog = 'record-detail';
    } else if (activeDialog === 'record-confirm-delete' && selectedRecordId) {
      await repository.deleteRecord(selectedRecordId);
      selectedRecordId = null;
      activeDialog = null;
    } else if (activeDialog === 'unit-confirm-rename' && editingUnitName && pendingUnitName) {
      const oldName = editingUnitName;
      if (!managedProjectId) return;
      await repository.renameUT(managedProjectId, oldName, pendingUnitName);
      if (expanded.delete(unitKey(managedProjectId, oldName))) expanded.add(unitKey(managedProjectId, pendingUnitName));
      editingUnitName = null;
      pendingUnitName = null;
      unitFormError = null;
      activeDialog = 'unit-manager';
    } else if (activeDialog === 'unit-confirm-delete' && pendingUnitName) {
      if (!managedProjectId) return;
      expanded.delete(unitKey(managedProjectId, pendingUnitName));
      await repository.deleteUT(managedProjectId, pendingUnitName);
      pendingUnitName = null;
      activeDialog = 'unit-manager';
    } else if (activeDialog === 'project-confirm-rename' && editingProjectId && pendingProjectName) {
      await repository.renameProject(editingProjectId, pendingProjectName);
      editingProjectId = null;
      pendingProjectName = null;
      projectFormError = null;
      activeDialog = 'project-manager';
    } else if (activeDialog === 'project-confirm-delete' && editingProjectId) {
      await repository.deleteProject(editingProjectId);
      if (activeProjectId === editingProjectId) activeProjectId = null;
      editingProjectId = null;
      pendingProjectName = null;
      activeDialog = 'project-manager';
    }
    await refresh();
  };

  const reportOperationError = (error: unknown): void => {
    operationError = error instanceof Error ? error.message : 'No se pudo completar la operación.';
    render();
  };

  const runOperation = async (operation: () => Promise<void>): Promise<void> => {
    operationError = null;
    try {
      await operation();
    } catch (error) {
      reportOperationError(error);
    }
  };

  container.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'previous-project' || action === 'next-project') {
      if (projects.length) {
        const currentIndex = projects.findIndex((project) => project.id === activeProjectId);
        const offset = action === 'next-project' ? 1 : -1;
        const nextIndex = (currentIndex + offset + projects.length) % projects.length;
        activeProjectId = projects[nextIndex].id;
        selectedRecordId = null;
        activeDialog = null;
        operationError = null;
        render();
      }
      return;
    }
    if (action === 'sort') {
      const selectedSortMode = target.dataset.sortMode;
      if (selectedSortMode !== 'number-asc' && selectedSortMode !== 'number-desc'
        && selectedSortMode !== 'count' && selectedSortMode !== 'recent') return;
      sortMode = selectedSortMode;
      const sortMenu = container.querySelector<HTMLDetailsElement>('.sort-menu');
      if (sortMenu) sortMenu.open = false;
      render();
      return;
    }
    if (action === 'export') { void exportJson().catch(reportOperationError); return; }
    if (action === 'new-record') { selectedRecordId = null; editingRecordId = null; pendingRecord = null; activeDialog = 'record-form'; }
    else if (action === 'manage-projects') { operationError = null; activeDialog = 'project-manager'; }
    else if (action === 'new-project') { editingProjectId = null; pendingProjectName = null; projectFormError = null; operationError = null; activeDialog = 'project-form'; }
    else if (action === 'edit-project' && target.dataset.project) { editingProjectId = target.dataset.project; pendingProjectName = null; projectFormError = null; operationError = null; activeDialog = 'project-form'; }
    else if (action === 'delete-project' && target.dataset.project) {
      editingProjectId = target.dataset.project;
      pendingProjectName = projects.find((project) => project.id === editingProjectId)?.name ?? null;
      operationError = null;
      activeDialog = 'project-confirm-delete';
    } else if (action === 'manage-project-units' && target.dataset.project) {
      managedProjectId = target.dataset.project;
      operationError = null;
      activeDialog = 'unit-manager';
    } else if ((action === 'move-project-up' || action === 'move-project-down') && target.dataset.project) {
      const currentIndex = projects.findIndex((project) => project.id === target.dataset.project);
      const nextIndex = currentIndex + (action === 'move-project-up' ? -1 : 1);
      if (currentIndex >= 0 && nextIndex >= 0 && nextIndex < projects.length) {
        const reordered = [...projects];
        [reordered[currentIndex], reordered[nextIndex]] = [reordered[nextIndex], reordered[currentIndex]];
        void runOperation(async () => {
          await repository.reorderProjects(reordered.map((project) => project.id));
          await refresh();
        });
        return;
      }
    } else if (action === 'set-default-project' && target.dataset.project) {
      void runOperation(async () => {
        await repository.setDefaultProject(target.dataset.project!);
        await refresh();
      });
      return;
    } else if (action === 'back-project-manager') { activeDialog = 'project-manager'; operationError = null; }
    else if (action === 'new-unit') { editingUnitName = null; pendingUnitName = null; unitFormError = null; operationError = null; activeDialog = 'unit-form'; }
    else if (action === 'edit-unit' && target.dataset.ut) { editingUnitName = target.dataset.ut; pendingUnitName = null; unitFormError = null; operationError = null; activeDialog = 'unit-form'; }
    else if (action === 'delete-unit' && target.dataset.ut) { pendingUnitName = target.dataset.ut; operationError = null; activeDialog = 'unit-confirm-delete'; }
    else if (action === 'edit-record' && selectedRecordId) { editingRecordId = selectedRecordId; pendingRecord = null; activeDialog = 'record-form'; }
    else if (action === 'delete-record' && selectedRecordId) activeDialog = 'record-confirm-delete';
    else if (action === 'confirm' || action === 'confirm-save' || action === 'confirm-delete') { void runOperation(confirmAction); return; }
    else if (action === 'cancel-confirmation') closeDialog();
    else if (action === 'close') closeDialog();
    else if (action === 'toggle' && target.dataset.ut) {
      const key = unitKey(activeProjectId ?? '', target.dataset.ut);
      if (expanded.has(key)) expanded.delete(key);
      else expanded.add(key);
    } else if (action === 'detail') {
      selectedRecordId = target.dataset.id ?? null;
      activeDialog = selectedRecordId ? 'record-detail' : null;
    }
    render();
  });

  container.addEventListener('cancel', (event) => {
    if (!(event.target instanceof HTMLDialogElement)) return;
    event.preventDefault();
    closeDialog();
  });

  container.addEventListener('submit', (event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    event.preventDefault();
    const formData = new FormData(event.target);
    if (event.target.matches('.record-form')) {
      const originalRecord = editingRecordId ? records.find((record) => record.id === editingRecordId) : null;
      const record: UtRecord = {
        id: originalRecord?.id ?? crypto.randomUUID(),
        projectId: activeProjectId ?? '',
        date: String(formData.get('date')),
        utName: String(formData.get('utName')),
        actionType: String(formData.get('actionType')) as UtRecord['actionType'],
        title: String(formData.get('title')).trim(),
        whatHappened: String(formData.get('whatHappened')).trim(),
        howResolved: String(formData.get('howResolved')).trim(),
        createdAt: originalRecord?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
      if (editingRecordId) { pendingRecord = record; activeDialog = 'record-confirm-update'; render(); }
      else void runOperation(async () => { await repository.saveRecord(record); activeDialog = null; await refresh(); });
    } else if (event.target.matches('.unit-form')) {
      const name = String(formData.get('unitName')).trim();
      const units = projectUnitsFor(managedProjectId ?? '');
      if (!name || units.some((unit) => unit.toLocaleLowerCase() === name.toLocaleLowerCase() && unit !== editingUnitName)) {
        unitFormError = 'Ya existe una UT con ese nombre.';
        if (!name) unitFormError = 'Introduce un nombre para la UT.';
        render();
        return;
      }
      unitFormError = null;
      if (editingUnitName) {
        if (name === editingUnitName) { activeDialog = 'unit-manager'; editingUnitName = null; render(); }
        else { pendingUnitName = name; activeDialog = 'unit-confirm-rename'; render(); }
      } else {
        if (!managedProjectId) return;
        void runOperation(async () => { await repository.createUT(managedProjectId!, name); activeDialog = 'unit-manager'; await refresh(); });
      }
    } else if (event.target.matches('.project-form')) {
      const name = String(formData.get('projectName')).trim();
      if (!name) {
        projectFormError = 'Introduce un nombre para el proyecto.';
        render();
        return;
      }
      if (projects.some((project) => project.name.toLocaleLowerCase() === name.toLocaleLowerCase() && project.id !== editingProjectId)) {
        projectFormError = 'Ya existe un proyecto con ese nombre.';
        render();
        return;
      }
      projectFormError = null;
      if (editingProjectId) {
        if (projects.find((project) => project.id === editingProjectId)?.name === name) {
          editingProjectId = null;
          activeDialog = 'project-manager';
          render();
        } else {
          pendingProjectName = name;
          activeDialog = 'project-confirm-rename';
          render();
        }
      } else {
        void runOperation(async () => {
          await repository.createProject(name);
          activeDialog = 'project-manager';
          await refresh();
        });
      }
    }
  });

  void refresh().catch((error: unknown) => {
    operationError = error instanceof Error
      ? `No se pudieron cargar los datos locales: ${error.message}`
      : 'No se pudieron cargar los datos locales. Recarga la página para volver a intentarlo.';
    render();
  });
}
# Diario UT

Local development:

```sh
npm ci
npm run dev
```

GitHub Actions runs TypeScript checks, tests, and a production build on every push to `main`. To deploy with GitHub Pages, the repository must have Pages enabled with **GitHub Actions** as its source and the repository variable `ENABLE_GITHUB_PAGES` set to `true`.

GitHub Pages is not available for this private repository on its current plan. The deploy job therefore remains skipped while CI continues to build and test the app. Enable Pages and set the variable after the account plan supports private Pages.

## Projects and UTs

Use **Opciones → Gestionar proyectos y UT** in the footer to create, rename, reorder, and delete projects, choose the default project, and manage each project's UTs. The circular arrows below the header switch between projects in order and wrap around at either end. UTs and intervention records belong to one project and are kept separate from other projects. Deleting a project requires confirmation and removes its UTs and records; the default project must be changed before it can be deleted.

Existing local UTs and records are migrated to **Proyecto principal** when the app is first opened after this update.

Use the **Ordenar** menu to arrange UTs by ascending or descending number, number of records, or most recently changed records. Edits to intervention records update the timestamp used by the recent-changes order; older records use their creation timestamp.
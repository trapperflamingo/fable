// Connects the calls in core/calls.js to what they run. main.js imports this before anything
// starts. To add one: declare it there, connect it here.
import * as calls from './core/calls.js';
import { activate, createProject, openProjectsModal } from './features/projects.js';
import { leaveHome, redrawHome, refreshHome } from './ui/home.js';
import { refreshAll } from './ui/actions.js';
import { renderInspector } from './ui/inspector.js';
import { drawPicks } from './ui/multi-select.js';
import { openNotesPage } from './ui/notes-page.js';
import { renderWorkspace } from './ui/workspace.js';

calls.renderWorkspace.is(renderWorkspace);
calls.renderInspector.is(renderInspector);
calls.refreshAll.is(refreshAll);
calls.drawPicks.is(drawPicks);
calls.activate.is(activate);
calls.createProject.is(createProject);
calls.openProjectsModal.is(openProjectsModal);
calls.leaveHome.is(leaveHome);
calls.refreshHome.is(refreshHome);
calls.redrawHome.is(redrawHome);
calls.openNotesPage.is(openNotesPage);

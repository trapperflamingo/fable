// How a module reaches one that is built on top of it, without importing it. That keeps
// imports running one way, so no two modules depend on each other in a loop.
//
// - late(name): a call to something further up. js/connect.js says, once, what each one runs.
// - signal(): news that something happened. Whoever cares listens with .on(fn).
const late = (name) => {
  let run = () => { throw new Error(`${name} was called before js/connect.js connected it`); };
  const call = (...args) => run(...args);
  call.is = (fn) => { run = fn; };
  return call;
};
const signal = () => {
  const listeners = new Set(), tell = (...args) => listeners.forEach(fn => fn(...args));
  tell.on = (fn) => { listeners.add(fn); };
  return tell;
};

// Drawing
export const renderWorkspace = late('renderWorkspace'); // ui/workspace.js
export const renderInspector = late('renderInspector'); // ui/inspector.js
export const refreshAll = late('refreshAll'); // ui/actions.js
export const drawPicks = late('drawPicks'); // ui/multi-select.js
// Projects
export const activate = late('activate'); // features/projects.js
export const createProject = late('createProject');
export const openProjectsModal = late('openProjectsModal');
// Home and the Loose Notes page
export const leaveHome = late('leaveHome'); // ui/home.js
export const refreshHome = late('refreshHome');
export const redrawHome = late('redrawHome');
export const openNotesPage = late('openNotesPage'); // ui/notes-page.js

export const projectSaved = signal(); // the open project has reached storage
export const dataChanged = signal(); // something a full backup holds has changed

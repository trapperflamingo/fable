// New projects and data migrations.
import { newDoc } from './documents.js';
import { DEFAULT_CRAFT, craftOf, isCraft, untitled } from './craft.js';
import { DEFAULT_FORMAT, FORMATS } from './screenplay.js';
import { repairProject } from './shape.js';
import { addDays, todayKey, uid } from './utils.js';

/* ==========================================================================
   2. NEW PROJECTS
   ========================================================================== */
// How a new script's Book starts, by format: a feature in acts, a pilot with its teaser, a
// sitcom with its cold open, a web series in episodes, an AV script in sections.
const SCRIPT_START = { feature: 'Act 1', tv60: 'Teaser', tv30: 'Cold Open', short: 'Part 1', vertical: 'Episode 1', av: 'Section 1' };

export function createBlankProject(projectType = DEFAULT_CRAFT, { scriptFormat } = {}) {
  const now = new Date().toISOString();
  const deadline = addDays(todayKey(), 60);
  // The craft decides what the project counts, what its documents are called and which
  // lenses apply — a poetry collection starts with a line goal, not a 50,000-word one.
  const c = craftOf(projectType);
  return {
    version: 2,
    meta: {
      id: uid('proj'), title: untitled(c.id), author: 'Author Name', subtitle: '',
      dedication: '', copyright: `Copyright © ${new Date().getFullYear()}`, authorBio: '',
      projectType: c.id,
      ...(c.script ? { scriptFormat: FORMATS[scriptFormat] ? scriptFormat : DEFAULT_FORMAT } : {}),
      wordGoal: c.goal, dailyGoal: c.daily, deadlineDate: deadline,
      plotlines: [{ id: 'pl-main', name: 'Main Plot', color: '#00f0ff' }],
      edges: [],
      smartCollections: [
        { id: 'sc-revise', name: 'Needs Revision', status: 'Needs Revision', pov: '', hasTkOnly: false },
        { id: 'sc-tk', name: 'Contains [TK]', status: '', pov: '', hasTkOnly: true },
        { id: 'sc-flashback', name: 'Flashbacks', status: '', pov: '', hasTkOnly: false, tags: ['flashback'] }
      ],
      settings: {
        theme: 'vice-night', font: 'serif', fontSize: 'md',
        showBook: true,
        typewriter: false, focusMode: 'off', dialogueMode: 'off',
        markdownPreview: false, splitScreen: false, secondaryDocId: null,
        lenses: { adverbs: false, passive: false, filterWords: false, echoWords: false, wikiLinks: true }
      },
      activeDocId: 'scene-start',
      activeCollectionId: null,
      activeView: 'editor',
      updatedAt: now
    },
    documents: [
      newDoc({ id: 'folder-ch1', title: c.script ? SCRIPT_START[FORMATS[scriptFormat] ? scriptFormat : DEFAULT_FORMAT] : `${c.folderNoun} 1`, type: 'folder', status: 'Outline', updatedAt: now }),
      newDoc({ id: 'scene-start', title: `${c.docNoun} 1`, parentId: 'folder-ch1', updatedAt: now })
    ],
    snapshots: [],
    writingLog: {}
  };
}

// Whether a project is just as createBlankProject made it. Opening it changes a few things,
// such as the view it was left on, and those don't count.
const PASSING = new Set(['updatedAt', 'activeDocId', 'activeView', 'deadlineDate', 'sessions']);
export function isUntouched(proj) {
  const plain = (v, key) => {
    if (PASSING.has(key) || v == null || v === '' || (Array.isArray(v) && !v.length)) return undefined;
    if (Array.isArray(v)) return v.map(x => plain(x));
    if (typeof v !== 'object') return v;
    const out = Object.keys(v).sort().map(k => [k, plain(v[k], k)]).filter(([, x]) => x !== undefined);
    return out.length ? out : undefined;
  };
  const same = (p) => JSON.stringify(plain({ ...p, meta: { ...p.meta, id: '' } }));
  return same(proj) === same(createBlankProject());
}

export function migrateProjectData(proj) {
  if (!proj?.meta) return proj;
  // Projects written before craft existed were built as novels, so that is what they are.
  if (!isCraft(proj.meta.projectType)) proj.meta.projectType = DEFAULT_CRAFT;
  repairProject(proj);
  const s = proj.meta.settings;
  // Whether the left pane is open. It was called the Book until 0.50, and the Binder before that.
  ['showTome', 'showBinder'].forEach(old => {
    if (typeof s.showBook !== 'boolean' && typeof s[old] === 'boolean') s.showBook = s[old];
    delete s[old];
  });
  if (typeof s.showBook !== 'boolean') s.showBook = true;
  return proj;
}

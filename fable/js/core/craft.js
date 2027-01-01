// What kind of writing a project holds, and what that changes.
//
// Fable was built entirely around novels: documents are Scenes with a POV and a story date,
// goals are counted in words, the prose lenses flag adverbs and passive voice, and export
// applies Standard Manuscript Format — Courier, double-spaced, half-inch first-line indent.
//
// For a poet almost all of that is wrong, and some of it is actively harmful: the indent and
// double spacing destroy lineation on export, the lenses mark deliberate craft as error, and
// a finished fourteen-line sonnet reads as failure against a 50,000-word goal. A songwriter
// gets even less.
//
// A project therefore declares its craft, and this table is the single place that says what
// each one counts, calls things, shows and exports. It is plain data with no imports, so any
// module can read it without a dependency cycle.

export const CRAFTS = {
  novel: {
    id: 'novel',
    label: 'Novel', short: 'novel',
    blurb: 'Scenes and chapters, counted in words, with the full prose lenses. Also good for short stories and essays.',
    // What a goal and the daily streak are measured in.
    unit: 'words', unitOne: 'word', unitShort: 'w',
    countBy: 'words',
    goal: 60000, daily: 1000,
    // The left pane's name: in its heading, and in a sentence ("in the Book", "in Poems").
    pane: 'Book', thePane: 'the Book',
    // The writing itself: its heading in the pane, and what the whole thing is called. "Lyrics"
    // is plural, so write sentences that suit both: "the lyrics", never "a" or "this".
    section: 'Manuscript', work: 'Manuscript',
    // Vocabulary used across that pane, the Corkboard and dialogs.
    docNoun: 'Scene', docPlural: 'Scenes', folderNoun: 'Chapter', folderPlural: 'Chapters',
    newDocTitle: 'Untitled Scene', newFolderTitle: 'New Chapter',
    // Which prose lenses make sense here. Ones left out can't be switched on, and are
    // ignored even if an older project had them enabled.
    lenses: ['adverbs', 'passive', 'filterWords', 'echoWords', 'watchWords', 'wikiLinks'],
    // Which Inspector fields apply to a document, in the order shown. Definitions are in
    // FIELDS below; status, tags and target are common to every craft and always shown.
    fields: ['pov', 'storyDate', 'beatLabel'],
    // Prose reflows; verse must not.
    reflow: true,
    manuscriptFormat: true,
    structureLabel: 'Story Beats',
    beatLabel: 'Story Beat', beatHint: 'Inciting Incident'
  },

  poetry: {
    id: 'poetry',
    label: 'Poetry Collection', short: 'poetry collection',
    blurb: 'Poems and sections, counted in lines, with lineation preserved on export.',
    unit: 'lines', unitOne: 'line', unitShort: 'ln',
    countBy: 'lines',
    goal: 400, daily: 12,
    pane: 'Poems', thePane: 'Poems',
    section: 'Collection', work: 'Collection',
    docNoun: 'Poem', docPlural: 'Poems', folderNoun: 'Section', folderPlural: 'Sections',
    newDocTitle: 'Untitled Poem', newFolderTitle: 'New Section',
    // Adverbs, passive voice and sentence length are tools of prose. Verse breaks all three
    // on purpose, so flagging them would mark a poet's best decisions as mistakes.
    lenses: ['echoWords', 'watchWords', 'wikiLinks'],
    fields: ['form', 'meter', 'rhymeScheme', 'beatLabel'],
    beatLabel: 'Form Part', beatHint: 'Octave, Volta, Refrain…',
    reflow: false,
    manuscriptFormat: false,
    structureLabel: 'Forms'
  },

  songwriting: {
    id: 'songwriting',
    label: 'Songs and Lyrics', short: 'songwriting project',
    blurb: 'Songs and sets, counted in lines, with key, tempo and syllable counts.',
    unit: 'lines', unitOne: 'line', unitShort: 'ln',
    countBy: 'lines',
    goal: 200, daily: 8,
    pane: 'Songs', thePane: 'Songs',
    section: 'Lyrics', work: 'Lyrics',
    docNoun: 'Song', docPlural: 'Songs', folderNoun: 'Set', folderPlural: 'Sets',
    newDocTitle: 'Untitled Song', newFolderTitle: 'New Set',
    lenses: ['echoWords', 'watchWords', 'wikiLinks'],
    fields: ['songKey', 'tempo', 'timeSig', 'beatLabel'],
    beatLabel: 'Song Section', beatHint: 'Verse 1, Chorus, Bridge…',
    reflow: false,
    manuscriptFormat: false,
    structureLabel: 'Song Structures'
  },

  // Scripts are laid out on the page while you type and measured in screen time (a page is
  // a minute). Goals and the streak still count words, so they work as for any project;
  // pages and minutes show alongside. The format (feature, TV, short, web, AV) is
  // meta.scriptFormat; see js/core/screenplay.js.
  screenplay: {
    id: 'screenplay',
    label: 'Screenplay', short: 'screenplay',
    blurb: 'Films, TV, shorts, web series and two-column AV scripts, laid out on the page as you type, with screen time.',
    unit: 'words', unitOne: 'word', unitShort: 'w',
    countBy: 'words',
    goal: 20000, daily: 750,
    pane: 'Script', thePane: 'the Script',
    section: 'Scenes', work: 'Script',
    docNoun: 'Scene', docPlural: 'Scenes', folderNoun: 'Act', folderPlural: 'Acts',
    newDocTitle: 'Untitled Scene', newFolderTitle: 'New Act',
    lenses: ['wikiLinks'],
    fields: ['storyDay', 'beatLabel'],
    beatLabel: 'Beat', beatHint: 'Teaser, Act Out, Midpoint…',
    reflow: true,
    manuscriptFormat: false,
    script: true,
    structureLabel: 'Script Structures'
  }
};

// Every per-document field a craft can show. `beatLabel` is one stored field whose meaning
// shifts with the craft (a story beat, a part of a poetic form, a song section), which is
// why its label comes from the craft rather than from here. All are plain strings so an
// import can't smuggle anything else in; tempo is a number field in the form only.
export const FIELDS = {
  pov: { label: 'POV', hint: 'Whose eyes we see through' },
  storyDate: { label: 'Story Date', hint: '2026-03-14 23:15', mono: true, nowrap: true },
  storyDay: { label: 'Story Day', hint: 'Day 2', nowrap: true },
  beatLabel: { label: null, hint: null },
  form: { label: 'Form', hint: 'Sonnet, Free verse…', list: ['Free verse', 'Sonnet', 'Villanelle', 'Ghazal', 'Haiku', 'Sestina', 'Pantoum', 'Prose poem', 'Elegy', 'Ode'] },
  meter: { label: 'Meter', hint: 'Iambic pentameter', list: ['Iambic pentameter', 'Iambic tetrameter', 'Trochaic', 'Anapestic', 'Dactylic', 'Syllabic', 'Accentual', 'Free'] },
  rhymeScheme: { label: 'Rhyme Scheme', hint: 'ABAB CDCD EFEF GG', mono: true },
  songKey: { label: 'Key', hint: 'A minor',
    list: ['C major', 'G major', 'D major', 'A major', 'E major', 'F major', 'B♭ major', 'E♭ major', 'A minor', 'E minor', 'B minor',
    'D minor', 'G minor', 'C minor', 'F♯ minor'] },
  tempo: { label: 'Tempo (BPM)', hint: '96', number: true, nowrap: true },
  timeSig: { label: 'Time Signature', hint: '4/4', mono: true, nowrap: true, list: ['4/4', '3/4', '6/8', '2/4', '12/8', '5/4', '7/8'] }
};

export const FIELD_KEYS = Object.keys(FIELDS);

export const DEFAULT_CRAFT = 'novel';

// Projects written before craft existed are novels, which is what they were built as.
export function craftOf(type) {
  return CRAFTS[type] || CRAFTS[DEFAULT_CRAFT];
}

// What a project is called until the writer names it, and whether a title is one of those.
export const untitled = (type) => `Untitled ${craftOf(type).work}`;
export const isUntitled = (title) => !title || title === 'Untitled Songbook' /* 0.51 */ || Object.keys(CRAFTS).some(k => untitled(k) === title);

export function isCraft(type) {
  return Object.prototype.hasOwnProperty.call(CRAFTS, type);
}

// Masks a project's saved lens settings down to the ones its craft supports, so switching a
// novel to poetry silently stops running the prose lenses rather than leaving them on.
export function maskLenses(lenses, type) {
  const allowed = craftOf(type).lenses;
  const out = {};
  Object.keys(lenses || {}).forEach(k => { out[k] = allowed.includes(k) ? !!lenses[k] : false; });
  return out;
}

// True where a craft counts something other than words, so callers can pick the right field
// off an index entry without knowing the craft table.
export function countFieldFor(type) {
  return craftOf(type).countBy === 'lines' ? 'lineCount' : 'wordCount';
}

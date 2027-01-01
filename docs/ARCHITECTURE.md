# Fable — Architecture

Fable is a writing studio for novelists, poets, songwriters and screenwriters. This document explains how the app is put together: what each part owns, how data moves from a keystroke to disk, and where to look when you change something.

It describes the web app in `fable/`, and the Linux desktop app in `desktop/` (§13), which the page knows as `window.fableDesktop`.

---

## 1. At a glance

- **Plain web platform, no build step.** Vanilla ES modules served as static files. There are no frameworks and no bundler. You need nothing to run it except a static file server.
- **Local-first.** Each project lives in its own IndexedDB database on the device. The network is used only for optional Google Drive files and to refresh the app's own files.
- **Offline by design.** A service worker precaches every file the app needs, so it opens and works with no connection.
- **One shared state object.** The open project is a single in-memory object (`S.state`). Changes are marked dirty and saved in batches about a third of a second later.
- **Plain text underneath.** Every document's text is a plain string, prose and poems as typed and screenplays as Fountain. Snapshots, compare, takes, search, backups and exports all work on that text.
- **Desktop first, phone as a convenience.** The layout adapts from a three-pane desktop to a one-pane phone view with a bottom bar.

```mermaid
flowchart TB
  subgraph UI["UI layer (js/ui)"]
    boot[boot.js / events.js] --> ws[workspace.js view router]
    ws --> views[views/: editor, script-editor, av-editor,<br/>corkboard, outliner, plot-grid, timeline, web, analytics, trash]
    book[book.js] & insp[inspector.js] & dialogs[dialogs, compile, compare,<br/>read-through, customize-panel …]
  end
  subgraph FEAT["Features (js/features)"]
    proj[projects / project-type] & files[file-link · web-files · drive-files]
    bk[backup · auto-backup · local-archive] & ex[beta-copy · script-export · script-word] & inbox[inbox · launch-actions]
  end
  subgraph CORE["Core (js/core) — no DOM ownership"]
    state[state.js: S, dirty tracking, saving] --> db[db.js: IndexedDB per project]
    reg[registry.js: project list] --> db
    idx[indexer.js] & craft[craft.js] & prefs[prefs.js] & sanitize[sanitize.js]
    text[prose · rhyme · screenplay · diff · inline-format · goals]
  end
  UI --> FEAT --> CORE
  UI --> CORE
  sw[sw.js service worker] -. precaches .-> UI
```

---

## 2. Startup

`index.html` loads two scripts, and the second registers the service worker:

`js/early.js` runs first, on its own, in the oldest style of JavaScript. It notices errors for the error log, and if nothing has been shown a few seconds after one, it says Fable couldn't start and why.

`js/main.js` is the entry point. When the page is ready it:
   - draws the static menus, applies the layout and binds global events;
   - opens the project registry, then the library of templates and presets;
   - claims the active project for this tab (`core/tabs.js`), or stops at `ui/other-tab.js` if another tab has it;
   - loads it from its database (migrating older data), or saves a blank one on a first run;
   - builds the manuscript index and boots the UI;
   - shows Home over the studio, unless the writer chose to open the last project or the address has `?action=`;
   - offers the first-run tour, handles a launch action (`?action=idea|write|shared`) and asks the browser for persistent storage;
   - starts automatic backup, then linked files, and arms the backup reminder.

   Saves are flushed whenever the page is hidden or closed.

> **Storage is chosen once, in `js/core/storage.js`.** It's the browser's own, unless Fable is inside another page's frame or storage is blocked; then it's in memory (`memory-storage.js`) and the app says so. If the last project is there but can't be read, startup stops at `ui/startup-problem.js` and nothing is saved, so the work can't be written over.

---

## 3. Directory map

### `js/core/`: logic and data, no long-lived DOM

| Module | Owns |
|---|---|
| `state.js` | `S`, the shared mutable app state (the open project is in `S.state`), plus dirty tracking (`delta`, `markDoc`, `markMeta`), batched saving (`scheduleSave`, `flushSaves`), the writing log and sessions (`recordWordDelta`), and outline helpers (`getDoc`, `getActiveDoc`, `getManuscriptOutline`). `docsRev` counts document changes for the search worker. |
| `storage.js`, `memory-storage.js` | Where everything is kept: the browser's storage, or memory when there isn't any. `transact()` runs every database read and write. No other module touches browser storage directly. |
| `tabs.js` | One tab at a time for each project: `claim`, `takeOver`, `release` and `inUse`, built on browser locks. `registry.js` and `prefs.js` take in changes made in other tabs. |
| `calls.js` | How a module reaches one built on top of it without importing it: late calls, connected in `js/connect.js`, and signals. This keeps imports free of loops. |
| `problems.js`, `ideas.js` | `logged()`, for errors Fable can carry on from; Idea Inbox limits and `titleFromIdea`. |
| `error-log.js` | The last 50 errors on this device (localStorage `fable_errors_v1`), handled or not. `clean()` takes out titles, quoted text, file names and addresses before one is stored. Not in backups. |
| `version.js` | `VERSION`, the same as in `sw.js`. `structure_test` checks that. |
| `shape.js` | `repairProject()`: puts a project's data into the shape the rest of Fable expects. It runs on every project opened, through `migrateProjectData()`. |
| `documents.js` | `newDoc()`, the one place a new document's fields are set out. |
| `db.js` | IndexedDB. One database per project, with 4 stores: `meta` (key `key`), `documents` (key `id`), `snapshots` (key `id`) and `writingLog` (key `date`). Also `StorageHealth`, which requests persistent storage and reports usage. The legacy single-project database `fable_studio_v2` is kept and registered as a project. `load` returns null for nothing there and throws if it can't read; `tryLoad` gives null for both. When a save fails, `keepEmergency` puts the whole project in localStorage, and `load` prefers that copy until a save works. |
| `registry.js` | The list of projects on this device (localStorage `fable_projects_v1`), and which one is active. It's a convenience index only: the data itself lives in each project's database. |
| `project-factory.js` | Blank projects (per project type and script format), whether one is still untouched, and data migrations. |
| `craft.js` | **Project types**: `novel`, `poetry`, `songwriting`, `screenplay`. For each, it sets what is counted (words or lines), what documents are called, default goals, which prose lenses apply, the Inspector fields, whether text reflows, and flags such as `script`. Most behaviour that differs by project type reads from here. |
| `customize.js` | Per-project definitions: statuses, labels, extra fields, Book sections and text appearance. Colours are named tones from the palette, not free hex values. |
| `prefs.js` | **Device-level and all-projects settings.** Small settings live in localStorage `fable_prefs_v1`. The library (scene templates, beat sheets, export presets, project templates) lives in IndexedDB `fable_library`. Settings marked scoped (typography, lenses, goals) can apply to this project or to all projects. Every value goes through a `clean*` function before use. |
| `loose-notes.js` | Notes that belong to no project, in their own IndexedDB database `fable_notes` (store `notes`, key `id`), and how backups carry and merge them. Tabs tell each other about changes; a note changed in two tabs at once is kept as two notes. |
| `sanitize.js` | **Validates any project data from outside**, such as imports, restored backups and `.fable` files. IDs must match `SAFE_ID`, sizes are capped, unknown or broken parts are dropped, and invalid IDs reject the whole file. |
| `indexer.js` | `ManuscriptIndexer`: per-document word, line and dialogue counts, [TK] offsets and entity mentions. It's incremental, so unchanged documents keep their entries. |
| `search-worker.js` | Find & Replace in an inline Web Worker, with a synchronous fallback. Both use `findIn()`, which is sent to the worker as text, so it must stand on its own. The corpus is sent again only when `docsRev` changes. |
| `undo.js` | `UndoStack`, for app-level undo of structural changes. Each entry holds `{ label, undo, redo }` closures, with no whole-project clones, and a limit of 60. Typing in a text box keeps the browser's own undo; the script editor has its own element-aware history. |
| `prose.js` | Prose lenses (adverbs, filter words, echoes, the writer's own watch words) and the painted editor backdrop (`paintMirror`, `buildMirrorChunks`). |
| `inline-format.js` | `*italic*`, `**bold**` and their underscore forms: `inlineRuns`, `emphasisHtml`, and `stripEmphasis` with offset maps. |
| `diff.js` | Myers diff by paragraph and by word, used by Compare (`compareTexts`, `putBack`). |
| `goals.js` | Writing days, streaks, finish dates and today's goal. Days are `YYYY-MM-DD` keys on the writer's own clock, made with `dayKey()` in `utils.js`. |
| `rhyme.js` | Syllable counts, rhyme keys, `analyzeVerse` (letters per line and syllable drift) and `rhymesFor`. It lazily loads `js/data/rhymes.js`, about 40k words from CMUdict ranked by `wordfreq`. |
| `screenplay.js` | **Screenplays**: Fountain to and from elements, two-column AV rows, the page model (`paginate` with Final Draft-style splits, `METRICS`, `PAGE`), `scriptSequence` and `scriptTotals` for whole-script pages and runtime, and formats (`FORMATS`). It contains no DOM code. |
| `beat-templates.js` | Story and song structures, plus the TV, short, vertical and AV structures, filtered by project type. |
| `images.js` | Reference images: resized in the browser, stored as data URLs on notes. SVG is refused. |
| `prose-files.js`, `prose-split.js` | Importing writing: reading `.docx`, `.md` and `.txt` into plain paragraphs, then finding the chapters and scenes in them. No DOM, so a file never reaches the page as HTML. |
| `utils.js`, `dom.js`, `zip.js`, `sound.js` | Shared helpers: escaping, counting and IDs; `$`, `toast`, `announce` and viewport checks; ZIP and CRC32 for `.docx` and `.epub`; Web Audio soundscapes. |

### `js/features/`: workflows that span the app

| Module | Owns |
|---|---|
| `projects.js` | New and switch project, and the New Project dialog (including the script format choice). |
| `project-type.js` | Changing an existing project's type, with a preview of what changes and undo. |
| `backup.js` | Back Up All Projects (`fable-backup` files), the restore dialog and settings included in backups. |
| `auto-backup.js`, `local-archive.js` | Automatic backups: to a folder in the desktop app, or to the Origin Private File System on the web. |
| `file-link.js` | Linking a project to a real `.fable` file. Saves go to the file automatically, changes made elsewhere are picked up, and when both sides changed the losing version is kept as a "conflicted copy". |
| `web-files.js` / `drive-files.js` | File backends with one shared interface: the File System Access API (Chromium browsers), or Google Drive using the `drive.file` scope (Firefox and Safari). `drive-config.js` can build in an OAuth client ID. |
| `inbox.js` | The Idea Inbox. An idea can become a scene or a research note, with undo. |
| `loose-notes-ui.js` | The note box and latest notes on Home, sending notes to any project, and starting a project from one. |
| `quick-capture.js` | The quick note box behind the phone's + button: saves to this project's Idea Inbox or to Loose Notes. |
| `launch-actions.js` | Home-screen shortcuts and content shared into Fable, which is treated as untrusted. |
| `beta-copy.js` | The beta reader copy, a self-contained HTML file with its own script, and importing readers' notes as comments. |
| `script-export.js` | Script PDF (a print view, paginated from the page model), Fountain, Final Draft `.fdx` and AV `.csv`; Fountain and FDX import; script HTML shared with Read Through and the beta reader copy. |
| `script-word.js` | Word files for screenplays (a real style for each element, with Word's own page breaks) and AV scripts (a table per section). |

### `js/ui/`: everything on screen

| Module | Owns |
|---|---|
| `boot.js`, `events.js` | First render and global event wiring: keyboard shortcuts from `keymap.js`, menus, the bottom bar, the Book tree, and the redraw hooks for revision passes and script figures. |
| `workspace.js` | **The view router.** It reads `meta.activeView` and renders one of `views/*`. On phones, the four planning views share the "Plan" tab. |
| `views/editor.js` | The **text editor** for prose, poems and songs (the mirror editor, §5). For script projects it hands off to the script or AV editor, keeping the shared title row and status bar. |
| `views/script-editor.js` | The **screenplay editor**, with page layout as you type (§5). |
| `views/av-editor.js` | The **two-column AV script editor**. |
| `views/corkboard.js`, `outliner.js`, `plot-grid.js`, `timeline.js`, `web.js`, `analytics.js`, `trash.js` | Planning and reporting views. All of them work from `S.state` and the index; none stores data of its own. |
| `book.js` | The Book: the left pane, a tree of documents (shown as Book, Poems, Songs or Script to suit the project), plus in-place metric updates (`updateInPlaceMetrics`), moving documents (`reorderDoc`, `moveDocStep`, `moveDocIn`/`Out`) and the revision-pass line. |
| `other-tab.js`, `open-here.js` | The "open in another tab" screen and handing a project over; the question asked before taking one. |
| `home.js` | Home: continue, start something new, other projects and loose notes. `activate()` in `projects.js` leaves it when a project opens. |
| `notes-page.js` | The Loose Notes page: the list, the open note, search, sorting, pins and changing several at once. |
| `calm-writing.js` | The optional fading of the panes while typing. |
| `starter.js` | What an empty page offers: a hint, story beats and templates. Shown and hidden by CSS. |
| `doc-menu.js` | The right-click menu for Book items and Corkboard cards, and the actions behind it: rename in place, duplicate, status and Trash. |
| `menu.js` | The menu itself, shared with the bar for several chosen items. |
| `multi-select.js` | Selecting several documents in the Book and Corkboard, and changing them together. `reorderDocs` in `book.js` moves them in one step. |
| `inspector.js` | The right pane: details (story, fields, revision passes, notes), comments, snapshots and insights. |
| `actions.js` | Selecting documents, switching views, panes, snapshots, typography and `refreshAll()`. |
| `compile.js` | Manuscript export (docx, epub, html, md, txt, print) and presets. Script projects are routed to `script-export.js`. |
| `compare.js` | Side-by-side or inline diff of snapshots and takes, with undoable "Put back". |
| `read-through.js`, `rt-comment.js` | The full-screen reading view, and press-and-hold comments mapped back to text offsets (emphasis-aware). |
| `takes.js`, `passes.js`, `verse-help.js`, `script-stats.js` | Alternate takes; revision passes; the rhyme and syllable margin and the Rhymes panel; whole-script pages and runtime (cached). |
| `customize-panel.js`, `cz/*` | The Customize panel: statuses, fields, sections, text, lenses, goals, templates, export, layout and the settings file. |
| `command-palette.js`, `keymap.js`, `shortcuts.js` | The ⌘/Ctrl+K palette and rebindable shortcuts. |
| `layout.js`, `writing-mode.js`, `tools-sheet.js`, `book-swipe.js`, `title-swipe.js` | Pane sizing and keyboard resizing, and whether the Inspector is open in each view; the phone writing mode (chrome hides while the keyboard is up); the phone tools sheet; swipe gestures. |
| `about.js` | About Fable: the licence, extra permissions and third-party notices, read from the `.txt` files beside `index.html`. `SOURCE_URL` is the link to the source code. |
| `import-writing.js` | The import window: where the writing goes, how it's split, and every chapter and scene found, to rename or join before anything is made. `applyImport()` in `script-export.js` does the making. |
| `updates.js` | New versions of the desktop app: looks once a day if the writer turned it on, and says how to get one. Nothing on the web. |
| `report-problem.js` | Report a Problem: shows a report of the device, errors and self-check, to copy, save or open as a GitHub issue. Fable sends nothing itself. |
| `tour.js`, `self-check.js`, `dialogs.js`, `modal.js`, `icons.js`, `static-popovers.js` | The first-run tour; diagnostics; shared dialogs; the modal helper; the SVG icon sprite (it must match the sprite in `index.html`); static menus. |
| `dictation.js`, `tts.js`, `sound-mixes.js`, `find-replace.js`, `wiki-links.js`, `images-ui.js`, `templates-ui.js` | Single-purpose UI helpers. |

### Other files
- `sw.js`: the service worker (§7). `manifest.webmanifest` and `icons/`: the installable PWA.
- `css/styles.css`: all styles. Design tokens (palette, spacing, type, and `--tap` for touch size) sit at the top; touch rules use `@media (hover:none) and (pointer:coarse)`. The shared breakpoints are 640, 840, 1024 and 1280px; phone rules use `max-width: 640px`, and landscape phones get the same phone rules. Two blocks at the end hold the Material 3 structure (navigation rail, panes, colour roles) and ergonomics (touch sizes, control states).
- `js/data/rhymes.js`: generated pronunciation data, with its licence notice in the file header.

---

## 4. Data model

A project is one JSON-shaped object, stored across the 4 IndexedDB stores:

```text
project
├─ version: 2
├─ meta ─────────── id, title, author, projectType, scriptFormat?, goals, deadline,
│                   settings {theme, font, lenses, scriptPaper, verseHelp, …},
│                   statuses, labels, fields, sections, plotlines, edges (web),
│                   smartCollections, passes, currentPass, library (project-scoped),
│                   inbox, sessions, scriptPage {…}, activeDocId, activeView …
├─ documents[] ──── id, title, category (manuscript | characters | locations | research …),
│                   type (scene | folder | …), parentId, order, content (plain text),
│                   synopsis, status, label, pov, storyDate, beatLabel, tags, fields,
│                   comments[] {id, quote, at?, note, by?, resolved…}, images[]?,
│                   takes[]? + takeName?, passesDone[]?, target?, deleted? …
├─ snapshots[] ──── id, docId, title, content, createdAt, auto?
└─ writingLog ───── { "YYYY-MM-DD": words written that day }
```

Rules:
- **The text is always a plain string.** Prose and poems are stored as typed, with `*emphasis*` markers. Screenplays are stored as Fountain, and AV scripts as `VIDEO:` / `AUDIO:` rows. Editors convert to and from this text, never the other way round.
- **A scene's current take is its `content`.** Other takes wait in `takes[]`, so everything else sees exactly one version.
- **IDs are strings matching `SAFE_ID`.** `sanitize.js` enforces this, and size limits, on everything that comes from outside.

---

## 5. Editors

### Text editor (prose, poetry, songs): the "mirror editor"
A transparent `<textarea>` sits over a painted **backdrop** (`#mirror-backdrop`) that shows the lenses, links and highlights. The two layers must lay out identically. The textarea keeps native typing, undo, IME and dictation, while the backdrop carries the colours.

- The backdrop is built in per-paragraph pieces (`<span class="mc">`). While you type, a light pass repaints only the changed pieces (`paintMirror`). A heavy lens pass runs 180 ms after typing stops.
- Poetry and song projects add the rhyme and syllable margin (`verse-help.js`). It measures where each line really starts in the backdrop, so the labels stay aligned with wrapped lines.

### Screenplay editor: page layout as you type
`script-editor.js` is a `contenteditable` page where every line is an element `<div class="el el-scene|action|character|paren|dialogue|transition">`.

- **Typing inside an element is left to the browser**, which keeps spellcheck, dictation and phone keyboards working. Fable owns Enter, Tab, Backspace at element edges, paste and undo. Undo is its own element-aware history.
- **The layout follows the page model in `screenplay.js`:**
  - sizes are in `--in` (one on-screen inch), rounded so a line is a whole number of pixels;
  - widths are in `ch`, so wrapping matches the model on any monospace font;
  - page breaks come from `paginate()`, as margins on elements that start a page, or as non-text spacers (`.pg-split`) inside a split speech or action paragraph;
  - (MORE), (CONT'D) and page numbers are drawn in an overlay.
- **On narrow screens** (`.sp-compact`) the text reflows, and page breaks show as labelled dividers.
- **The saved text is Fountain** (`toFountain`), so nothing else in the app needs to know about elements.

### AV editor
`av-editor.js` shows rows of two auto-growing `<textarea>`s (video and audio). Each row is timed from its narration (about 150 words a minute) or from a stated length. Rows break across page sheets by measurement. Adding and removing rows goes through `UndoStack`.

### Page model (screenplays)
`paginate(blocks)` uses US Letter, Courier 12, 54 lines a page and standard element widths. It returns `breaks` (where each break falls, at an element or at a character offset, plus any (MORE)/(CONT'D)), `pos`, and `pages`. Breaks follow Final Draft's rules:

- speeches split at sentences with (MORE) and (CONT'D), and long action splits at sentences;
- at least two lines stay on each side of a split;
- a scene heading, a lone character name or a parenthetical never ends a page;
- TV act headings start new pages.

The status bar and the PDF paginate the whole script, so their page counts agree. The editor lays out one scene at a time, starting each at the top of a page, so its breaks can fall in different places from the PDF's.

---

## 6. From keystroke to disk

```text
input → doc.content updated → ManuscriptIndexer.indexDoc(doc) → recordWordDelta()
      → markDoc(id)  (delta.dirtyDocIds, docsRev++)  → scheduleSave() (≈360 ms)
      → flushSaves(): writes dirty docs / meta / log to IndexedDB (S.saveChain serialises)
      → linked .fable file (file-link.js) and registry summary updated
updateInPlaceMetrics(doc) refreshes counts without re-rendering the views.
```

- **Saving is batched and in order.** Writes queue on `S.saveChain`. A save waits for a 0.36-second pause, but never more than 2 seconds.
- **Last words.** A browser may close a page before a database write finishes. So when the page is hidden or closed, `keepLastWords()` also puts whatever isn't stored yet in localStorage (`fable_last_…`), which is written at once. The save that stores it removes it; if that never happened, `FableDB.load()` puts it back.
- **Redraws are targeted.** Big changes call `refreshAll()`. Small ones update in place (Book badges, status line), and hooks (`onPassesChanged`, `onScriptStats`) redraw only what shows a given figure.
- **Undo:** structural changes push `{undo, redo}` onto `UndoStack`. Each closure restores the data and then re-renders what it touched.

---

## 7. Offline and installation

`sw.js`:
- **Precaches every file** listed in its `SHELL` array. **Any new file must be added there**, and `VERSION` bumped, or it won't work offline. A quick check compares the files on disk with the list (see Testing).
- **Runs one version at a time.** The page and its files come from the current version's cache. A new `VERSION` is downloaded whole, straight from the server, and used from the next visit. If any file fails, the old version stays. Cross-origin requests (Google Drive, sign-in) are never cached.
- **Handles content shared into Fable**, setting it aside for `launch-actions.js`.

---

## 8. Security and privacy

- **Data stays on the device** unless the writer links a file or uses Drive, which asks only for `drive.file`.
- **All imported data is validated** by `sanitize.js` (projects, backups, `.fable` files, settings files) or by its own parser (beta notes, Fountain and FDX files). Anything shown is escaped (`esc`). Images are decoded and re-encoded, and SVG is refused.
- **Every project is repaired as it opens** (`shape.js`), so numbers, ids and settings that go straight into the page are what they claim to be.
- **Only Fable's own scripts run.** A Content Security Policy in `index.html` allows nothing else but Google's for Drive.
- **Errors stay on the device** until the writer sends a report. Never put a writer's words in a message given to `logged()`.
- **A project that can't be shown is never left open:** `activate()` returns to the one before.
- **The beta reader copy is self-contained**: its config JSON is escaped so `<` can't end its `<script>`, and the reader's notes are escaped on display.

---

## 9. Accessibility and responsive design

- **Menus:** the ▾ beside the project's name holds projects, files and backups; Studio holds tools, appearance and help. Both are drawn in `static-popovers.js`.
- **Navigation:** above 1024px a rail on the left (`#nav-rail`) switches views; at 1024px and below the bottom bar does.
- **Touch:** controls are 48px tall on touch screens, set by `--tap`. The paired move and delete buttons are 40px wide, and top bar buttons on landscape phones are 40px tall. Text there is never under 11px.
- **Mouse:** buttons are at least 24px. The right-click menu also opens with Shift+F10 or the Menu key.
- **Control states:** hover, press, focus and disabled are defined once for all buttons, tinted from each button's own text colour.
- **Screen readers:**
  - `#sr-live` speaks moves, element types and similar changes through `announce()`;
  - the Book is a `treegrid` whose rows hold their own buttons; the arrow keys go between rows;
  - the Book and Corkboard reorder with Alt and the arrow keys;
  - pane resizers are `role="separator"` with spoken widths;
  - the tour is a focus-trapped dialog.
- **Phones (≤ 640 px, and landscape phones):**
  - a compact header and a bottom bar;
  - writing mode hides the chrome while typing;
  - script pages reflow to fit the screen.

---

## 10. Performance notes

- **The index is incremental**, so a full refresh only re-reads changed documents.
- **The mirror backdrop repaints only changed paragraphs** while typing.
- **The search worker** gets the corpus only when `docsRev` changes.
- **Script totals are cached** on the text's signature and refreshed at most every quarter-second, catching up once typing pauses. Each scene's elements, line counts and length are kept until its text changes, so don't alter what `scriptSequence` returns.
- **The Compile preview is capped** (`PREVIEW_WORDS`) and debounced.
- **The rhyme list loads only** in poetry and song projects.

---

## 11. Common changes

- **A new view:** add `views/<name>.js` exporting `render<Name>(root)`, route it in `workspace.js`, and add it to the navigation rail in `index.html` and the palette. Read from `S.state`, and write through `markDoc` / `markMeta`.
- **A new project type:** add an entry to `CRAFTS` in `craft.js`. Then check the places that read `reflow`, `countBy`, `script` and `lenses`, add starting structure in `project-factory.js` and structures in `beat-templates.js`.
- **A new document field:** give it a starting value in `newDoc()` (`documents.js`), a type in `repairProject()` (`shape.js`), add it to `craft.FIELDS` or the custom fields, make `sanitize.js` accept it, and show it in `inspector.js`.
- **A new setting:**
  - per project: `meta.settings`, read with a default;
  - device or all projects: `prefs.js` with a `clean*` function, plus scope if needed.
- **A new export:** for manuscripts, `compile.js`; for scripts, `script-export.js` (Word in `script-word.js`). Build from `getManuscriptOutline()`.
- **Calling something further up** (a core module that needs a view redrawn, say): don't import it. Declare it in `core/calls.js` and connect it in `connect.js`.
- **Any new, renamed or removed module:** run `python3 tools/preloads.py`, which lists them in `index.html` so they all load at once.
- **A file for the writer:** use `downloadBlob(blob, name, message)`. In the desktop app they can cancel, and then it answers false.
- **Any new file:** add it to `SHELL` in `sw.js` and bump `VERSION`, there, in `js/core/version.js`, and in `desktop/package.json` and `desktop/arch/PKGBUILD`.
- **A new icon:** add the symbol to both `index.html` and `js/ui/icons.js` (`ICONS` and `SPRITE`).

---

## 12. Testing

The tests are Playwright scripts (Python) driving headless Chrome against a static server. Each covers a feature, checks its results and prints `n/n passed`. They wait for the app to finish what it's doing, never for a set time (`settle` in `harness.py`). All use real browser storage, each in a fresh browser profile. `safety_test` makes storage fail on purpose. Examples:

- **Writing:** editor and mirror alignment (`mirror_pieces_test`), Read Through and comments (`rt_test`, `rt_emphasis_test`), compare (`compare_test`), takes (`takes_test`), revision passes (`passes_test`).
- **Menus, blank page and Inspector per view:** `simpler_test`. **Web view and fading panes:** `calmer_test`. **Home:** `home_test`. **A first visit:** `fresh_test`. **The left pane's name and older settings:** `book_test`. **Saving to `.fable` files:** `files_test`. **Loose Notes page:** `notes_page_test`. **Quick note:** `quick_note_test`. **Notes and ideas into scripts:** `note_place_test`, `inbox_place_test`.
- **Book and Corkboard:** the right-click menu, mouse targets and card dragging (`doc_menu_test`); selecting several (`multi_select_test`).
- **Projects and settings:** customize (`customize_test`, `customize2_test`), library and backup (`library_backup_test`).
- **Phones and access:** phone and touch (`phone_test`, `touch_polish_test`, `m3_touch_test`), tour and keyboard access (`tour_a11y_test`), automatic accessibility checks on every screen (`access_test`).
- **Beta readers and verse:** `beta_test`, `verse_help_test`.
- **Screenplays:** `script_test`, `av_test`, `script_io_test`, `script_split_test`, `script_word_test`.
- **Offline and updates:** `sw_test`, `update_test`. **Several tabs:** `tabs_test`, `notes_tabs_test`. **Import:** `import_test`. **Script speed and memory:** `script_speed_test`. **Tampered and damaged files:** `security_test`. **Error log and reports:** `report_test`. **Closing before a save finishes:** `last_words_test`.

Pure modules (`screenplay.js`, `rhyme.js`, `diff.js`, `inline-format.js`) also run directly in Node.

Before shipping a change:
1. Run `python3 tools/run.py`.
2. After tidying code, `python3 tools/app_same.py old_folder` compares every screen with an older copy of the app. After tidying styles, `python3 tools/style_net.py old.css` does the same for the stylesheet.
3. When a line gets too long, `node tools/wrap_lines.mjs files…` wraps JavaScript, and `python3 tools/wrap_styles.py` the stylesheet and `index.html`. Both refuse to change what the code means.

`structure_test` checks the import rules, that every file is listed in `sw.js`, that no style setting is always overridden or rule written twice, and that no line is over 200 characters.

---

## 13. The desktop app

`desktop/` is an Electron app that shows the same `fable/` folder, unchanged, at `app://fable/`. The page asks whether `window.fableDesktop` is there; without it, everything works as on the web.

| File | Owns |
|---|---|
| `main.js` | The window, serving `fable/`, permissions, closing, crashes, and opening files from outside. One window and one copy of the app at a time. |
| `preload.js` | `window.fableDesktop`: the only things the page can ask for. |
| `lib/files.js` | `.fable` files, with the same calls as `web-files.js`. |
| `lib/backups.js` | Backups to a folder, with the same calls as `local-archive.js`. |
| `lib/exports.js` | Saving exports and backups where the writer chooses. |
| `lib/printing.js` | PDFs and printing. The page calls `printPage()` in `dom.js`, on the web and here. |
| `lib/updates.js` | Reads the latest version number from GitHub, when the page asks. It downloads nothing. |
| `lib/menus.js`, `lib/store.js` | Menus; small settings files, and `writeWhole()`, which writes beside a file and swaps it in. |
| `linux/`, `arch/` | The launcher, menu entry, file type and icon; the Arch package. |
| `appimage/` | `build.sh` puts Fable and Electron in one file. `AppRun` starts it, and says when the system blocks the sandbox so `main.js` can ask the writer. |

- **The page is treated as a stranger.** It runs in a sandbox, can't leave `app://fable/`, and can only read or write files the writer has chosen, which `chosen-files.json` remembers.
- **Closing waits** for the project, its file and a last backup. After 10 seconds the writer is asked.
- **Its data** is in `~/.config/fable-studio`. The app's identity is `io.github.trapperflamingo.fable`.
- **Electron comes from the system** in the Arch package, so any recent version may run it. `ELECTRON=… xvfb-run -a npm test` tries one; 43, 44 and 45 have been tested.
- **Updates come from outside the app,** because it can't replace files `pacman` owns. `build.sh` writes the update address into the AppImage. `arch/make-repo.sh` turns a release into a signed source for `pacman`; it runs in the `sign` job of `desktop.yml`, the only place that can see the key. Releases must not be pre-releases, or nothing finds them.
- **Not there:** Google Drive (`fableDesktop.drive`) and dictation.

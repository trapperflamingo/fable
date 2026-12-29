// Sample/blank project factories and data migrations.
import { DEFAULT_CRAFT, craftOf, isCraft } from './craft.js';
import { DEFAULT_FORMAT, FORMATS } from './screenplay.js';
import { uid } from './utils.js';

/* ==========================================================================
   2. SAMPLE & BLANK PROJECT FACTORIES
   ========================================================================== */
export function generateSeedLog() {
  const log = {};
  const counts = [620, 1140, 890, 0, 1340, 1510, 740, 980, 1210, 430, 1650, 1120, 870, 0, 1090, 1420, 960, 1280];
  const now = new Date();
  counts.forEach((w, i) => {
    const d = new Date(now);
    d.setDate(now.getDate() - (counts.length - 1 - i));
    if (w > 0) log[d.toISOString().slice(0, 10)] = w;
  });
  return log;
}

export function createSampleProject() {
  const now = new Date().toISOString();
  const deadline = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  return {
    version: 2,
    meta: {
      id: 'neon-tide-1986',
      title: 'Neon Tide',
      author: 'Trapper Flamingo',
      subtitle: 'A 1986 Miami Noir',
      dedication: 'For the midnight cruisers on Ocean Drive.',
      copyright: 'Copyright © 2026 Trapper Flamingo. All rights reserved.',
      authorBio: 'Written in Fable Studio under neon skies.',
      projectType: 'novel',
      wordGoal: 60000,
      dailyGoal: 1000,
      deadlineDate: deadline,
      plotlines: [
        { id: 'pl-mystery', name: 'Main Mystery', color: '#00f0ff' },
        { id: 'pl-elena', name: "Elena's Arc", color: '#ff4d9d' },
        { id: 'pl-vance', name: "Vance's Betrayal", color: '#ffb84d' }
      ],
      edges: [
        { id: 'edge-1', fromId: 'char-elena', toId: 'char-vance', label: 'Former Partners', color: '#ff4d9d' },
        { id: 'edge-2', fromId: 'char-vance', toId: 'loc-palms', label: 'Controls Ledger', color: '#ffb84d' },
        { id: 'edge-3', fromId: 'char-elena', toId: 'loc-marina', label: 'Crime Scene Lead', color: '#00f0ff' }
      ],
      smartCollections: [
        { id: 'sc-revise', name: 'Needs Revision', status: 'Needs Revision', pov: '', hasTkOnly: false },
        { id: 'sc-elena', name: 'Elena Cruz POV', status: '', pov: 'Elena Cruz', hasTkOnly: false },
        { id: 'sc-tk', name: 'Contains [TK]', status: '', pov: '', hasTkOnly: true },
        { id: 'sc-flashback', name: 'Flashbacks', status: '', pov: '', hasTkOnly: false, tags: ['flashback'] }
      ],
      settings: {
        theme: 'vice-night', font: 'serif', fontSize: 'md',
        showTome: true,
        typewriter: false, focusMode: 'off', dialogueMode: 'off',
        markdownPreview: false, splitScreen: false, secondaryDocId: 'char-elena',
        lenses: { adverbs: false, passive: false, filterWords: false, echoWords: false, wikiLinks: true }
      },
      activeDocId: 'scene-1',
      activeCollectionId: null,
      activeView: 'editor',
      updatedAt: now
    },
    documents: [
      {
        id: 'folder-act1', title: 'Act I — High Water', category: 'manuscript', type: 'folder',
        parentId: null, order: 0, content: '', synopsis: 'Rain sweeps Biscayne Bay as Detective Elena Cruz catches a case tied to her former partner.',
        status: 'Draft', pov: '', storyDate: '1986-08-14 21:00', beatLabel: 'Act I', tags: ['act-1'],
        comments: [], plotNotes: {}, updatedAt: now
      },
      {
        id: 'scene-1', title: '1. Rain on Biscayne', category: 'manuscript', type: 'scene',
        parentId: 'folder-act1', order: 0,
        content: `Warm Atlantic rain smeared the flamingo neon of [[The Coral Palms]] across the hood of [[Elena Cruz]]'s white Buick. She watched the wipers cut clean arcs through the humid dark, listening to the harbor dispatch crackle over the dash.\n\n"You're late, Detective," [[Julian Vance]] said from the awning, tapping ash from a clove cigarette into the gutter. "The tide already washed half the footprints off [[Biscayne Marina]]."\n\nElena stepped out without an umbrella. She felt the salt wind immediately soak her linen blazer, and she noticed Vance's cuffs were still bone dry. "Funny," she said softly. "You got the call ten minutes after I did."\n\nA patrol boat's spotlight swept across Slip 14, illuminating a teak hull that was found drifting with its ignition still warm. Inside the cabin sat a waterproof cassette case labeled [TK: verify 1986 harbor frequency code] and a single brass key stamped with a palm crest.`,
        synopsis: 'Elena arrives at Biscayne Marina and suspects Vance beat her to the crime scene.',
        status: 'Needs Revision', pov: 'Elena Cruz', storyDate: '1986-08-14 23:15', beatLabel: 'Inciting Incident',
        tags: ['noir', 'marina', 'opening'],
        comments: [{ id: 'c-1', quote: 'cassette case labeled [TK: verify 1986 harbor frequency code]', note: 'Confirm Coast Guard VHF Channel 16 vs local marina dispatch wording.', createdAt: now }],
        plotNotes: {
          'pl-mystery': 'Abandoned teak boat at Slip 14; cassette case and brass palm key recovered.',
          'pl-elena': 'Elena notices Vance is dry despite the storm—first crack in her trust.',
          'pl-vance': 'Vance quietly steers detectives away from the port logbook.'
        },
        updatedAt: now
      },
      {
        id: 'scene-2', title: '2. Neon Ledger (Flashback)', category: 'manuscript', type: 'scene',
        parentId: 'folder-act1', order: 1,
        content: `Three nights earlier, the rooftop lounge of [[The Coral Palms]] hummed with a low synthesizer bassline. [[Julian Vance]] leaned over a glass table where two customs manifests were laid beside sweating tumblers of rum.\n\n"Keep the harbor patrols south of the causeway until Thursday," the broker murmured. "Nobody gets hurt, and your pension doubles."\n\nVance stared out toward the dark stretch of [[Biscayne Marina]]. He knew [[Elena Cruz]] never slept when the barometer dropped, yet he slid the brass key across the glass anyway.`,
        synopsis: 'Flashback three days earlier showing Vance accepting the brass key at The Coral Palms.',
        status: 'Draft', pov: 'Julian Vance', storyDate: '1986-08-11 22:00', beatLabel: 'Second Thread',
        tags: ['flashback', 'conspiracy'], comments: [],
        plotNotes: {
          'pl-mystery': 'Reveals the origin of the brass palm key.',
          'pl-elena': 'Elena is unaware Vance already compromised the causeway schedule.',
          'pl-vance': 'Vance makes the deal with the customs broker.'
        },
        updatedAt: now
      },
      {
        id: 'scene-3', title: '3. Static on Channel 16', category: 'manuscript', type: 'scene',
        parentId: 'folder-act1', order: 2,
        content: `Back in the evidence bay, [[Elena Cruz]] threaded the recovered tape into a battered deck. Beneath thirty seconds of ocean surf and engine hum, a voice read off berth numbers at [[Biscayne Marina]]—ending with a private suite number at [[The Coral Palms]].\n\n"Run the hotel registry," Elena told the night clerk. "And don't log the query on [[Julian Vance]]'s terminal."`,
        synopsis: 'Elena decodes the harbor cassette and links Slip 14 directly to a Coral Palms suite.',
        status: 'Revised', pov: 'Elena Cruz', storyDate: '1986-08-15 01:40', beatLabel: 'Plot Point 1 (No Return)',
        tags: ['clue', 'evidence'], comments: [],
        plotNotes: {
          'pl-mystery': 'Cassette connects Slip 14 directly to The Coral Palms penthouse.',
          'pl-elena': 'Elena hides her investigation from Vance for the first time.',
          'pl-vance': 'Vance’s cover begins to fray.'
        },
        updatedAt: now
      },
      {
        id: 'char-elena', title: 'Elena Cruz', category: 'characters', type: 'note', parentId: null, order: 0,
        content: 'Homicide & Harbor Vice detective with a photographic memory for tide tables and zero patience for dirty badges.',
        synopsis: 'Tenacious Miami detective investigating the Slip 14 smuggling ring.',
        status: 'Final', pov: '', storyDate: '', beatLabel: '', tags: ['protagonist', 'detective'],
        role: 'Protagonist · Detective', traits: 'Observant, insomniac, dry wit',
        comments: [], plotNotes: {}, webPos: { x: 90, y: 120 }, updatedAt: now
      },
      {
        id: 'char-vance', title: 'Julian Vance', category: 'characters', type: 'note', parentId: null, order: 1,
        content: 'Elena’s former partner turned liaison to the Port Authority. Polished linen suits, immaculate alibis, mounting gambling debts.',
        synopsis: 'Compromised ex-partner playing both sides of the harbor investigation.',
        status: 'Final', pov: '', storyDate: '', beatLabel: '', tags: ['antagonist', 'partner'],
        role: 'Rival · Port Liaison', traits: 'Charming, guarded, calculating',
        comments: [], plotNotes: {}, webPos: { x: 370, y: 90 }, updatedAt: now
      },
      {
        id: 'loc-palms', title: 'The Coral Palms', category: 'locations', type: 'note', parentId: null, order: 0,
        content: 'Art Deco boutique hotel on Ocean Drive glowing in flamingo pink neon. Terrazzo lobby, rooftop synth lounge, private harbor shuttle.',
        synopsis: 'Art Deco neon hotel serving as the smuggling ring’s discreet meeting hub.',
        status: 'Final', pov: '', storyDate: '', beatLabel: '', tags: ['hotel', 'art-deco'],
        atmosphere: 'Humid terrazzo, clinking rum glasses, pink neon reflections',
        comments: [], plotNotes: {}, webPos: { x: 380, y: 300 }, updatedAt: now
      },
      {
        id: 'loc-marina', title: 'Biscayne Marina', category: 'locations', type: 'note', parentId: null, order: 1,
        content: 'Maze of weathered wooden piers, diesel fumes, and midnight sportfishers south of the MacArthur Causeway.',
        synopsis: 'Storm-slick harbor where the empty teak boat drifts into Slip 14.',
        status: 'Final', pov: '', storyDate: '', beatLabel: '', tags: ['harbor', 'crime-scene'],
        atmosphere: 'Diesel, salt spray, sodium floodlights',
        comments: [], plotNotes: {}, webPos: { x: 100, y: 310 }, updatedAt: now
      },
      {
        id: 'res-1986', title: '1986 Miami Details', category: 'research', type: 'note', parentId: null, order: 0,
        content: 'VHF Channel 16 is the international distress & calling frequency. Payphones cost 25 cents. Pastel linen suits, Buick Grand Nationals, and cassette micro-recorders.',
        synopsis: 'Period accuracy reference for 1986 South Florida.',
        status: 'Final', pov: '', storyDate: '', beatLabel: '', tags: ['1986', 'research'],
        comments: [], plotNotes: {}, webPos: { x: 640, y: 200 }, updatedAt: now
      }
    ],
    snapshots: [
      {
        id: 'snap-1', docId: 'scene-1', title: 'Initial Opening Draft',
        content: `Rain hit the neon of The Coral Palms across Elena Cruz's car. She watched the wipers move slowly through the dark.\n\n"You're late," Julian Vance said from the curb. "The tide washed everything off Biscayne Marina."`,
        wordCount: 34, createdAt: now
      }
    ],
    writingLog: generateSeedLog()
  };
}

// How a new script's Tome starts, by format: a feature in acts, a pilot with its teaser, a
// sitcom with its cold open, a web series in episodes, an AV script in sections.
const SCRIPT_START = { feature: 'Act 1', tv60: 'Teaser', tv30: 'Cold Open', short: 'Part 1', vertical: 'Episode 1', av: 'Section 1' };

export function createBlankProject(projectType = DEFAULT_CRAFT, { scriptFormat } = {}) {
  const now = new Date().toISOString();
  const deadline = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  // The craft decides what the project counts, what its documents are called and which
  // lenses apply — a poetry collection starts with a line goal, not a 50,000-word one.
  const c = craftOf(projectType);
  return {
    version: 2,
    meta: {
      id: uid('proj'), title: 'Untitled Manuscript', author: 'Author Name', subtitle: '',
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
        showTome: true,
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
      { id: 'folder-ch1', title: c.script ? SCRIPT_START[FORMATS[scriptFormat] ? scriptFormat : DEFAULT_FORMAT] : `${c.folderNoun} 1`, category: 'manuscript', type: 'folder', parentId: null, order: 0, content: '', synopsis: '', status: 'Outline', pov: '', storyDate: '', beatLabel: '', tags: [], comments: [], plotNotes: {}, updatedAt: now },
      { id: 'scene-start', title: `${c.docNoun} 1`, category: 'manuscript', type: 'scene', parentId: 'folder-ch1', order: 0, content: '', synopsis: '', status: 'Draft', pov: '', storyDate: '', beatLabel: '', tags: [], comments: [], plotNotes: {}, updatedAt: now }
    ],
    snapshots: [],
    writingLog: {}
  };
}

export function migrateProjectData(proj) {
  if (!proj?.meta?.settings) return proj;
  // Projects written before craft existed were built as novels, so that is what they are.
  if (!isCraft(proj.meta.projectType)) proj.meta.projectType = DEFAULT_CRAFT;
  const s = proj.meta.settings;
  if (typeof s.showBinder === 'boolean' && typeof s.showTome !== 'boolean') {
    s.showTome = s.showBinder;
  }
  if ('showBinder' in s) delete s.showBinder;
  if (typeof s.showTome !== 'boolean') s.showTome = true;
  return proj;
}

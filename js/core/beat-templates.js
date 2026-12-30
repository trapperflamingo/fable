// Story beat templates (Rescue a Feline, Hero's Journey, Seven-Point).

export const BEAT_TEMPLATES = [
  { id: 'three-act', crafts: ['novel', 'screenplay'], name: 'Three-Act Structure', desc: 'Classic setup, confrontation, and resolution arc.', beats: [
    { name: 'Hook & Everyday World', prompt: 'Establish protagonist voice, flaw, and immediate atmosphere.' },
    { name: 'Inciting Incident', prompt: 'The disruption that shatters the status quo.' },
    { name: 'Plot Point 1 (No Return)', prompt: 'Protagonist commits to the central quest or investigation.' },
    { name: 'Rising Complications', prompt: 'New obstacles, new friends, and rising stakes.' },
    { name: 'Midpoint Shift', prompt: 'A revelation turns reaction into active pursuit.' },
    { name: 'The Lowest Point', prompt: 'The worst setback forces a reckoning with the core flaw.' },
    { name: 'Climax', prompt: 'Final confrontation resolving both external plot and internal arc.' },
    { name: 'Resolution', prompt: 'Show the new equilibrium and lingering resonance.' }
  ]},
  { id: 'rescue-a-feline', crafts: ['novel', 'screenplay'], name: 'Rescue a Feline (15 Beats)', desc: 'A detailed, fast-moving shape for novels and films.', beats: [
    { name: 'First Glimpse', prompt: 'Show the hero’s life before anything changes.' },
    { name: 'The Quiet Question', prompt: 'Let someone voice the lesson the hero isn’t ready to hear.' },
    { name: 'Everyday Life', prompt: 'Show the people around the hero, what’s at stake and what’s missing.' },
    { name: 'The Disturbance', prompt: 'Something happens that can’t be ignored.' },
    { name: 'Second Thoughts', prompt: 'The hero weighs what acting would cost.' },
    { name: 'The Leap', prompt: 'The hero makes a choice and leaves the old life behind.' },
    { name: 'Second Thread', prompt: 'Begin a relationship or subplot that tests the main idea.' },
    { name: 'New Territory', prompt: 'Explore what the new situation makes possible.' },
    { name: 'The Turn', prompt: 'What looks like a win or a loss raises the stakes.' },
    { name: 'Closing Walls', prompt: 'Pressure from outside meets doubt from within.' },
    { name: 'The Fall', prompt: 'The hero loses what mattered most.' },
    { name: 'The Reckoning', prompt: 'In the quiet that follows, the hero faces the truth.' },
    { name: 'A New Way', prompt: 'Something learned in the second thread shows the way forward.' },
    { name: 'The Last Push', prompt: 'The hero acts on it and proves the change is real.' },
    { name: 'Last Glimpse', prompt: 'Echo the opening to show how far things have come.' }
  ]},
  { id: 'heros-journey', name: "Hero's Journey (12 Stages)", desc: 'A mythic arc: out into the unknown, and home again changed.', beats: [
    { name: 'Home Ground', prompt: 'Show the hero in the life they know.' },
    { name: 'The Summons', prompt: 'A problem, a message or a mystery asks something of them.' },
    { name: 'Holding Back', prompt: 'Fear, duty or doubt keeps the hero where they are.' },
    { name: 'A Guiding Hand', prompt: 'Someone offers advice, training or something useful.' },
    { name: 'Past the Border', prompt: 'The hero sets out, and there’s no easy way back.' },
    { name: 'Friends and Foes', prompt: 'The hero learns how this new place works and who to trust.' },
    { name: 'Nearing the Danger', prompt: 'Plans are made as the greatest risk comes into view.' },
    { name: 'The Great Trial', prompt: 'The hero faces what they fear most, and could lose everything.' },
    { name: 'The Prize', prompt: 'They come through with something won, learned or mended.' },
    { name: 'The Way Home', prompt: 'Heading back, the hero finds the trouble isn’t over.' },
    { name: 'The Final Test', prompt: 'One last challenge shows whether the change is real.' },
    { name: 'The Gift Brought Back', prompt: 'The hero returns with something that helps others.' }
  ]},
  { id: 'seven-point', name: 'Seven-Point Story Structure', desc: 'Lean symmetry from Hook to Resolution.', beats: [
    { name: 'Hook', prompt: 'Opposite state of the ending.' },
    { name: 'Plot Turn 1', prompt: 'Call to conflict; the world shifts.' },
    { name: 'Pinch Point 1', prompt: 'Apply pressure; show the antagonist power.' },
    { name: 'Midpoint', prompt: 'Move from reaction to active pursuit.' },
    { name: 'Pinch Point 2', prompt: 'Jaws of defeat tighten; allies fall away.' },
    { name: 'Plot Turn 2', prompt: 'Final piece needed to win clicks into place.' },
    { name: 'Resolution', prompt: 'Final climax and transformed state.' }
  ]},

  // Verse forms. A scaffolded poem arrives as an empty document whose synopsis states the
  // form's constraint, so the shape is to hand without the editor enforcing it.
  { id: 'sonnet', craft: 'poetry', name: 'Sonnet Sequence', desc: 'Fourteen lines apiece, volta around the ninth.', beats: [
    { name: 'Sonnet I', prompt: '14 lines · iambic pentameter · volta at line 9. Rhyme ABABCDCDEFEFGG (Shakespearean) or ABBAABBA CDECDE (Petrarchan).' },
    { name: 'Sonnet II', prompt: '14 lines. Answer or complicate the first sonnet rather than restating it.' },
    { name: 'Sonnet III', prompt: '14 lines. Let the sequence turn here.' }
  ]},
  { id: 'villanelle', craft: 'poetry', name: 'Villanelle', desc: 'Nineteen lines on two refrains and two rhymes.', beats: [
    { name: 'Villanelle', prompt: '19 lines · five tercets and a quatrain. A1 and A2 are refrains: A1 closes stanzas 2 and 4, A2 closes 3 '
      + 'and 5, and both close the quatrain. Only two rhyme sounds throughout.' }
  ]},
  { id: 'haiku-sequence', craft: 'poetry', name: 'Haiku Sequence', desc: 'Seven short poems, seasonal turn in each.', beats: Array.from({ length: 7 }, (_, i) => ({
    name: `Haiku ${i + 1}`, prompt: '3 lines · roughly 5-7-5 syllables · one concrete image and a cutting word.'
  })) },
  { id: 'ghazal', craft: 'poetry', name: 'Ghazal', desc: 'Couplets on a repeated radif, signature in the last.', beats: [
    { name: 'Ghazal', prompt: 'Five or more couplets. Both lines of the first couplet end on the radif (the repeated word or phrase); every '
      + 'later couplet ends its second line on it. Name yourself in the final couplet.' }
  ]},

  // Song structures. Sections arrive as separate documents so a chorus can be rewritten
  // once and read in place everywhere.
  { id: 'verse-chorus', craft: 'songwriting', name: 'Verse / Chorus', desc: 'The standard pop and rock shape.', beats: [
    { name: 'Verse 1', prompt: 'Set the scene and the voice. Keep the syllable count close to Verse 2.' },
    { name: 'Chorus', prompt: 'The hook and the title line. Say the one thing the song is about.' },
    { name: 'Verse 2', prompt: 'Move the situation forward — do not restate Verse 1.' },
    { name: 'Chorus', prompt: 'Same words, earned differently by what Verse 2 added.' },
    { name: 'Bridge', prompt: 'Change the chords, the view or the tense. The turn.' },
    { name: 'Final Chorus', prompt: 'Lift it — a held note, a new harmony, or one altered line.' }
  ]},
  { id: 'aaba', craft: 'songwriting', name: 'AABA (32-Bar)', desc: 'The standards form — Gershwin, Porter, early Beatles.', beats: [
    { name: 'A — First Eight', prompt: 'State the melody and the title.' },
    { name: 'A — Second Eight', prompt: 'Repeat the melody with a new lyric and a stronger close.' },
    { name: 'B — The Bridge', prompt: 'New melody and key centre. Eight bars away from home.' },
    { name: 'A — Final Eight', prompt: 'Return to the melody and resolve the title line.' }
  ]},
  { id: 'tv-hour', craft: 'screenplay', name: 'TV Drama (One Hour)', desc: 'Network shape: teaser, five acts, each ending on an act-out, and a tag.', beats: [
    { name: 'Teaser', prompt: 'Hook in two to five pages: the question the episode answers.' },
    { name: 'Act One', prompt: 'Set the episode problem; end on the first act-out.' },
    { name: 'Act Two', prompt: 'Complications; the plan meets resistance.' },
    { name: 'Act Three', prompt: 'Midpoint turn; the stakes change.' },
    { name: 'Act Four', prompt: 'Lowest point; the strongest act-out.' },
    { name: 'Act Five', prompt: 'Climax and resolution of the episode story.' },
    { name: 'Tag', prompt: 'A short button, or the hook into next week.' }
  ]},
  { id: 'tv-half', craft: 'screenplay', name: 'TV Comedy (Half Hour)', desc: 'Cold open, two acts with a break, and a tag.', beats: [
    { name: 'Cold Open', prompt: 'A self-contained runner or a taste of the episode.' },
    { name: 'Act One', prompt: 'A and B stories set up; end on the act break.' },
    { name: 'Act Two', prompt: 'Things go wrong, peak, and resolve.' },
    { name: 'Tag', prompt: 'One last laugh over or before the credits.' }
  ]},
  { id: 'short-film', craft: 'screenplay', name: 'Short Film', desc: 'One idea, turned once: setup, turn, payoff.', beats: [
    { name: 'Setup', prompt: 'Who, where, and what they want, fast.' },
    { name: 'Turn', prompt: 'The one change everything hangs on.' },
    { name: 'Payoff', prompt: 'The image or line the audience leaves with.' }
  ]},
  { id: 'vertical-episode', craft: 'screenplay', name: 'Web or Vertical Episode', desc: 'For one-to-three-minute episodes: hook, escalate, cliffhang.', beats: [
    { name: 'Hook (first 3 seconds)', prompt: 'An image or line that stops the scroll.' },
    { name: 'Setup', prompt: 'The situation in a sentence or two.' },
    { name: 'Escalation', prompt: 'Raise it twice.' },
    { name: 'Cliffhanger', prompt: 'End on a question that sells the next episode.' }
  ]},
  { id: 'av-spot', craft: 'screenplay', name: 'AV Spot or Explainer', desc: 'For ads, explainers and documentary segments.', beats: [
    { name: 'Open', prompt: 'The picture and line that earn attention.' },
    { name: 'Problem', prompt: 'What the viewer has, wants or fears.' },
    { name: 'Solution', prompt: 'What changes, shown more than told.' },
    { name: 'Proof', prompt: 'A demonstration, a voice, a number.' },
    { name: 'Call to Action', prompt: 'One thing to do next, on screen and in the voice-over.' }
  ]},
];

// Only the structures that belong to a project's craft. Templates written before craft
// existed carry no marker and are treated as prose structures.
export function templatesFor(craftId) {
  return BEAT_TEMPLATES.filter(t => (t.crafts || [t.craft || 'novel']).includes(craftId));
}

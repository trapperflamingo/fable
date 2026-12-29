// For errors Fable can carry on from. Where one matters to the writer, tell them; this is
// for the rest, so there's a trace in the browser's console instead of nothing.
//   try { … } catch (err) { logged('couldn’t reach the folder')(err); }
//   something().catch(logged('couldn’t load the word list'));
export const logged = (what) => (err) => { console.warn(`Fable ${what}:`, err); };

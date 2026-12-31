// For errors Fable can carry on from. Where one matters to the writer, tell them; this is
// for the rest, so there's a trace in the error log (error-log.js) and the browser's console.
//   try { … } catch (err) { logged('couldn’t reach the folder')(err); }
//   something().catch(logged('couldn’t load the word list'));
// Never put a writer's words in the message: people send the log to others.
const early = [];
let keep = (what, err) => { early.push([what, err]); };

export const logged = (what) => (err) => {
  console.warn(`Fable ${what}:`, err);
  keep(what, err);
};

// error-log.js takes over from here, starting with whatever went wrong before it was ready.
export function keepWith(fn) {
  keep = fn;
  early.splice(0).forEach(([what, err]) => fn(what, err));
}

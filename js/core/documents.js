// The one place a new document's fields are set out. Pass what differs: at least id, title,
// type and category. A new field goes here, and in sanitize.js so imports accept it.
export const newDoc = (over) => ({
  title: '', category: 'manuscript', type: 'scene', parentId: null, order: 0, content: '', synopsis: '', status: 'Draft',
  pov: '', storyDate: '', beatLabel: '', tags: [], comments: [], plotNotes: {}, updatedAt: new Date().toISOString(), ...over
});

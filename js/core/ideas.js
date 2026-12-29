// The limits on Idea Inbox entries, and how a note or idea gets a title.
export const INBOX_MAX = 500;
export const IDEA_MAX_CHARS = 4000;

// A title from the idea's first line: whole words, at most about 48 characters.
export function titleFromIdea(text) {
  const line = String(text).split('\n').find(l => l.trim()) || 'Idea';
  const clean = line.replace(/\s+/g, ' ').trim();
  if (clean.length <= 48) return clean.replace(/[.,;:]$/, '');
  const cut = clean.slice(0, 48);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 48).replace(/[.,;:]$/, '')}…`;
}

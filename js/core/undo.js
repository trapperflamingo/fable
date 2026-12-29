// Undo/redo for the operations the browser's own undo can't reach.
//
// Typing inside the editor is left alone: a textarea already has native undo, and trying to
// take that over would fight the caret. What this covers is everything else — deleting a
// scene, reordering, Replace All across the manuscript, restoring a snapshot, scaffolding a
// beat template, emptying the trash — where losing work previously meant losing it for good.
//
// Each entry records how to reverse and re-apply itself rather than cloning the whole
// project, so pushing one costs almost nothing even on a full-length novel.
import { toast } from './dom.js';

const LIMIT = 60;

export const UndoStack = {
  past: [],
  future: [],

  // entry: { label, undo(), redo() } — both functions re-render whatever they touched.
  push(entry) {
    this.past.push(entry);
    if (this.past.length > LIMIT) this.past.shift();
    // A fresh action invalidates anything that was undone before it.
    this.future.length = 0;
  },

  // Called when the active project changes: these entries refer to documents that are no
  // longer loaded.
  clear() { this.past.length = 0; this.future.length = 0; },

  canUndo() { return this.past.length > 0; },
  canRedo() { return this.future.length > 0; },
  peekUndo() { return this.past[this.past.length - 1] || null; },
  peekRedo() { return this.future[this.future.length - 1] || null; },

  undo() {
    const entry = this.past.pop();
    if (!entry) { toast('Nothing to undo'); return false; }
    try { entry.undo(); } catch (_) { toast("Couldn't undo that"); return false; }
    this.future.push(entry);
    toast(`Undid: ${entry.label}`, 'Redo', () => this.redo());
    return true;
  },

  redo() {
    const entry = this.future.pop();
    if (!entry) { toast('Nothing to redo'); return false; }
    try { entry.redo(); } catch (_) { toast("Couldn't redo that"); return false; }
    this.past.push(entry);
    toast(`Redid: ${entry.label}`);
    return true;
  }
};

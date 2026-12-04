import { createExtension } from "@blocknote/core";
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";

/**
 * Keeps the editor's selection in text where no one chose it. ProseMirror starts it on the page's first block, and a
 * block without text there (a table of contents, an image, a divider) would then show as selected as the page opens;
 * the whole document replaced by the sync can land it on one too. Then it's put into the nearest text instead, as long
 * as the editor doesn't have the focus: a block selected by hand stays selected.
 */
export const textStart = createExtension({
  key: "textStart",
  prosemirrorPlugins: [
    new Plugin({
      view(view) {
        // Once the view is set up: the editor can't take a transaction from inside its constructor.
        queueMicrotask(() => {
          if (!view.isDestroyed) intoText(view);
        });
        return {
          update(view, previous) {
            if (view.state.doc !== previous.doc && !(previous.selection instanceof NodeSelection)) intoText(view);
          },
        };
      },
    }),
  ],
});

// The view, as ProseMirror gives it to a plugin: prosemirror-view comes only through BlockNote.
type EditorView = Parameters<NonNullable<Plugin["spec"]["view"]>>[0];

function intoText(view: EditorView): void {
  const { selection } = view.state;
  if (!(selection instanceof NodeSelection) || view.hasFocus()) return;
  const text = TextSelection.findFrom(selection.$from, 1, true) ?? TextSelection.findFrom(selection.$from, -1, true);
  if (text) view.dispatch(view.state.tr.setSelection(text));
}

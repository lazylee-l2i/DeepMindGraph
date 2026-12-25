# DeepMindGraph implementation plan

## Confirmed interaction defaults

- The root cannot be deleted; `Delete`, `Alt+-`, and `Shift+Delete` on the root are no-ops.
- A sibling of the root is not allowed because the document has exactly one root. `Ctrl+Right` on the root is a no-op.
- `Ctrl+Right` on any other node inserts an empty sibling immediately after it and selects the new node.
- `Alt++` inserts an empty child at the end of the selected node's children and leaves selection on the parent, including on repeated presses.
- Deleting a node selects its former parent. If the deleted node is the final child, the parent remains selected. Subtree deletion follows the same selection rule.
- Enter/F2 starts inline name editing; Enter commits, Escape cancels. Typing while not editing does not replace a node name. New nodes are intentionally blank.
- Keyboard handlers ignore editable inputs and textareas except the editor's explicit Enter/Escape handling. Support `+`/`=` with Alt and `-`/`_` with Alt to account for shifted keyboard layouts.

## Implementation order

1. **Document model and local persistence**: represent nodes by stable IDs, parent ID, ordered children, label, color, and size. Enforce one root. Load/save the complete document in `localStorage`, with a usable starter map and safe recovery from invalid stored data.
2. **Single edit/action layer**: implement create child, create sibling, promote children on single-node delete, subtree delete, depth sort, label/style updates, and undo. Snapshot document state once per user action; cap history at 30. Undo restores structure, ordering, labels, and styles as one operation.
3. **Views**: render the same model in graph and top-down outline modes. Selection, focus, and edits stay synchronized across view changes. Use actual rendered node centers for directional navigation: candidates must be in the indicated screen-coordinate half-plane, ranked by axis deviation plus distance; no candidate keeps selection.
4. **Keyboard and controls**: wire the required shortcuts, view switch, design panel toggle, undo, inline rename, and accessible visible controls. Avoid browser defaults for handled shortcuts.
5. **Export**: export the whole rendered map as SVG/image (SVG download is the dependency-free image format) and generate Mermaid text from the model, preserving hierarchy and escaping labels.
6. **Local delivery**: serve the static ES modules with a small Node local server and document the run command and shortcuts in the UI/README.

## Acceptance and QA cases

- **Creation**: select a node; press Alt++ twice. Two blank children appear under that same node and selection stays on the parent. Press Ctrl+Right on one child; an empty sibling appears directly after it and is selected. Verify root Ctrl+Right is a no-op.
- **Directional focus**: position nodes in all four directions and at diagonal offsets; each Alt+arrow chooses the closest eligible candidate using both axis deviation and distance. With no node in the requested half-plane, selection does not change. Repeat in both views after layout settles.
- **Single-node delete**: delete a middle node with multiple ordered children; its children take its exact former position under the parent in order, and selection moves to the parent. Undo restores the original tree and selection-relevant structure in one step.
- **Subtree delete**: Shift+Delete removes selected node and all descendants in one action. One Ctrl+Z restores the entire subtree. Root deletion remains a no-op.
- **Undo/history**: undo child/sibling creation, single delete, subtree delete, sort, rename, and style changes. After more than 30 edits, the newest 30 remain undoable. No-op key actions should not create history entries.
- **Views/export/persistence**: switch graph/outline and confirm same IDs, labels, order, and selection. Toggle design panel with Alt+D; change color/size and confirm both views update. Export SVG and Mermaid for the whole map and verify labels are escaped. Reload and confirm localStorage restores the map and styles.
- **Keyboard editing**: F2/Enter begins rename; Enter commits; Escape restores the prior label. Verify shortcuts do not trigger while typing in unrelated form controls.

## Completion gate

Manually exercise the keyboard cases above in the local browser. Confirm no console errors, persistence across reload, SVG download opens, and Mermaid output reflects the current tree. Report any unmet acceptance case before requesting PM approval; present the running result and concise change summary for that approval.

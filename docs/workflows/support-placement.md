# Support Placement Workflow

DragonFruit support authoring is modifier-key aware and target-driven.

## Core placement logic

Support type is determined by:

1. Modifier keys currently held.
2. The first valid clicked target (model or support shaft).

## Recommended user workflow

1. Place foundational trunks for major overhangs.
2. Add branches to reduce extra roots and material.
3. Use braces/kickstands where lateral stability is needed.
4. Validate support angles and warnings before finalizing.

## Supports below the build plate

A trunk whose contact cone or socket joint extends below Z=0 is shown as an
invalid red preview with **Cannot Place Support** feedback. An ordinary click
does not add it, with or without grid snapping. The slicer does not automatically
shorten the cone or move the support to hide the problem. Adjust the cone length
or model height until the support clears the plate. As with other invalid
placements, the existing explicit force-place override remains available.

To check this case, raise a model 5 mm, set the contact-cone length to 6 mm, and
hover beneath a near-horizontal underside. The below-plate preview must be
invalid and an ordinary click must leave the support count unchanged. Repeat
with grid mode on and off; reducing the cone length enough to clear the plate
must restore valid placement.


## Moving a placed trunk

Select the trunk, then press and drag its tip — the cone, ball or disk at the
model end. The trunk follows the pointer as a placement preview and is placed
afresh where you release, with its symmetry copies, as one undo step. Dragging
the shaft or root does nothing, and a plain click on the tip selects the tip for
the tip-only adjust instead.

- **The trunk keeps its own settings.** It is placed with the tip, shaft, root
  and flare sizes it had, not the ones currently set for new supports.
- **Braces on the trunk are removed.** A brace spans two shafts, and the moved
  shaft is routed afresh. A toast says how many went; run Auto Brace to rebuild
  them. Undo brings the trunk and its braces back.
- **A trunk with a branch, leaf or kickstand attached does not move.** Those
  hold contacts of their own, so a toast asks you to remove them first.
- **Only trunks move this way.** A release where nothing can be placed puts the
  trunk back.

## Hotkey families (summary)

- **No modifier**: default trunk/root placement.
- **Alt**: branch/brace family (first-click dependent).
- **Ctrl**: kickstand family.
- **Ctrl+Alt**: leaf family (highest precedence).

For the full matrix, see [Hotkeys](../reference/hotkeys.md).

## Interaction precedence

During editing, higher-priority tools suppress lower-priority interactions:

1. Explicit gizmos (joint/knot/bezier)
2. Placement tools
3. Support hover/selection
4. Canvas/model fallback

## Tips for stable results

- Prefer cleaner trunk anchors before dense branching.
- In crowded scenes, verify the intended snapped shaft before clicking.
- Re-run a quick visual inspection after major joint edits.

## Related workflows

- [Model Preparation](./model-preparation.md)
- [Island Analysis Workflow](./island-analysis-workflow.md)
- [Raft and Export](./raft-and-export.md)

![Support placement placeholder](../assets/placeholders/support-placement-flow.png)

> Screenshot placeholder: branch placement sequence with snapped shaft target and preview.

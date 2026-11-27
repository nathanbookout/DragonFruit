# Model Preparation Workflow

Model preparation sets up reliable geometry and orientation before supports.

## Recommended sequence

1. Import model.
2. Inspect scale and orientation.
3. Rotate for printability and drainage strategy.
4. Apply lift/position policy to clear the build plate.
5. [Optional] Hollow the model and add hole punches for drainage.
6. Verify bounding behavior and placement.

## Practical checks

- Overhang-heavy regions are accessible for support contact.
- Critical details are not aimed directly into peel-heavy failure zones.
- Model is not unintentionally intersecting the plate.
- Hollow shell thickness meets minimum print requirements.

## Multi-model notes

When multiple models are loaded:

- Confirm the intended active model before transforms.
- Re-check support ownership after model selection changes.
- Transforms and **Repair** apply to every selected model; see
  [Transform and Positioning](./transform-and-positioning.md#several-models-at-once).

## Reloading a model from its file

When you change a model outside DragonFruit after you have already placed and
supported it, save it over the same file, then right-click the model and choose
**Reload from File**. DragonFruit reads the file again and swaps the new mesh
in. It works on every selected model, and one undo puts all of them back.

What the model keeps:

- its rotation, scale, plate, name, colour and material
- its supports, which stay exactly where they stand
- its position: the parts of the mesh you did not change stay where they were,
  so the supports on them still touch

What it does not keep:

- **Hollowing and holes.** They were cut into the old mesh and are removed with
  it. Apply them again after the reload.
- **Repairs made in DragonFruit.** The file goes through the same loading as an
  import, including **Auto-Repair** when it is on in **Settings** > **General**.
- **Supports on parts you changed.** A support whose tip was on a surface you
  moved or removed is left standing where it was. Check them in Support mode.

How the position is worked out:

- If the new mesh has the same overall size, the model does not move at all,
  even when the file was exported at a different origin.
- If the size changed, the file's own coordinates decide which side grew, so
  the unchanged side stays put.
- A model with no supports also keeps its lowest point at the same height, so
  one resting on the plate still rests on it.

**Reload from File** is greyed out when DragonFruit has no mesh file on record
for the model: it came out of a Lychee or ChiTuBox scene or a `.zip`, or it is a
piece made by cutting another model. A model in a `.voxl` scene you opened can
still be reloaded while its STL, OBJ or 3MF is where it was imported from. See
[Opening and saving](../troubleshooting/opening-and-saving.md) when a reload
fails.

## Related workflows

- [Hollowing and Hole Punch](./hollowing.md)
- [Transform and Positioning](./transform-and-positioning.md)
- [Arrange Models](./arrange-models.md)
- [Duplicate Models](./duplicate-models.md)

![Model prep placeholder](../assets/placeholders/model-preparation.png)

> Screenshot placeholder: model transform controls in use with before/after orientation.

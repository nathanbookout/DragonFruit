/**
 * Reload from File: which models can be read again, and where a model stands
 * once its mesh has been replaced by the file's current contents.
 *
 * A model is drawn about its mesh's bounding-box centre, and supports are kept
 * in world space apart from it. So when the reloaded mesh has a different box,
 * the transform's position has to move for the parts of the mesh that did not
 * change to stay where they were — which is what keeps supports on them.
 */

import type { GeometryWithBounds } from '@/hooks/useStlGeometry';
import { computePreciseModelWorldBounds, type TransformLike } from '@/utils/modelBounds';
import { quaternionFromGlobalEuler } from '@/utils/rotation';

type ReloadGeometry = Pick<GeometryWithBounds, 'geometry' | 'bbox' | 'center' | 'size'>;

const RELOADABLE_EXTENSIONS = ['.stl', '.obj', '.3mf'] as const;

/** A size difference below this is the same mesh extent, re-exported. */
const SAME_EXTENT_TOLERANCE_MM = 1e-3;

/**
 * The mesh file a model can be reloaded from, or null.
 *
 * A model built from a scene container (a `.voxl`, a plugin's scene format)
 * may carry that container's path; only a mesh file can be read back over one
 * model.
 */
export function reloadableSourcePath(sourcePath: string | null | undefined): string | null {
  const path = sourcePath?.trim();
  if (!path) return null;
  const lower = path.toLowerCase();
  return RELOADABLE_EXTENSIONS.some((extension) => lower.endsWith(extension)) ? path : null;
}

/** The file name at the end of a path, for either separator. */
export function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/**
 * The transform a model takes when `after` replaces `before`. Rotation and
 * scale are kept; only the position can change.
 *
 * - Same extents: the pivot stays put, so a re-export that only moved the mesh
 *   in its own file (a different origin) changes nothing on the plate.
 * - Different extents, boxes still over each other: the file's coordinates
 *   decide, so the side that grew grows and the rest does not move.
 * - Different extents, boxes apart: there is no shared frame to trust, and the
 *   new mesh is centred where the old one was.
 *
 * A model with no supports also keeps its lowest point at the height it was,
 * so one resting on the plate still rests on it. A supported model is left
 * exactly where the rules above put it: its supports are fixed in the world.
 */
export function transformAfterReload(
  transform: TransformLike,
  before: ReloadGeometry,
  after: ReloadGeometry,
  options: { hasSupports: boolean },
): TransformLike {
  const next: TransformLike = {
    position: transform.position.clone(),
    rotation: transform.rotation.clone(),
    scale: transform.scale.clone(),
  };

  const sameExtents = Math.abs(after.size.x - before.size.x) <= SAME_EXTENT_TOLERANCE_MM
    && Math.abs(after.size.y - before.size.y) <= SAME_EXTENT_TOLERANCE_MM
    && Math.abs(after.size.z - before.size.z) <= SAME_EXTENT_TOLERANCE_MM;
  const sharedFrame = !sameExtents
    && before.bbox.containsPoint(after.center)
    && after.bbox.containsPoint(before.center);

  if (sharedFrame) {
    // world(v) = position + R * (scale * (v - centre)), so holding world(v)
    // still for every v moves the position by the centre's own displacement.
    const pivotShift = after.center.clone().sub(before.center)
      .multiply(transform.scale)
      .applyQuaternion(quaternionFromGlobalEuler(transform.rotation));
    next.position.add(pivotShift);
  }

  if (!options.hasSupports) {
    const lowestBefore = computePreciseModelWorldBounds(before, transform).min.z;
    const lowestAfter = computePreciseModelWorldBounds(after, next).min.z;
    if (Number.isFinite(lowestBefore) && Number.isFinite(lowestAfter)) {
      next.position.z += lowestBefore - lowestAfter;
    }
  }

  return next;
}

import * as THREE from 'three';
import type { Vec3 } from '../../types';

/**
 * How far a contact's flat nib must sink into the model for its whole footprint
 * to meet the surface.
 *
 * The nib is a flat-faced cylinder set tangent to the surface at the contact
 * point. On a convex curve tighter than the contact diameter only its centre
 * touches: the surface falls away under the rim and leaves a gap, in the
 * viewport and in the print. The fit depth is the deepest such gap under the
 * footprint, and every nib builder sinks by at least that much.
 *
 * Measured with rays cast into the model along the surface normal, from two
 * rings of the footprint (the rim and half way in). The rays start above the
 * tangent plane, so a surface that rises to meet the nib (a concave seat) reads
 * as no gap.
 *
 * - A ray that hits nothing is ignored, not counted as a gap: the surface ended
 *   there (the nib overhangs an edge), and sinking deeper would only run the nib
 *   down the side of the wall.
 * - The depth is capped at the contact radius: a surface curving away faster
 *   than a ball of the nib's own size cannot be followed, only swallowed.
 */

const RING_DIRECTIONS = 8;
const RING_RADIUS_FRACTIONS = [1, 0.5] as const;
/** Tolerance on the cap, so a gap of exactly the cap is a hit, not a miss. */
const RAY_FAR_EPS_MM = 1e-4;
/** Depths are stored to the micron; anything smaller is no fit depth at all. */
const FIT_DEPTH_STEP_MM = 0.001;

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const WORLD_RIGHT = new THREE.Vector3(1, 0, 0);

const raycaster = new THREE.Raycaster();
(raycaster as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
const normal = new THREE.Vector3();
const direction = new THREE.Vector3();
const tangentU = new THREE.Vector3();
const tangentV = new THREE.Vector3();
const origin = new THREE.Vector3();
const hits: THREE.Intersection[] = [];

/**
 * The fit depth for a contact at `pos` whose nib has radius `contactRadiusMm`,
 * in millimetres, rounded to the micron. `surfaceNormal` points out of the
 * model. `mesh` must carry the model's world matrix; a geometry with a bounds
 * tree is raycast through it.
 */
export function measureContactFitDepthMm(
    mesh: THREE.Mesh,
    pos: Vec3,
    surfaceNormal: Vec3,
    contactRadiusMm: number,
): number {
    if (!(contactRadiusMm > 0)) return 0;
    normal.set(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z);
    if (!(normal.lengthSq() > 1e-8)) return 0;
    normal.normalize();
    direction.copy(normal).negate();

    const arbitrary = Math.abs(normal.dot(WORLD_UP)) > 0.9 ? WORLD_RIGHT : WORLD_UP;
    tangentU.crossVectors(normal, arbitrary).normalize();
    tangentV.crossVectors(normal, tangentU);

    const lift = contactRadiusMm;
    const cap = contactRadiusMm;
    raycaster.near = 0;
    raycaster.far = lift + cap + RAY_FAR_EPS_MM;

    let depth = 0;
    for (const fraction of RING_RADIUS_FRACTIONS) {
        const radius = contactRadiusMm * fraction;
        for (let i = 0; i < RING_DIRECTIONS; i += 1) {
            const angle = (i / RING_DIRECTIONS) * Math.PI * 2;
            const u = Math.cos(angle) * radius;
            const v = Math.sin(angle) * radius;
            origin.set(
                pos.x + normal.x * lift + tangentU.x * u + tangentV.x * v,
                pos.y + normal.y * lift + tangentU.y * u + tangentV.y * v,
                pos.z + normal.z * lift + tangentU.z * u + tangentV.z * v,
            );
            raycaster.set(origin, direction);
            hits.length = 0;
            raycaster.intersectObject(mesh, false, hits);
            if (hits.length === 0) continue;
            let nearest = hits[0].distance;
            for (let h = 1; h < hits.length; h += 1) nearest = Math.min(nearest, hits[h].distance);
            depth = Math.max(depth, Math.min(cap, nearest - lift));
        }
    }

    return Math.round(depth / FIT_DEPTH_STEP_MM) * FIT_DEPTH_STEP_MM;
}

/** The depth a nib is sunk by: the profile's own embed depth or the fit depth, whichever is deeper. */
export function resolveNibDepthMm(penetrationMm: number, fitDepthMm: number | undefined): number {
    return Math.max(penetrationMm, fitDepthMm ?? 0);
}

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { initializeBVH } from '../../utils/bvh';
import { registerMeshForAutoBrace, unregisterMeshForAutoBrace } from '../autoBracing/meshGeometryStore';
import { measureContactFitDepthMm, resolveNibDepthMm } from '../SupportPrimitives/ContactDisk/contactFitDepth';
import type { ContactCone } from '../SupportPrimitives/ContactCone/types';
import { addSupportEntity, getSnapshot, resetStore } from '../state';
import { updateSupportEntity } from '../supportTypeRegistry';

/**
 * A contact's nib is a flat face tangent to the model, so on a convex curve
 * only its centre touches. The fit depth is how far it must sink for the whole
 * footprint to meet the surface; these hold the measurement and the store pass
 * that stamps it on every contact a write touches.
 */

initializeBVH();

function meshOf(geometry: THREE.BufferGeometry, matrix = new THREE.Matrix4()): THREE.Mesh {
    geometry.computeBoundsTree();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(matrix);
    mesh.matrixWorld.copy(matrix);
    return mesh;
}

const UP = { x: 0, y: 0, z: 1 };
/** A sphere fine enough that its facets sit within a few microns of the true surface. */
const sphere = (radius: number) => new THREE.SphereGeometry(radius, 256, 128);

test('a flat face needs no fit depth', () => {
    const box = meshOf(new THREE.BoxGeometry(10, 10, 2));
    assert.equal(measureContactFitDepthMm(box, { x: 0, y: 0, z: 1 }, UP, 0.5), 0);
});

test('a convex curve sinks the nib by the gap under its rim', () => {
    // Sphere of radius 1, nib of radius 0.5 on its pole: the rim hangs
    // 1 - sqrt(1 - 0.25) = 0.134 mm above the surface.
    const ball = meshOf(sphere(1));
    const depth = measureContactFitDepthMm(ball, { x: 0, y: 0, z: 1 }, UP, 0.5);
    assert.ok(Math.abs(depth - 0.134) < 0.005, `expected ~0.134, got ${depth}`);
});

test('the measurement follows the model transform', () => {
    // The same ball scaled x2 and moved: radius 2, so the gap is 2 - sqrt(4 - 0.25) = 0.064 mm.
    const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(5, -3, 7),
        new THREE.Quaternion(),
        new THREE.Vector3(2, 2, 2),
    );
    const ball = meshOf(sphere(1), matrix);
    const depth = measureContactFitDepthMm(ball, { x: 5, y: -3, z: 9 }, UP, 0.5);
    assert.ok(Math.abs(depth - 0.064) < 0.005, `expected ~0.064, got ${depth}`);
});

test('the depth is capped at the contact radius', () => {
    // On a 90 degree edge with the normal bisecting it, the faces fall away at
    // 45 degrees: the gap at the rim equals the radius, which is the cap. A
    // sharper edge falls away faster and must not sink the nib any deeper.
    const s = Math.SQRT1_2;
    const box = meshOf(new THREE.BoxGeometry(10, 10, 10));
    const onEdge = measureContactFitDepthMm(box, { x: 5, y: 0, z: 5 }, { x: s, y: 0, z: s }, 0.5);
    assert.ok(Math.abs(onEdge - 0.5) < 0.002, `expected 0.5, got ${onEdge}`);

    const blade = meshOf(new THREE.BoxGeometry(0.2, 10, 10));
    const onBlade = measureContactFitDepthMm(blade, { x: 0.1, y: 0, z: 5 }, { x: s, y: 0, z: s }, 0.5);
    assert.ok(onBlade <= 0.5, `capped at the radius, got ${onBlade}`);
});

test('a nib overhanging an edge of a flat face is not sunk', () => {
    // 0.1 mm from the edge of a flat top: the rays past the edge find no
    // surface. Sinking for them would run the nib down the side wall.
    const box = meshOf(new THREE.BoxGeometry(10, 10, 2));
    assert.equal(measureContactFitDepthMm(box, { x: 4.9, y: 0, z: 1 }, UP, 0.5), 0);
});

test('a feature narrower than the nib is fitted from the inner ring', () => {
    // Ball of radius 0.3 under a nib of radius 0.5: every rim ray misses, the
    // half-radius ring lands at 0.3 - sqrt(0.09 - 0.0625) = 0.134 mm.
    const ball = meshOf(sphere(0.3));
    const depth = measureContactFitDepthMm(ball, { x: 0, y: 0, z: 0.3 }, UP, 0.5);
    assert.ok(Math.abs(depth - 0.134) < 0.005, `expected ~0.134, got ${depth}`);
});

test('a concave seat needs no fit depth', () => {
    // Inside a hollow ball the surface rises to meet the rim instead of falling away.
    const shell = meshOf(sphere(1));
    assert.equal(measureContactFitDepthMm(shell, { x: 0, y: 0, z: -1 }, UP, 0.5), 0);
});

test('the nib sinks by the deeper of its embed depth and its fit depth', () => {
    assert.equal(resolveNibDepthMm(0.05, undefined), 0.05);
    assert.equal(resolveNibDepthMm(0.05, 0.2), 0.2);
    assert.equal(resolveNibDepthMm(0.3, 0.2), 0.3);
});

function coneAt(pos: { x: number; y: number; z: number }, contactDiameterMm = 1): ContactCone {
    return {
        id: 'cone',
        pos,
        normal: UP,
        surfaceNormal: UP,
        profile: {
            type: 'disk',
            contactDiameterMm,
            bodyDiameterMm: 1.5,
            lengthMm: 2.5,
            penetrationMm: 0,
            diskThicknessMm: 0.1,
            maxStandoffMm: 0.25,
            standoffAngleThreshold: Math.PI / 4,
        },
    };
}

const storedCone = (id: string) =>
    (getSnapshot().trunks[id] as unknown as { contactCone: ContactCone }).contactCone;

test('the store stamps the fit depth on a contact it writes', () => {
    resetStore();
    const geometry = sphere(1);
    geometry.computeBoundsTree();
    registerMeshForAutoBrace('ball', geometry, new THREE.Matrix4());
    try {
        addSupportEntity('trunk', { id: 't1', modelId: 'ball', contactCone: coneAt({ x: 0, y: 0, z: 1 }) });
        const placed = storedCone('t1');
        assert.ok(Math.abs((placed.fitDepthMm ?? 0) - 0.134) < 0.005, `placed: ${placed.fitDepthMm}`);

        // An update that leaves the contact alone keeps the very same object.
        const before = getSnapshot().trunks.t1;
        updateSupportEntity('trunk', { ...before, segments: [] });
        assert.equal(storedCone('t1'), placed);

        // A narrower nib on the same spot is measured again: 1 - sqrt(1 - 0.04) = 0.020 mm.
        updateSupportEntity('trunk', { ...before, contactCone: { ...placed, profile: { ...placed.profile, contactDiameterMm: 0.4 } } });
        const narrowed = storedCone('t1');
        assert.ok(Math.abs((narrowed.fitDepthMm ?? 0) - 0.02) < 0.005, `narrowed: ${narrowed.fitDepthMm}`);
    } finally {
        unregisterMeshForAutoBrace('ball');
        resetStore();
    }
});

test('a contact on a flat face carries no fit depth, and neither does one with no mesh', () => {
    resetStore();
    const geometry = new THREE.BoxGeometry(10, 10, 2);
    geometry.computeBoundsTree();
    registerMeshForAutoBrace('slab', geometry, new THREE.Matrix4());
    try {
        addSupportEntity('trunk', { id: 'flat', modelId: 'slab', contactCone: coneAt({ x: 0, y: 0, z: 1 }) });
        assert.equal('fitDepthMm' in storedCone('flat'), false);

        const loaded = { ...coneAt({ x: 0, y: 0, z: 1 }), fitDepthMm: 0.25 };
        addSupportEntity('trunk', { id: 'unmeasured', modelId: 'not-registered', contactCone: loaded });
        assert.equal(storedCone('unmeasured').fitDepthMm, 0.25);
    } finally {
        unregisterMeshForAutoBrace('slab');
        resetStore();
    }
});

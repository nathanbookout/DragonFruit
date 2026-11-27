import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import {
  fileNameFromPath,
  reloadableSourcePath,
  transformAfterReload,
} from '@/features/scene/reloadFromFile';
import { quaternionFromGlobalEuler } from '@/utils/rotation';

type Transform = { position: THREE.Vector3; rotation: THREE.Euler; scale: THREE.Vector3 };

/** An axis-aligned box mesh spanning `min`..`max` in file coordinates. */
function boxGeometry(min: [number, number, number], max: [number, number, number]) {
  const size = new THREE.Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const center = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z).toNonIndexed();
  geometry.translate(center.x, center.y, center.z);
  return {
    geometry,
    bbox: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)),
    center,
    size,
  };
}

/** Where a file-space point is drawn: position + R * (scale * (v - centre)). */
function worldPoint(point: [number, number, number], center: THREE.Vector3, transform: Transform): THREE.Vector3 {
  return new THREE.Vector3(...point)
    .sub(center)
    .multiply(transform.scale)
    .applyQuaternion(quaternionFromGlobalEuler(transform.rotation))
    .add(transform.position);
}

function assertClose(actual: THREE.Vector3, expected: THREE.Vector3, message: string) {
  assert.ok(actual.distanceTo(expected) < 1e-6, `${message}: got ${actual.toArray()}, expected ${expected.toArray()}`);
}

const tilted = (): Transform => ({
  position: new THREE.Vector3(40, 25, 18),
  rotation: new THREE.Euler(0.4, -0.3, 1.1),
  scale: new THREE.Vector3(1.5, 1.5, 2),
});

test('only mesh files can be reloaded', () => {
  assert.equal(reloadableSourcePath('/models/part.STL'), '/models/part.STL');
  assert.equal(reloadableSourcePath('  C:\\models\\part.3mf '), 'C:\\models\\part.3mf');
  assert.equal(reloadableSourcePath('/models/part.obj'), '/models/part.obj');
  assert.equal(reloadableSourcePath('/scenes/plate.voxl'), null);
  assert.equal(reloadableSourcePath('   '), null);
  assert.equal(reloadableSourcePath(null), null);
  assert.equal(reloadableSourcePath(undefined), null);
});

test('the file name is taken from either path style', () => {
  assert.equal(fileNameFromPath('/models/part.stl'), 'part.stl');
  assert.equal(fileNameFromPath('C:\\models\\part.stl'), 'part.stl');
  assert.equal(fileNameFromPath('part.stl'), 'part.stl');
});

test('a mesh that grew keeps its unchanged parts where they were', () => {
  const before = boxGeometry([0, 0, 0], [10, 10, 10]);
  // The top was extended by 6 mm; everything below z = 10 is the same mesh.
  const after = boxGeometry([0, 0, 0], [10, 10, 16]);
  const transform = tilted();

  const next = transformAfterReload(transform, before, after, { hasSupports: true });

  for (const corner of [[0, 0, 0], [10, 0, 0], [10, 10, 10], [3, 7, 5]] as Array<[number, number, number]>) {
    assertClose(
      worldPoint(corner, after.center, next),
      worldPoint(corner, before.center, transform),
      `corner ${corner.join(',')}`,
    );
  }
  assert.deepEqual(next.rotation.toArray(), transform.rotation.toArray());
  assert.deepEqual(next.scale.toArray(), transform.scale.toArray());
});

test('a re-export at another origin with the same extents does not move the model', () => {
  const before = boxGeometry([0, 0, 0], [10, 10, 10]);
  const after = boxGeometry([3, -2, 1], [13, 8, 11]);
  const transform = tilted();

  const next = transformAfterReload(transform, before, after, { hasSupports: true });

  assertClose(next.position, transform.position, 'position');
});

test('a mesh that moved away and changed size is centred where the old one was', () => {
  const before = boxGeometry([0, 0, 0], [10, 10, 10]);
  const after = boxGeometry([500, 500, 0], [520, 510, 10]);
  const transform = tilted();

  const next = transformAfterReload(transform, before, after, { hasSupports: true });

  assertClose(next.position, transform.position, 'position');
});

test('an unsupported model keeps its lowest point at the same height', () => {
  const before = boxGeometry([0, 0, 0], [10, 10, 10]);
  // Grew 4 mm downwards in the file: held in file coordinates it would sink into the plate.
  const after = boxGeometry([0, 0, -4], [10, 10, 10]);
  const resting: Transform = {
    position: new THREE.Vector3(60, 40, 5),
    rotation: new THREE.Euler(0, 0, 0.7),
    scale: new THREE.Vector3(1, 1, 1),
  };

  const supported = transformAfterReload(resting, before, after, { hasSupports: true });
  assert.ok(Math.abs(worldPoint([0, 0, -4], after.center, supported).z - (-4)) < 1e-6);

  const unsupported = transformAfterReload(resting, before, after, { hasSupports: false });
  assert.ok(Math.abs(worldPoint([0, 0, -4], after.center, unsupported).z) < 1e-6, 'the new bottom rests on the plate');
  // Only the height was corrected: the model did not slide on the plate.
  assertClose(
    worldPoint([0, 0, 10], after.center, unsupported).setZ(0),
    worldPoint([0, 0, 10], before.center, resting).setZ(0),
    'plate position',
  );
});

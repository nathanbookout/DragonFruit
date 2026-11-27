import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import test from 'node:test';
import { useEffect } from 'react';
import { clearHistory, getUndoCount, redo, undo } from '@/history/historyStore';
import { addRoot, getSnapshot } from '@/supports/state';
import { renderWithProviders, settle } from '@/utils/__tests__/helpers/renderDom';
import { useSceneCollectionManager } from '../useSceneCollectionManager';

type Scene = ReturnType<typeof useSceneCollectionManager>;
type Corner = [number, number, number];

/** An axis-aligned box as an OBJ, in the file's own coordinates. */
function boxObj(min: Corner, max: Corner): string {
  const corners: Corner[] = [
    [min[0], min[1], min[2]], [max[0], min[1], min[2]], [max[0], max[1], min[2]], [min[0], max[1], min[2]],
    [min[0], min[1], max[2]], [max[0], min[1], max[2]], [max[0], max[1], max[2]], [min[0], max[1], max[2]],
  ];
  const faces = [
    [1, 3, 2], [1, 4, 3], [5, 6, 7], [5, 7, 8], [1, 2, 6], [1, 6, 5],
    [4, 7, 3], [4, 8, 7], [1, 8, 4], [1, 5, 8], [2, 3, 7], [2, 7, 6],
  ];
  return [
    ...corners.map((corner) => `v ${corner.join(' ')}`),
    ...faces.map((face) => `f ${face.join(' ')}`),
    '',
  ].join('\n');
}

// The importer reads a file back through a `blob:` URL, which happy-dom's fetch
// refuses; the URL is Node's, so Node can resolve it.
const domFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const blob = url.startsWith('blob:') ? resolveObjectURL(url) : undefined;
  return blob ? new Response(await blob.arrayBuffer()) : domFetch(input, init);
}) as typeof fetch;

/**
 * The desktop shell's file commands, over an in-memory disk. Every other native
 * command fails, which is what sends the loaders to their renderer fallbacks.
 */
function mountDisk(disk: Map<string, string>): () => void {
  const read = (path: string) => {
    const contents = disk.get(path);
    if (contents === undefined) throw new Error(`no such file: ${path}`);
    return new TextEncoder().encode(contents);
  };
  Reflect.set(window, '__TAURI_INTERNALS__', {
    invoke: async (command: string, args?: { sourcePath?: string }) => {
      if (command === 'read_print_file_size') return read(args?.sourcePath ?? '').byteLength;
      if (command === 'read_print_file_bytes') return read(args?.sourcePath ?? '').buffer;
      throw new Error(`native command ${command} is not available in this test`);
    },
  });
  return () => {
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  };
}

async function mountScene() {
  const sceneRef: { current: Scene | null } = { current: null };
  function Probe() {
    const scene = useSceneCollectionManager();
    useEffect(() => {
      sceneRef.current = scene;
    });
    return null;
  }
  const tree = await renderWithProviders(<Probe />);
  const scene = () => {
    assert.ok(sceneRef.current, 'scene manager mounted');
    return sceneRef.current;
  };
  return { tree, scene };
}

async function waitFor(condition: () => boolean, label: string, timeoutMs = 10_000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) assert.fail(`timed out waiting for ${label}`);
    await settle(20);
  }
}

/** Imports `contents` as a file picked from `path`, the way the desktop picker hands it over. */
async function importFrom(scene: () => Scene, path: string, contents: string) {
  const before = scene().models.length;
  const file = new File([contents], path.split('/').pop() ?? path, { type: 'model/obj' });
  Reflect.set(file, 'filePath', path);
  await scene().loadFiles([file]);
  await waitFor(() => scene().models.length === before + 1, `${path} to load`);
  await settle(50);
  return scene().models[scene().models.length - 1];
}

/** Where a point of the file is drawn: the model's pivot is its mesh's bounding-box centre. */
function drawnAt(model: Scene['models'][number], point: Corner): Corner {
  const { position, scale } = model.transform;
  const { center } = model.geometry;
  // These tests leave the rotation at zero, so the pivot offset only scales.
  return [
    position.x + (point[0] - center.x) * scale.x,
    position.y + (point[1] - center.y) * scale.y,
    position.z + (point[2] - center.z) * scale.z,
  ];
}

function assertSamePlace(actual: Corner, expected: Corner, message: string) {
  actual.forEach((value, axis) => {
    assert.ok(Math.abs(value - expected[axis]) < 1e-4, `${message}: got ${actual}, expected ${expected}`);
  });
}

test('Reload from File swaps in the file as it is now and keeps the model in place', async (t) => {
  const disk = new Map<string, string>();
  const { tree, scene } = await mountScene();
  let unmountDisk = () => {};
  try {
    const original = await importFrom(scene, '/disk/part.obj', boxObj([0, 0, 0], [10, 10, 10]));
    const model = () => scene().models.find((candidate) => candidate.id === original.id)!;
    assert.equal(model().sourcePath, '/disk/part.obj');
    unmountDisk = mountDisk(disk);

    await t.test('a mesh that grew keeps its unchanged corner, as one undo step', async () => {
      const cornerBefore = drawnAt(model(), [0, 0, 0]);
      const transformBefore = model().transform;
      disk.set('/disk/part.obj', boxObj([0, 0, 0], [10, 10, 16]));
      clearHistory();

      assert.equal(await scene().reloadModelsFromFile([original.id]), true);
      await settle(50);

      assert.equal(getUndoCount(), 1);
      assert.equal(model().geometry.size.z, 16);
      assert.equal(model().polygonCount, 12);
      assertSamePlace(drawnAt(model(), [0, 0, 0]), cornerBefore, 'the corner that did not change');
      assert.deepEqual(model().transform.rotation.toArray(), transformBefore.rotation.toArray());
      assert.deepEqual(model().transform.scale.toArray(), transformBefore.scale.toArray());

      undo();
      await settle(20);
      assert.equal(model().geometry.size.z, 10, 'undo brings the old mesh back');
      assertSamePlace(drawnAt(model(), [0, 0, 0]), cornerBefore, 'the corner after undo');
      redo();
      await settle(20);
      assert.equal(model().geometry.size.z, 16, 'redo reloads it');
      assertSamePlace(drawnAt(model(), [0, 0, 0]), cornerBefore, 'the corner after redo');
    });

    await t.test('supports stay where they stand and the mesh stays under them', async () => {
      addRoot({
        id: 'reload-root',
        modelId: original.id,
        transform: { pos: { x: 3, y: 4, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, scale: { x: 1, y: 1, z: 1 } },
        diameter: 3,
        diskHeight: 1,
        coneHeight: 2,
      } as never);
      const rootBefore = { ...getSnapshot().roots['reload-root'].transform.pos };
      const cornerBefore = drawnAt(model(), [10, 10, 16]);
      // Grew downwards: a supported model is held in the file's coordinates, not re-seated.
      disk.set('/disk/part.obj', boxObj([0, 0, -4], [10, 10, 16]));

      assert.equal(await scene().reloadModelsFromFile([original.id]), true);
      await settle(50);

      assert.equal(model().geometry.size.z, 20);
      assertSamePlace(drawnAt(model(), [10, 10, 16]), cornerBefore, 'the corner that did not change');
      assert.deepEqual(getSnapshot().roots['reload-root'].transform.pos, rootBefore);
    });

    await t.test('a file that is gone leaves the model alone', async () => {
      const geometryBefore = model().geometry;
      disk.delete('/disk/part.obj');
      clearHistory();

      assert.equal(await scene().reloadModelsFromFile([original.id]), false);
      await settle(20);

      assert.equal(model().geometry, geometryBefore);
      assert.equal(getUndoCount(), 0);
      assert.equal(scene().sceneImportReport?.tone, 'error');
    });

    await t.test('two models from one file are reloaded together', async () => {
      disk.set('/disk/pair.obj', boxObj([0, 0, 0], [4, 4, 4]));
      const first = await importFrom(scene, '/disk/pair.obj', boxObj([0, 0, 0], [4, 4, 4]));
      const second = await importFrom(scene, '/disk/pair.obj', boxObj([0, 0, 0], [4, 4, 4]));
      const sizeX = (id: string) => scene().models.find((candidate) => candidate.id === id)!.geometry.size.x;
      disk.set('/disk/pair.obj', boxObj([0, 0, 0], [6, 4, 4]));
      clearHistory();

      assert.equal(await scene().reloadModelsFromFile([first.id, second.id]), true);
      await settle(50);

      assert.equal(getUndoCount(), 1);
      assert.deepEqual([sizeX(first.id), sizeX(second.id)], [6, 6]);
      undo();
      await settle(20);
      assert.deepEqual([sizeX(first.id), sizeX(second.id)], [4, 4]);
    });
  } finally {
    unmountDisk();
    await tree.unmount();
  }
});

test('a model with no file of its own cannot be reloaded', async () => {
  const { tree, scene } = await mountScene();
  try {
    const before = scene().models.length;
    await scene().loadFiles([new File([boxObj([0, 0, 0], [5, 5, 5])], 'dropped.obj', { type: 'model/obj' })]);
    await waitFor(() => scene().models.length === before + 1, 'the dropped file to load');
    const dropped = scene().models[scene().models.length - 1];
    clearHistory();

    assert.equal(await scene().reloadModelsFromFile([dropped.id]), false);
    await settle(20);

    assert.equal(getUndoCount(), 0);
    assert.equal(scene().sceneImportReport?.tone, 'warning');
  } finally {
    await tree.unmount();
  }
});

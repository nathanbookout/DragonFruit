import assert from 'node:assert/strict';
import test from 'node:test';

import { liftLosses } from '../wholeSupportMove';
import { SUPPORT_COLLECTION_KEYS } from '../../supportTypeRegistry';
import { keyOf } from '../../__tests__/helpers/typeCollections';
import type { SupportState } from '../../types';

const seg = (id: string) => ({
    id,
    diameter: 1,
    bottomJoint: { id: `${id}-bj`, pos: { x: 0, y: 0, z: 0 }, diameter: 1 },
    topJoint: { id: `${id}-tj`, pos: { x: 0, y: 0, z: 4 }, diameter: 1 },
});

function build(parts: Partial<Record<string, Record<string, unknown>>>): SupportState {
    const state = {} as Record<string, Record<string, unknown>>;
    for (const key of SUPPORT_COLLECTION_KEYS) state[key] = {};
    return { ...state, ...parts } as unknown as SupportState;
}

const TRUNKS = keyOf('trunk');
const BRANCHES = keyOf('branch');

const trunk = {
    'trunk-0': { id: 'trunk-0', typeId: 'trunk', modelId: 'm', rootId: 'root-0', segments: [seg('seg-t0')] },
};
const roots = { 'root-0': { id: 'root-0', modelId: 'm' } };

const BRACES = keyOf('brace');

test('a lone trunk (with its root) loses nothing when lifted', () => {
    const state = build({ roots, [TRUNKS]: trunk });
    assert.deepEqual(liftLosses(state, ['trunk-0']), { braces: 0, blocked: false });
});

test('a trunk carrying a branch cannot be lifted without losing it', () => {
    const state = build({
        roots,
        [TRUNKS]: trunk,
        knots: { 'knot-0': { id: 'knot-0', parentShaftId: 'seg-t0' } },
        [BRANCHES]: {
            'branch-0': { id: 'branch-0', typeId: 'branch', modelId: 'm', parentKnotId: 'knot-0', segments: [seg('seg-b0')] },
        },
    });
    assert.equal(liftLosses(state, ['trunk-0']).blocked, true);
});

const bracedPair = () => build({
    roots: { ...roots, 'root-1': { id: 'root-1', modelId: 'm' } },
    [TRUNKS]: {
        ...trunk,
        'trunk-1': { id: 'trunk-1', typeId: 'trunk', modelId: 'm', rootId: 'root-1', segments: [seg('seg-t1')] },
    },
    knots: {
        'knot-a': { id: 'knot-a', parentShaftId: 'seg-t0' },
        'knot-b': { id: 'knot-b', parentShaftId: 'seg-t1' },
        'knot-spare': { id: 'knot-spare', parentShaftId: 'seg-t0' },
    },
    [BRACES]: {
        'brace-0': { id: 'brace-0', typeId: 'brace', modelId: 'm', startKnotId: 'knot-a', endKnotId: 'knot-b' },
    },
});

test('braces on a lifted trunk are counted as lost, not as a block', () => {
    // The brace, its knots and a knot nothing hangs from all go with the trunk;
    // only the brace is something the user placed.
    assert.deepEqual(liftLosses(bracedPair(), ['trunk-0']), { braces: 1, blocked: false });
});

test('a brace between two lifted trunks is counted once', () => {
    assert.deepEqual(liftLosses(bracedPair(), ['trunk-0', 'trunk-1']), { braces: 1, blocked: false });
});

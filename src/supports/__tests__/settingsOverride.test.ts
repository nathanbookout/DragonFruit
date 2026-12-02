import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { getSettings, setSettings, subscribeToSettings, withSettingsOverride } from '../Settings/state';
import { createDefaultSettings } from '../Settings/types';
import { buildTrunkData } from '../SupportTypes/Trunk/trunkBuilder';
import { resetKickstandsInState, resetStore } from '../state';
import { initializeBVH } from '@/utils/bvh';

/**
 * A moved support is placed afresh, and placement reads its sizes from the
 * settings store. The override lets it read the support's own settings for the
 * length of one call, without the user's settings ever changing.
 */

function userSettings() {
    const settings = createDefaultSettings();
    settings.grid.enabled = false;
    settings.tip.contactDiameterMm = 1;
    return settings;
}

test('the override stands in for the length of the call and no longer', () => {
    setSettings(userSettings());
    const own = getSettings();
    const stand = { ...own, tip: { ...own.tip, contactDiameterMm: 0.3 } };
    let notified = 0;
    const unsubscribe = subscribeToSettings(() => { notified += 1; });
    try {
        const seen = withSettingsOverride(stand, () => getSettings().tip.contactDiameterMm);
        assert.equal(seen, 0.3);
        assert.equal(getSettings(), own, 'the user settings are back, the same object');
        assert.equal(notified, 0, 'no subscriber saw the stand-in');

        assert.throws(() => withSettingsOverride(stand, () => { throw new Error('placement failed'); }));
        assert.equal(getSettings(), own, 'and back after a throw');
    } finally {
        unsubscribe();
    }
});

test('a trunk built under the override is sized by it, and says so in its settings code', () => {
    resetStore();
    resetKickstandsInState();
    initializeBVH();
    setSettings(userSettings());
    const own = getSettings();
    const stand = { ...own, tip: { ...own.tip, contactDiameterMm: 0.3 } };
    const request = {
        tipPos: new THREE.Vector3(0, 0, 40),
        tipNormal: new THREE.Vector3(0, 0, 1),
        modelId: 'model-a',
    };
    type Built = { contactCone: { profile: { contactDiameterMm: number } }; settingsCodeHex?: string };

    const moved = withSettingsOverride(stand, () => buildTrunkData(request)).trunk as unknown as Built;
    const fresh = buildTrunkData(request).trunk as unknown as Built;

    assert.equal(moved.contactCone.profile.contactDiameterMm, 0.3);
    assert.equal(fresh.contactCone.profile.contactDiameterMm, 1);
    assert.notEqual(moved.settingsCodeHex, fresh.settingsCodeHex);
});

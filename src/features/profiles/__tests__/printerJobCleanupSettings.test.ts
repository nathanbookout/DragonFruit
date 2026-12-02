import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addPrinterProfile,
  getProfileStoreSnapshot,
  removePrinterProfile,
  updatePrinterNetworkSettings,
} from '../profileStore';

/**
 * The stored-job limits live on a printer profile's network settings. They have
 * to survive the other writers of those settings (connecting, picking a device),
 * which pass only the fields they own.
 */
const network = (id: string) => getProfileStoreSnapshot().printerProfiles.find((entry) => entry.id === id)?.network;

test('the stored-job limits are kept per printer and survive other network updates', () => {
  const first = addPrinterProfile({ name: 'Cleanup A' });
  const second = addPrinterProfile({ name: 'Cleanup B' });
  try {
    updatePrinterNetworkSettings(first, { jobCleanup: { maxAgeDays: 30, maxJobs: 10 } });
    assert.deepEqual(network(first)?.jobCleanup, { maxAgeDays: 30, maxJobs: 10 });
    assert.equal(network(second)?.jobCleanup, undefined, 'the other printer is untouched');

    // Connecting writes the address and the discovery flag, nothing else.
    updatePrinterNetworkSettings(first, { discoveryEnabled: true, ipAddress: '192.168.1.252' });
    assert.equal(network(first)?.ipAddress, '192.168.1.252');
    assert.deepEqual(network(first)?.jobCleanup, { maxAgeDays: 30, maxJobs: 10 });

    // One limit cleared: the other stands.
    updatePrinterNetworkSettings(first, { jobCleanup: { maxAgeDays: null, maxJobs: 10 } });
    assert.deepEqual(network(first)?.jobCleanup, { maxAgeDays: null, maxJobs: 10 });

    // Both cleared: the setting is gone from the profile, not stored as two nulls.
    updatePrinterNetworkSettings(first, { jobCleanup: { maxAgeDays: null, maxJobs: null } });
    assert.equal('jobCleanup' in (network(first) ?? {}), false);
  } finally {
    removePrinterProfile(first);
    removePrinterProfile(second);
  }
});

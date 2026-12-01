import assert from 'node:assert/strict';
import test from 'node:test';

import { RAFT_SETTINGS_STORAGE_KEY, rememberRaftSettingsChange } from '../raftPreferences';

/**
 * A raft setting changed in the sidebar is remembered for the next session.
 * Only the changed keys are written: the live settings may be a scene's own.
 */

function withStorage(initial: Record<string, string>, run: (store: Map<string, string>) => void) {
  const store = new Map(Object.entries(initial));
  const globals = globalThis as { localStorage?: unknown };
  const previous = Object.getOwnPropertyDescriptor(globals, 'localStorage');
  Object.defineProperty(globals, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    },
  });
  try {
    run(store);
  } finally {
    if (previous) Object.defineProperty(globals, 'localStorage', previous);
    else delete globals.localStorage;
  }
}

const stored = (store: Map<string, string>) => JSON.parse(store.get(RAFT_SETTINGS_STORAGE_KEY) ?? 'null');

test('a change is remembered with nothing stored before', () => {
  withStorage({}, (store) => {
    rememberRaftSettingsChange({ wallEnabled: false });
    assert.deepEqual(stored(store), { wallEnabled: false });
  });
});

test('a change merges over what is stored and leaves the other keys alone', () => {
  withStorage({ [RAFT_SETTINGS_STORAGE_KEY]: JSON.stringify({ wallEnabled: false, modelFootprintMarginPct: 20 }) }, (store) => {
    rememberRaftSettingsChange({ footprintMode: 'supportsAndModel', raftAvoidsModel: false });
    assert.deepEqual(stored(store), {
      wallEnabled: false,
      modelFootprintMarginPct: 20,
      footprintMode: 'supportsAndModel',
      raftAvoidsModel: false,
    });
  });
});

test('an unreadable stored value is replaced rather than thrown on', () => {
  withStorage({ [RAFT_SETTINGS_STORAGE_KEY]: '[1, 2' }, (store) => {
    rememberRaftSettingsChange({ wallEnabled: false });
    assert.deepEqual(stored(store), { wallEnabled: false });
  });
});

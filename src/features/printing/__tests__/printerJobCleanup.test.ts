import assert from 'node:assert/strict';
import test from 'node:test';

import {
    canCleanUpPrinterJobs,
    parsePrinterJobs,
    planPrinterJobCleanup,
    printerJobStem,
    runPrinterJobCleanup,
    sanitizePrinterJobCleanupSettings,
    type PrinterJob,
    type PrinterJobLedger,
} from '../printerJobCleanup';

/**
 * A printer profile's stored-job limits: which jobs they take, which they
 * never take, and what happens when the printer cannot be read.
 */

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 2, 12);

const job = (name: string, plateId: number, lastModifiedEpochSec: number | null = null): PrinterJob => ({
    plateId,
    key: `/local//${name}`,
    name,
    lastModifiedEpochSec,
});

test('a limit is a whole number of 1 or more, and anything else switches it off', () => {
    assert.deepEqual(sanitizePrinterJobCleanupSettings({ maxAgeDays: '30', maxJobs: 12.4 }), { maxAgeDays: 30, maxJobs: 12 });
    assert.deepEqual(sanitizePrinterJobCleanupSettings({ maxAgeDays: '', maxJobs: 0 }), { maxAgeDays: null, maxJobs: null });
    assert.deepEqual(sanitizePrinterJobCleanupSettings({ maxAgeDays: 'soon', maxJobs: -3 }), { maxAgeDays: null, maxJobs: null });
    assert.deepEqual(sanitizePrinterJobCleanupSettings(undefined), { maxAgeDays: null, maxJobs: null });
});

test('two reports of one job share a stem', () => {
    assert.equal(printerJobStem('/local//Peck_-_final.ctb'), 'peck_-_final');
    assert.equal(printerJobStem('Peck_-_final'), 'peck_-_final');
    assert.equal(printerJobStem(null), '');
});

test('jobs older than the age limit go, counted from when each was first seen', () => {
    const jobs = [job('old.ctb', 1), job('recent.ctb', 2), job('unseen.ctb', 3)];
    const plan = planPrinterJobCleanup({
        jobs,
        firstSeenMs: { '/local//old.ctb': NOW - 31 * DAY, '/local//recent.ctb': NOW - 29 * DAY },
        nowMs: NOW,
        settings: { maxAgeDays: 30, maxJobs: null },
    });
    assert.deepEqual(plan.remove.map((entry) => entry.name), ['old.ctb']);
    // A job never seen before is new today, however long it has been on the printer.
    assert.equal(plan.firstSeenMs['/local//unseen.ctb'], NOW);
});

test('a date the printer reports wins over the first-seen time', () => {
    const jobs = [job('dated.ctb', 1, Math.round((NOW - 40 * DAY) / 1000))];
    const plan = planPrinterJobCleanup({
        jobs,
        firstSeenMs: { '/local//dated.ctb': NOW - DAY },
        nowMs: NOW,
        settings: { maxAgeDays: 30, maxJobs: null },
    });
    assert.deepEqual(plan.remove.map((entry) => entry.name), ['dated.ctb']);
});

test('the count limit takes the oldest, and the printer order settles a tie', () => {
    // Nothing seen before: every job is equally new, so the list order decides.
    const jobs = ['a.goo', 'b.goo', 'c.ctb', 'd.ctb', 'e.ctb'].map((name, index) => job(name, index + 1));
    const tied = planPrinterJobCleanup({ jobs, firstSeenMs: {}, nowMs: NOW, settings: { maxAgeDays: null, maxJobs: 3 } });
    assert.deepEqual(tied.remove.map((entry) => entry.name), ['a.goo', 'b.goo']);

    const dated = planPrinterJobCleanup({
        jobs,
        firstSeenMs: { '/local//e.ctb': NOW - 9 * DAY, '/local//c.ctb': NOW - 5 * DAY },
        nowMs: NOW,
        settings: { maxAgeDays: null, maxJobs: 3 },
    });
    assert.deepEqual(dated.remove.map((entry) => entry.name), ['e.ctb', 'c.ctb']);
});

test('the job just sent and the current job are kept, and still count toward the limit', () => {
    const jobs = [job('printing.ctb', 1), job('older.ctb', 2), job('Peck_-_final.ctb', 3)];
    const plan = planPrinterJobCleanup({
        jobs,
        firstSeenMs: {
            '/local//printing.ctb': NOW - 90 * DAY,
            '/local//older.ctb': NOW - 2 * DAY,
            '/local//Peck_-_final.ctb': NOW - 60 * DAY,
        },
        nowMs: NOW,
        settings: { maxAgeDays: 30, maxJobs: 1 },
        justSent: 'Peck_-_final',
        current: '/local/printing.ctb',
    });
    assert.deepEqual(plan.remove.map((entry) => entry.name), ['older.ctb']);
    // Sent again under a name already on the printer: it is a new job as of now.
    assert.equal(plan.firstSeenMs['/local//Peck_-_final.ctb'], NOW);
});

test('both limits together: age first, then the count over what is left', () => {
    const jobs = [job('ancient.ctb', 1), job('b.ctb', 2), job('c.ctb', 3), job('d.ctb', 4)];
    const plan = planPrinterJobCleanup({
        jobs,
        firstSeenMs: {
            '/local//ancient.ctb': NOW - 100 * DAY,
            '/local//b.ctb': NOW - 3 * DAY,
            '/local//c.ctb': NOW - 2 * DAY,
            '/local//d.ctb': NOW - DAY,
        },
        nowMs: NOW,
        settings: { maxAgeDays: 30, maxJobs: 2 },
    });
    assert.deepEqual(plan.remove.map((entry) => entry.name), ['ancient.ctb', 'b.ctb']);
});

test('a plates reply is read in the printer order, with or without dates', () => {
    const jobs = parsePrinterJobs({
        plates: [
            { PlateID: 11, Path: '/local//one.ctb', Name: 'one.ctb' },
            { plateId: '12', path: 'two.zip', file_data: JSON.stringify({ last_modified: 1_700_000_000 }) },
            { Name: 'no id' },
        ],
    });
    assert.deepEqual(jobs, [
        { plateId: 11, key: '/local//one.ctb', name: 'one.ctb', lastModifiedEpochSec: null },
        { plateId: 12, key: 'two.zip', name: 'two.zip', lastModifiedEpochSec: 1_700_000_000 },
    ]);
});

// --- Against a printer ---

const ADAPTER = {
    pluginId: 'sdcp-v3',
    operations: { status: 'sdcp/printer/status', platesList: 'sdcp/plates/list/json', deletePlate: 'sdcp/plate/delete' },
    parseStatusPayload: (payload: unknown) => ({ jobName: (payload as { jobName?: string }).jobName ?? null }),
};

function memoryLedger(initial: Record<string, number> = {}): PrinterJobLedger & { stored: Record<string, Record<string, number>> } {
    const stored: Record<string, Record<string, number>> = { 'sdcp-v3:192.168.1.252': initial };
    return {
        stored,
        read: (deviceKey) => ({ ...(stored[deviceKey] ?? {}) }),
        write: (deviceKey, firstSeenMs) => { stored[deviceKey] = firstSeenMs; },
    };
}

function printer(options: { names: string[]; current?: string; statusOk?: boolean; refuse?: string[] }) {
    const names = [...options.names];
    const calls: string[] = [];
    const fetch = async (payload: Record<string, unknown>) => {
        const operation = String(payload.operation);
        calls.push(operation);
        const reply = (ok: boolean, body: unknown) => ({ ok, status: ok ? 200 : 500, json: async () => body });
        if (operation === ADAPTER.operations.status) {
            return reply(options.statusOk !== false, { jobName: options.current });
        }
        if (operation === ADAPTER.operations.platesList) {
            return reply(true, { ok: true, plates: names.map((name, index) => ({ PlateID: index + 1, Path: `/local//${name}` })) });
        }
        const index = Number(payload.plateId) - 1;
        const name = options.names[index];
        if (options.refuse?.includes(name)) return reply(true, { ok: false });
        names.splice(names.indexOf(name), 1);
        return reply(true, { ok: true });
    };
    return { fetch, calls, names };
}

test('a send trims the printer to its limit and records what is left', async () => {
    const device = printer({ names: ['a.ctb', 'b.ctb', 'c.ctb', 'new.ctb'], current: 'c.ctb' });
    const ledger = memoryLedger({ '/local//a.ctb': NOW - 3 * DAY, '/local//b.ctb': NOW - 2 * DAY, '/local//c.ctb': NOW - 4 * DAY });
    const result = await runPrinterJobCleanup({
        adapter: ADAPTER,
        host: '192.168.1.252',
        port: 3030,
        settings: { maxAgeDays: null, maxJobs: 2 },
        justSent: 'new',
        nowMs: NOW,
        fetch: device.fetch,
        ledger,
    });
    // c.ctb is the oldest but it is the printer's current job, so a and b go.
    assert.deepEqual(result, { removed: ['a.ctb', 'b.ctb'], failed: [] });
    assert.deepEqual(device.names, ['c.ctb', 'new.ctb']);
    assert.deepEqual(Object.keys(ledger.stored['sdcp-v3:192.168.1.252']).sort(), ['/local//c.ctb', '/local//new.ctb']);
});

test('a job the printer will not delete is reported and stays in the record', async () => {
    const device = printer({ names: ['a.ctb', 'b.ctb', 'c.ctb'], refuse: ['a.ctb'] });
    const ledger = memoryLedger();
    const result = await runPrinterJobCleanup({
        adapter: ADAPTER,
        host: '192.168.1.252',
        port: 3030,
        settings: { maxAgeDays: null, maxJobs: 1 },
        nowMs: NOW,
        fetch: device.fetch,
        ledger,
    });
    assert.deepEqual(result, { removed: ['b.ctb'], failed: ['a.ctb'] });
    assert.ok('/local//a.ctb' in ledger.stored['sdcp-v3:192.168.1.252']);
});

test('nothing is deleted when the limits are off, unsupported, or the status cannot be read', async () => {
    const device = printer({ names: ['a.ctb', 'b.ctb'], statusOk: false });
    const base = { host: '192.168.1.252', port: 3030, nowMs: NOW, fetch: device.fetch, ledger: memoryLedger() };

    const off = await runPrinterJobCleanup({ ...base, adapter: ADAPTER, settings: undefined });
    assert.equal(off.skipped, 'off');
    assert.deepEqual(device.calls, []);

    const noDelete = { ...ADAPTER, operations: { ...ADAPTER.operations, deletePlate: '' } };
    assert.equal(canCleanUpPrinterJobs(noDelete), false);
    const unsupported = await runPrinterJobCleanup({ ...base, adapter: noDelete, settings: { maxAgeDays: null, maxJobs: 1 } });
    assert.equal(unsupported.skipped, 'unsupported');

    // The current job is unknown, so no job is safe to delete.
    const blind = await runPrinterJobCleanup({ ...base, adapter: ADAPTER, settings: { maxAgeDays: null, maxJobs: 1 } });
    assert.equal(blind.skipped, 'status-unreadable');
    assert.deepEqual(device.names, ['a.ctb', 'b.ctb']);
});

import { pluginNetworkFetch } from '@/utils/pluginNetworkBridge';
import { readJsonObject } from '@/utils/jsonFields';

/**
 * Keeping a printer's stored job list short.
 *
 * A printer profile can carry two limits (`network.jobCleanup`): delete jobs
 * older than a number of days, and keep at most a number of jobs. They are
 * applied after a job is sent to the printer, through the two operations a
 * network plugin already declares: `platesList` and `deletePlate`.
 *
 * - A job's age comes from the printer when the printer reports one (NanoDLP
 *   does). SDCP printers report only a name, so for those the age is counted
 *   from the moment this app first saw the job on the printer, or sent it
 *   there. That record is the `printer-job-first-seen` ledger. A job that was
 *   already on the printer when cleanup was switched on is therefore new on
 *   that day, not old.
 * - Jobs of equal age are taken in the order the printer lists them, first
 *   listed first removed. SDCP printers list oldest first.
 * - The job just sent and the job the printer reports as its current one are
 *   never removed. They still count toward the limit.
 * - When the printer's status cannot be read, nothing is removed: the current
 *   job is unknown.
 */

export type PrinterJobCleanupSettings = {
    /** Delete jobs older than this many days. Null leaves age alone. */
    maxAgeDays: number | null;
    /** Keep at most this many jobs on the printer. Null leaves the count alone. */
    maxJobs: number | null;
};

export const PRINTER_JOB_CLEANUP_OFF: PrinterJobCleanupSettings = { maxAgeDays: null, maxJobs: null };

const MAX_AGE_DAYS_LIMIT = 3650;
const MAX_JOBS_LIMIT = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function wholeNumberInRange(value: unknown, max: number): number | null {
    const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof parsed !== 'number' || !Number.isFinite(parsed)) return null;
    const rounded = Math.round(parsed);
    return rounded >= 1 ? Math.min(rounded, max) : null;
}

/** Whole numbers of 1 or more; anything else (blank, zero, text) switches that limit off. */
export function sanitizePrinterJobCleanupSettings(input: unknown): PrinterJobCleanupSettings {
    const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    return {
        maxAgeDays: wholeNumberInRange(source.maxAgeDays, MAX_AGE_DAYS_LIMIT),
        maxJobs: wholeNumberInRange(source.maxJobs, MAX_JOBS_LIMIT),
    };
}

export function isPrinterJobCleanupEnabled(settings: PrinterJobCleanupSettings | null | undefined): boolean {
    return Boolean(settings && (settings.maxAgeDays != null || settings.maxJobs != null));
}

/** A job as the printer lists it. `key` is the printer's own path for it. */
export type PrinterJob = {
    plateId: number;
    key: string;
    name: string;
    lastModifiedEpochSec: number | null;
};

/** A job's name without folder or extension, lower-cased: what two reports of the same job share. */
export function printerJobStem(name: string | null | undefined): string {
    const base = (name ?? '').trim().split(/[\\/]/).filter(Boolean).pop() ?? '';
    return base.replace(/\.[^.]+$/, '').toLowerCase();
}

/** The jobs in a `platesList` reply, in the printer's order. Entries without a usable id are left out. */
export function parsePrinterJobs(payload: Record<string, unknown> | null | undefined): PrinterJob[] {
    const plates = Array.isArray(payload?.plates) ? payload.plates : [];
    const jobs: PrinterJob[] = [];
    for (const entry of plates) {
        if (!entry || typeof entry !== 'object') continue;
        const plate = entry as Record<string, unknown>;
        const plateId = Number(String(plate.PlateID ?? plate.plateId ?? plate.plate_id ?? plate.id ?? '').trim());
        if (!Number.isFinite(plateId) || plateId <= 0) continue;

        const rawName = plate.Path ?? plate.path ?? plate.File ?? plate.file ?? plate.Name ?? plate.name;
        const key = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : `#${Math.round(plateId)}`;

        let fileData = plate.file_data ?? plate.fileData;
        if (typeof fileData === 'string') {
            try {
                fileData = JSON.parse(fileData) as unknown;
            } catch {
                fileData = undefined;
            }
        }
        const data = (fileData && typeof fileData === 'object' ? fileData : {}) as Record<string, unknown>;
        const lastModified = Number(String(data.last_modified ?? data.lastModified ?? plate.lastModified ?? '').trim());

        jobs.push({
            plateId: Math.round(plateId),
            key,
            name: key.split('/').filter(Boolean).pop() ?? key,
            lastModifiedEpochSec: Number.isFinite(lastModified) && lastModified > 0 ? Math.round(lastModified) : null,
        });
    }
    return jobs;
}

export type PrinterJobCleanupPlan = {
    /** Jobs to delete, oldest first. */
    remove: PrinterJob[];
    /** First-seen times for every job on the printer now, new ones included. */
    firstSeenMs: Record<string, number>;
};

/**
 * Which jobs the limits take. Pure: the caller does the deleting and keeps the
 * ledger.
 */
export function planPrinterJobCleanup(args: {
    jobs: readonly PrinterJob[];
    firstSeenMs: Readonly<Record<string, number>>;
    nowMs: number;
    settings: PrinterJobCleanupSettings;
    /** The job just sent: kept, and new as of now even when it replaced one of the same name. */
    justSent?: string | null;
    /** The job the printer reports as current: kept. */
    current?: string | null;
}): PrinterJobCleanupPlan {
    const { jobs, nowMs, settings } = args;
    const sentStem = printerJobStem(args.justSent);
    const currentStem = printerJobStem(args.current);

    const firstSeenMs: Record<string, number> = {};
    const dated = jobs.map((job, index) => {
        const stem = printerJobStem(job.name);
        const justSent = sentStem !== '' && stem === sentStem;
        const seen = justSent ? nowMs : (args.firstSeenMs[job.key] ?? nowMs);
        firstSeenMs[job.key] = seen;
        return {
            job,
            index,
            atMs: !justSent && job.lastModifiedEpochSec != null ? job.lastModifiedEpochSec * 1000 : seen,
            kept: justSent || (currentStem !== '' && stem === currentStem),
        };
    });

    const removed = new Set<number>();
    if (settings.maxAgeDays != null) {
        const cutoffMs = nowMs - settings.maxAgeDays * DAY_MS;
        for (const entry of dated) {
            if (!entry.kept && entry.atMs < cutoffMs) removed.add(entry.index);
        }
    }

    if (settings.maxJobs != null) {
        let excess = dated.length - removed.size - settings.maxJobs;
        const oldestFirst = dated
            .filter((entry) => !entry.kept && !removed.has(entry.index))
            .sort((a, b) => a.atMs - b.atMs || a.index - b.index);
        for (const entry of oldestFirst) {
            if (excess <= 0) break;
            removed.add(entry.index);
            excess -= 1;
        }
    }

    const remove = dated
        .filter((entry) => removed.has(entry.index))
        .sort((a, b) => a.atMs - b.atMs || a.index - b.index)
        .map((entry) => entry.job);
    return { remove, firstSeenMs };
}

// --- First-seen ledger ---

export const PRINTER_JOB_FIRST_SEEN_STORAGE_KEY = 'printer-job-first-seen';

export type PrinterJobLedger = {
    read: (deviceKey: string) => Record<string, number>;
    write: (deviceKey: string, firstSeenMs: Record<string, number>) => void;
};

function readLedgerFile(): Record<string, Record<string, number>> {
    if (typeof localStorage === 'undefined') return {};
    try {
        const parsed = JSON.parse(localStorage.getItem(PRINTER_JOB_FIRST_SEEN_STORAGE_KEY) ?? '{}') as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed as Record<string, Record<string, number>>
            : {};
    } catch {
        return {};
    }
}

/** The ledger in localStorage, one map per printer. An unreadable value reads as empty. */
export const localStoragePrinterJobLedger: PrinterJobLedger = {
    read: (deviceKey) => {
        const entry = readLedgerFile()[deviceKey];
        const result: Record<string, number> = {};
        if (entry && typeof entry === 'object') {
            for (const [key, value] of Object.entries(entry)) {
                if (typeof value === 'number' && Number.isFinite(value)) result[key] = value;
            }
        }
        return result;
    },
    write: (deviceKey, firstSeenMs) => {
        if (typeof localStorage === 'undefined') return;
        const file = readLedgerFile();
        if (Object.keys(firstSeenMs).length > 0) file[deviceKey] = firstSeenMs;
        else delete file[deviceKey];
        try {
            localStorage.setItem(PRINTER_JOB_FIRST_SEEN_STORAGE_KEY, JSON.stringify(file));
        } catch {
            // A full or unavailable store only costs the ages; the next run starts them again.
        }
    },
};

// --- Running it against a printer ---

type CleanupAdapter = {
    pluginId: string | null;
    operations: { status: string; platesList: string; deletePlate: string } | null;
    parseStatusPayload: (payload: unknown, contextKey?: string) => { jobName: string | null };
};

type NetworkFetch = (payload: Record<string, unknown>) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export type PrinterJobCleanupResult = {
    /** Names of the jobs deleted. */
    removed: string[];
    /** Names of the jobs the printer refused to delete. */
    failed: string[];
    /** Why nothing was attempted, when nothing was. */
    skipped?: 'off' | 'unsupported' | 'status-unreadable' | 'list-unreadable';
};

/** Whether this printer's network mode can list and delete jobs at all. */
export function canCleanUpPrinterJobs(adapter: CleanupAdapter | null | undefined): boolean {
    return Boolean(
        adapter?.pluginId
        && adapter.operations?.status
        && adapter.operations.platesList
        && adapter.operations.deletePlate,
    );
}

/**
 * Apply a printer's limits to the jobs stored on it. Never throws: a printer
 * that cannot be read is left as it is, and a job it will not delete is
 * reported in `failed`.
 */
export async function runPrinterJobCleanup(args: {
    adapter: CleanupAdapter;
    host: string;
    port: number;
    settings: PrinterJobCleanupSettings | null | undefined;
    justSent?: string | null;
    nowMs?: number;
    fetch?: NetworkFetch;
    ledger?: PrinterJobLedger;
}): Promise<PrinterJobCleanupResult> {
    const { adapter, host, port } = args;
    const settings = sanitizePrinterJobCleanupSettings(args.settings);
    if (!isPrinterJobCleanupEnabled(settings)) return { removed: [], failed: [], skipped: 'off' };
    if (!canCleanUpPrinterJobs(adapter) || !host.trim()) return { removed: [], failed: [], skipped: 'unsupported' };

    const fetch = args.fetch ?? (pluginNetworkFetch as NetworkFetch);
    const ledger = args.ledger ?? localStoragePrinterJobLedger;
    const nowMs = args.nowMs ?? Date.now();
    const operations = adapter.operations!;
    const base = { pluginId: adapter.pluginId, ipAddress: host, port };

    let current: string | null;
    try {
        const response = await fetch({ ...base, operation: operations.status });
        if (!response.ok) return { removed: [], failed: [], skipped: 'status-unreadable' };
        current = adapter.parseStatusPayload(await readJsonObject(response), `${host}:${port}`).jobName;
    } catch {
        return { removed: [], failed: [], skipped: 'status-unreadable' };
    }

    let jobs: PrinterJob[];
    try {
        const response = await fetch({ ...base, operation: operations.platesList });
        const payload = await readJsonObject(response);
        if (!response.ok || payload?.ok === false) return { removed: [], failed: [], skipped: 'list-unreadable' };
        jobs = parsePrinterJobs(payload);
    } catch {
        return { removed: [], failed: [], skipped: 'list-unreadable' };
    }

    const deviceKey = `${adapter.pluginId}:${host.trim().toLowerCase()}`;
    const plan = planPrinterJobCleanup({
        jobs,
        firstSeenMs: ledger.read(deviceKey),
        nowMs,
        settings,
        justSent: args.justSent,
        current,
    });

    const removed: string[] = [];
    const failed: string[] = [];
    for (const job of plan.remove) {
        try {
            const response = await fetch({ ...base, operation: operations.deletePlate, plateId: job.plateId });
            const payload = await readJsonObject(response);
            if (!response.ok || payload?.ok === false) throw new Error('refused');
            removed.push(job.name);
            delete plan.firstSeenMs[job.key];
        } catch {
            failed.push(job.name);
        }
    }

    ledger.write(deviceKey, plan.firstSeenMs);
    return { removed, failed };
}

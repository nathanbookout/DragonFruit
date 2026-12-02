# Printer Job Cleanup

A printer profile can limit the jobs stored on its printer: delete jobs older
than a number of days, and keep at most a number of jobs. The user-facing rules
are in [Printing Preview and Send](../workflows/printing-preview-and-send.md).

## The pieces

| File | Role |
| ---- | ---- |
| `src/features/printing/printerJobCleanup.ts` | The rules (`planPrinterJobCleanup`), the first-seen ledger, and the runner (`runPrinterJobCleanup`). |
| `src/features/profiles/profileStore.ts` | `PrinterNetworkSettings.jobCleanup`, sanitized with the rest of a profile's network settings. Absent when both limits are off. |
| `src/components/settings/ProfileSettingsModal.tsx` | The **Stored Jobs** section of the printer profile editor. 0 in a field means off. |
| `src/app/page.tsx` | Calls `runPrinterJobCleanup` once a send has finished and the job is ready on the printer, and keeps what it deleted for the upload dialog. |
| `src/features/printing/components/PrinterJobCleanupNotice.tsx` | The line in the upload dialog: how many jobs were deleted, and the **Manage stored jobs** link. |

## How it works

`runPrinterJobCleanup` uses three operations a network plugin already declares
on its monitoring adapter: `status`, `platesList` and `deletePlate`. A mode
missing any of them cannot clean up (`canCleanUpPrinterJobs`), and its profile
shows no Stored Jobs section.

1. Read the status. Its `jobName` is the printer's current job, which is never
   deleted. If the status cannot be read, stop: no job is known to be safe.
2. Read the job list (`parsePrinterJobs`), in the printer's order.
3. Plan (`planPrinterJobCleanup`, pure): the age limit first, then the count
   limit over what is left, oldest first.
4. Delete the planned jobs one request at a time, by `plateId`. A refusal is
   reported in `failed` and does not stop the rest.
5. Write the ledger for the jobs still on the printer.

It never throws. The send flow does not await it.

## The notice and its link

When a run deleted a job, or was refused one, the upload dialog shows
`PrinterJobCleanupNotice`. Its link calls
`openProfileSettingsModal('printer', { openStoredJobs: true })`, which opens the
active printer's profile editor scrolled to Stored Jobs. The upload dialog sits
above the profile window, so it hides itself while the settings are open and
returns on `PROFILE_SETTINGS_MODAL_OPEN_CHANGE_EVENT` with `isOpen: false`:
"Start Print" is still there afterwards.

## Age

A job's age comes from the plates reply when it carries one
(`file_data.last_modified`, as NanoDLP sends). An SDCP file list is names only,
so those jobs are dated by the ledger: the time this app first saw the job in a
list, kept in localStorage under `printer-job-first-seen`, one map per
`<pluginId>:<host>`. The job just sent is dated now even when it replaced a job
of the same name.

Jobs of equal age are taken in list order. That is what removes the right jobs
the first time the count limit runs on an SDCP printer, which lists oldest
first; it is an observation of that firmware, not a protocol guarantee.

## Tests

`src/features/printing/__tests__/printerJobCleanup.test.ts` covers the rules and
the runner against a fake printer. `src/features/printing/components/__tests__/PrinterJobCleanupNotice.dom-test.tsx`
covers the notice. `src/features/profiles/__tests__/printerJobCleanupSettings.test.ts`
covers the setting surviving the other writers of a profile's network settings.

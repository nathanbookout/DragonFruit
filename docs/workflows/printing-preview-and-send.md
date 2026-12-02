# Printing Preview and Send Workflow

Use Printing mode to inspect generated slice layers and export/send the final print artifact.

## 1) Enter Printing mode

Printing mode is available when printing workspace data exists.

If scene changes invalidate the current slice, DragonFruit can require re-slicing before continuing.

## 2) Scrub layers

Use the vertical layer slider to inspect layers:

- drag upper (and optional lower) thumb
- wheel to nudge layers
- Shift for fine movement during drag
- optionally toggle cross-section rendering mode (`smooth`/`rasterized`)

During scrubbing, DragonFruit can use fast preview rendering paths to keep interaction responsive.

## 3) Review print summary

In the Printing panel, confirm:

- printer profile
- resin profile
- estimated print time
- estimated volume
- generated file name/format/size

## 4) Export or send

Available actions depend on slice intent and connected integrations:

- **Export as file**
- **Send to printer** (with optional target picker)
- **Retry/Cancel** during send operations

If file intent was used, DragonFruit can reveal the saved file location in desktop runtime.

## Keeping the printer's job list short

A printer keeps every job sent to it. Two limits, set per printer profile, clear
old ones for you: open the printer profile's settings (the edit button on the
printer in the profile window) and fill in **Stored Jobs**, below **Output**.

- **Delete jobs older than _N_ days.**
- **Keep at most _N_ jobs.** The oldest go first.

Set a field to 0 to switch that limit off; with both at 0 nothing is ever
deleted. The limits are applied each time a job finishes uploading to that
printer. When that deletes anything, the upload dialog says how many jobs went,
with a **Manage stored jobs** link that opens these settings; closing them
brings the upload dialog back.

- **Never deleted:** the job you just sent, and the job the printer reports as
  its current one. They still count toward the "at most" limit.
- **How age is counted:** from the date the printer reports for the file. Some
  printers (SDCP: Elegoo and others) report no date, so for those a job's age
  counts from when DragonFruit first saw it on the printer or sent it there. Jobs
  already on such a printer when you switch the limits on all count as new that
  day, and the "at most" limit removes them in the order the printer lists them.
- **If the printer cannot be reached** for its status or job list, nothing is
  deleted that time.
- Only network modes that can list and delete jobs show the **Stored Jobs**
  section. It can be edited on an official profile too.

## Practical checks

- Verify key support-heavy layers before sending.
- Re-slice after geometry/support modifications.
- Confirm final file format and target printer compatibility.

## Related workflows

- [Raft and Export](./raft-and-export.md)
- [Island Analysis Workflow](./island-analysis-workflow.md)

![Printing workflow placeholder](../assets/placeholders/workflow-printing-preview-send.png)

> Screenshot placeholder: Printing mode with layer scrub slider and printing action panel.

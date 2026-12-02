import React from 'react';
import { msg, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import type { MessageDescriptor } from '@lingui/core';
import { Trash2 } from 'lucide-react';

type Translate = (descriptor: MessageDescriptor) => string;

// Module-scope because they interpolate: the React Compiler renames inline `msg` locals.
function formatRemoved(translate: Translate, removed: number): string {
  return translate(msg`${plural(removed, { one: 'Deleted # old job from the printer.', other: 'Deleted # old jobs from the printer.' })}`);
}

function formatFailed(translate: Translate, failed: number): string {
  return translate(msg`${plural(failed, { one: '# old job could not be deleted.', other: '# old jobs could not be deleted.' })}`);
}

type PrinterJobCleanupNoticeProps = {
  /** Jobs the printer's stored-job limits deleted after this send. */
  removed: number;
  /** Jobs the limits chose that the printer would not delete. */
  failed: number;
  /** Open the settings those limits are kept in. */
  onManage: () => void;
};

/**
 * The line in the upload dialog that says a send deleted old jobs from the
 * printer, with the way to the limits that did it. Renders nothing when the
 * limits took no job.
 */
export function PrinterJobCleanupNotice({ removed, failed, onManage }: PrinterJobCleanupNoticeProps) {
  const { _ } = useLingui();
  if (removed <= 0 && failed <= 0) return null;

  const text = [removed > 0 ? formatRemoved(_, removed) : null, failed > 0 ? formatFailed(_, failed) : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-[11px]"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-1)', color: 'var(--text-muted)' }}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{text}</span>
      </span>
      <button
        type="button"
        onClick={onManage}
        className="shrink-0 font-semibold underline underline-offset-2"
        style={{ color: 'var(--accent-secondary)' }}
      >
        <Trans>Manage stored jobs</Trans>
      </button>
    </div>
  );
}

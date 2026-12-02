import assert from 'node:assert/strict';
import test from 'node:test';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { PrinterJobCleanupNotice } from '../PrinterJobCleanupNotice';

async function mount(props: { removed: number; failed: number; onManage?: () => void }) {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PrinterJobCleanupNotice removed={props.removed} failed={props.failed} onManage={props.onManage ?? (() => {})} />
      </I18nProvider>,
    );
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

test('a send that deleted nothing shows no notice', async () => {
  const view = await mount({ removed: 0, failed: 0 });
  assert.equal(view.container.textContent, '');
  await view.unmount();
});

test('deleted jobs are counted, and the link opens where the limits are managed', async () => {
  let managed = 0;
  const view = await mount({ removed: 3, failed: 0, onManage: () => { managed += 1; } });
  assert.match(view.container.textContent ?? '', /Deleted 3 old jobs from the printer\./);

  const link = view.container.querySelector('button');
  assert.equal(link?.textContent, 'Manage stored jobs');
  await act(async () => link?.click());
  assert.equal(managed, 1);
  await view.unmount();
});

test('one job, and a job the printer would not delete, read in the singular', async () => {
  const view = await mount({ removed: 1, failed: 1 });
  assert.match(view.container.textContent ?? '', /Deleted 1 old job from the printer\. 1 old job could not be deleted\./);
  await view.unmount();
});

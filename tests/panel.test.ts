import assert from 'node:assert/strict';
import test from 'node:test';
import type { Job, Source } from '../src/core.ts';
import { defaultOptions } from '../src/formats.ts';
import { present } from '../src/panel-model.ts';

const product: Source = { id: '1729384756019283746', title: 'Fixture' };
const other: Source = { id: '1730000000000000002', title: 'Other' };
const job = (phase: Job['phase']): Job => ({
  id: 'batch',
  revision: 1,
  tab: 7,
  source: product,
  options: defaultOptions(),
  phase,
  page: 3,
  total: 92,
  count: 15,
  lastIds: [],
  counts: { eligible: 15, ratingsOnly: 0, invalid: 0, photos: 2 },
  note: '',
  issues: [],
  omit: [],
});

test('without a batch the panel offers to start only on a product page', () => {
  const nowhere = present(null, null, 1, false);
  assert.equal(nowhere.empty, true);
  assert.deepEqual(nowhere.start, { shown: true, enabled: false });
  const onProduct = present(null, product, 1, false);
  assert.equal(onProduct.empty, false);
  assert.deepEqual(onProduct.start, { shown: true, enabled: true });
  assert.deepEqual(onProduct.steps, { collect: 'current', options: 'todo', export: 'todo' });
  assert.equal(present(null, product, 1, true).start.enabled, false);
});

test('collecting and paused batches keep the later steps closed', () => {
  const collecting = present(job('collecting'), product, 7, false);
  assert.deepEqual(collecting.steps, { collect: 'current', options: 'todo', export: 'todo' });
  assert.equal(collecting.pause, true);
  assert.equal(collecting.start.shown, false);
  assert.equal(collecting.complete, false);
  const paused = present(job('paused'), product, 7, false);
  assert.deepEqual(paused.resume, { shown: true, enabled: true });
  assert.equal(paused.focusProduct, false);
  // From another tab the batch can only be resumed after returning to its product.
  const away = present(job('paused'), null, 9, false);
  assert.deepEqual(away.resume, { shown: true, enabled: false });
  assert.equal(away.focusProduct, true);
  assert.equal(away.empty, false);
});

test('a finished collection opens format, filters and export, and locks them while exporting', () => {
  for (const phase of ['ready', 'checking', 'downloading'] as const) {
    const view = present(job(phase), product, 7, false);
    assert.equal(view.complete, true, phase);
    assert.deepEqual(view.steps, { collect: 'done', options: 'current', export: 'current' });
    assert.equal(view.settingsLocked, phase !== 'ready', phase);
    assert.equal(view.pause || view.resume.shown || view.start.shown, false, phase);
  }
  assert.equal(present(job('ready'), product, 7, true).settingsLocked, true);
});

test('a different product in the tab offers to replace the batch without hiding it', () => {
  const view = present(job('ready'), other, 9, false);
  assert.equal(view.replacing, true);
  assert.deepEqual(view.start, { shown: true, enabled: true });
  assert.equal(view.complete, true);
  assert.equal(present(job('ready'), product, 7, false).replacing, false);
});

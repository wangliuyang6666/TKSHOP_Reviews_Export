// What the side panel shows for a given task, as plain data. No DOM, so Node tests cover it.
import type { Job, Source } from './core.ts';

export type StepState = 'todo' | 'current' | 'done';
export interface PanelView {
  /** No batch, and the active tab is not a product page. */
  empty: boolean;
  /** The active tab shows a different product than the saved batch. */
  replacing: boolean;
  /** Every review is collected. Format, filters and export are open. */
  complete: boolean;
  steps: { collect: StepState; options: StepState; export: StepState };
  start: { shown: boolean; enabled: boolean };
  pause: boolean;
  resume: { shown: boolean; enabled: boolean };
  /** Format and filters can be edited only between operations. */
  settingsLocked: boolean;
  /** Offer to switch to the batch's own tab, where a sign-in or puzzle is waiting. */
  focusProduct: boolean;
}

export function present(
  job: Job | null,
  source: Source | null,
  activeTab: number,
  busy: boolean,
): PanelView {
  const complete = !!job && job.phase !== 'collecting' && job.phase !== 'paused';
  const sameProduct = !!job && source?.id === job.source.id;
  const replacing = !!job && !!source && !sameProduct;
  const open: StepState = complete ? 'current' : 'todo';
  return {
    empty: !job && !source,
    replacing,
    complete,
    steps: { collect: complete ? 'done' : 'current', options: open, export: open },
    start: { shown: !job || replacing, enabled: !!source && !busy },
    pause: job?.phase === 'collecting',
    resume: { shown: job?.phase === 'paused', enabled: !busy && sameProduct },
    settingsLocked: busy || job?.phase !== 'ready',
    focusProduct: job?.phase === 'paused' && activeTab !== job.tab,
  };
}
